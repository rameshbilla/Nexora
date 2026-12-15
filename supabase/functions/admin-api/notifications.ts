import { z } from 'zod';
import { HttpError } from '../_shared/http.ts';
import { sendPush } from '../_shared/fcm.ts';
import { Action, action, allow, Ctx, inAppLink, must, uuid } from './core.ts';

/**
 * Admin notifications. Sending is two-step: the console previews the audience size, then sends
 * with that number; if the audience changed in between, the send is refused. Every send is
 * written to the in-app inbox and the audit log in one transaction; push delivery follows.
 */

const MAX_PUSHES = 2000;
const PUSH_BUDGET_MS = 20_000;

const audience = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }),
  z.object({ type: z.literal('plan'), plans: z.array(z.enum(['free', 'premium'])).min(1).max(2) }),
  // Selected users, by id, email or mobile number (resolved on the server).
  z.object({ type: z.literal('users'), identifiers: z.array(z.string().trim().min(3).max(254)).min(1).max(500) }),
  z.object({ type: z.literal('inactive'), days: z.number().int().min(1).max(365) }),
  z.object({ type: z.literal('active'), days: z.number().int().min(1).max(365) }),
  z.object({ type: z.literal('new'), days: z.number().int().min(1).max(365) }),
  z.object({ type: z.literal('app_version_below'), version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/) }),
]);
type Audience = z.infer<typeof audience>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Turns the console's audience into the database form, resolving emails / phones to user ids. */
async function resolve(ctx: Ctx, a: Audience): Promise<{ db: Record<string, unknown>; unresolved: string[] }> {
  if (a.type !== 'users') return { db: a, unresolved: [] };
  const ids = new Set<string>();
  const emails: string[] = [];
  const phones: string[] = [];
  for (const raw of a.identifiers) {
    const v = raw.toLowerCase();
    if (UUID_RE.test(v)) ids.add(v);
    else if (v.includes('@')) emails.push(v);
    else phones.push(v.replace(/[^\d]/g, ''));
  }
  const found = new Set<string>();
  if (emails.length) {
    for (const r of must(await ctx.db.from('profiles').select('id, email').in('email', emails)) as { id: string; email: string }[]) {
      ids.add(r.id);
      found.add(r.email.toLowerCase());
    }
  }
  if (phones.length) {
    const variants = phones.flatMap((p) => [p, `+${p}`, p.length === 10 ? `91${p}` : p, p.length === 10 ? `+91${p}` : p]);
    for (const r of must(await ctx.db.from('profiles').select('id, phone').in('phone', variants)) as { id: string; phone: string }[]) {
      ids.add(r.id);
      const d = r.phone.replace(/[^\d]/g, '');
      found.add(d);
      found.add(d.slice(-10));
    }
  }
  const unresolved = [...emails.filter((e) => !found.has(e)), ...phones.filter((p) => !found.has(p) && !found.has(p.slice(-10)))];
  return { db: { type: 'users', ids: [...ids] }, unresolved };
}

async function count(ctx: Ctx, a: Record<string, unknown>): Promise<number> {
  return Number(must(await ctx.db.rpc('admin_audience_count', { p: a })));
}

const preview = action('notifications.send', z.object({ audience }), async (ctx, b) => {
  const { db, unresolved } = await resolve(ctx, b.audience);
  return { recipients: await count(ctx, db), unresolved };
});

const send = action(
  'notifications.send',
  z.object({
    kind: z.enum(['announcement', 'app_update', 'maintenance', 'feature', 'targeted']),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().max(1000),
    link: inAppLink.nullable().optional(),
    audience,
    template_id: uuid.nullable().optional(),
    expected_recipients: z.number().int().min(1),
    push: z.boolean().default(true),
  }),
  async (ctx, b) => {
    if (b.kind === 'targeted' && b.audience.type === 'all') throw new HttpError(400, 'validation', 'A targeted notification needs a narrower audience than everyone.');
    if (!(await allow(ctx.db, `admin:notify:${ctx.admin!.id}`, 10, '1 hour'))) throw new HttpError(429, 'rate_limited', 'You can send at most 10 notifications an hour.');
    const { db } = await resolve(ctx, b.audience);
    const n = await count(ctx, db);
    if (n === 0) throw new HttpError(400, 'validation', 'No users match this audience.');
    if (n !== b.expected_recipients) throw new HttpError(409, 'audience_changed', `The audience is now ${n} users. Preview again before sending.`);

    const audit = { admin_id: ctx.admin!.id, admin_email: ctx.admin!.email, admin_role: ctx.admin!.role, ip: ctx.ip, user_agent: ctx.ua, session_id: ctx.sessionId, metadata: { push: b.push } };
    const result = must(
      await ctx.db.rpc('admin_send_broadcast', {
        p: { kind: b.kind, title: b.title, body: b.body, link: b.link ?? null, audience: db, template_id: b.template_id ?? null },
        p_audit: audit,
      }),
    ) as { id: string; recipients: number };

    const push = b.push && Deno.env.get('FCM_SERVICE_ACCOUNT') ? await deliverPush(ctx, result.id, b.title, b.body, b.link ?? null) : { pushes: 0, status: 'skipped' as const };
    await ctx.db.from('admin_broadcasts').update({ pushes: push.pushes, push_status: push.status }).eq('id', result.id);
    return { ...result, pushes: push.pushes, push_status: push.status };
  },
);

async function deliverPush(ctx: Ctx, broadcastId: string, title: string, body: string, link: string | null) {
  const started = Date.now();
  let pushes = 0;
  let failed = 0;
  let truncated = false;
  const { data: rows } = await ctx.db.from('notifications').select('user_id').eq('broadcast_id', broadcastId).limit(MAX_PUSHES);
  const users = [...new Set((rows ?? []).map((r) => r.user_id as string))];
  for (let i = 0; i < users.length; i += 200) {
    const { data: tokens } = await ctx.db.from('device_tokens').select('id, fcm_token').in('user_id', users.slice(i, i + 200));
    for (const t of tokens ?? []) {
      if (pushes >= MAX_PUSHES || Date.now() - started > PUSH_BUDGET_MS) {
        truncated = true;
        break;
      }
      try {
        if (await sendPush(t.fcm_token, title, body, link)) pushes++;
        else await ctx.db.from('device_tokens').delete().eq('id', t.id);
      } catch {
        failed++;
      }
    }
    if (truncated) break;
  }
  const status = failed && !pushes ? 'failed' : truncated || failed ? 'partial' : 'sent';
  return { pushes, status: status as 'sent' | 'partial' | 'failed' };
}

const history = action('notifications.view', z.object({ limit: z.number().int().min(1).max(200).optional() }), async (ctx, b) =>
  must(await ctx.db.rpc('admin_broadcast_history', { p_limit: b.limit ?? 100 })),
);

export const NOTIFICATION_ACTIONS: Record<string, Action> = {
  'notifications.preview': preview,
  'notifications.send': send,
  'notifications.history': history,
};
