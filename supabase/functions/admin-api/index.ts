import { z } from 'zod';
import { HttpError } from '../_shared/http.ts';
import { ACTIONS } from './actions.ts';
import { allow, audit, authenticate, checkOrigin, makeCtx, responseHeaders } from './core.ts';

/**
 * Admin Console API (verify_jwt = false: admins are not Supabase users).
 *
 *   POST { "action": "<name>", "data": { … } }     header x-admin-token: <session token>
 *
 * Each action declares its access: public (sign-in and setup links), any signed-in admin, or a
 * named permission from _shared/admin/permissions.ts. The permission check happens here, before
 * the body is parsed, for every request. Responses are { data } or { error: { code, message } }.
 */

const Envelope = z.object({ action: z.string().max(60), data: z.unknown().optional() });

Deno.serve(async (req: Request): Promise<Response> => {
  const headers = responseHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  const ctx = makeCtx(req);
  try {
    checkOrigin(req);
    if (req.method !== 'POST') throw new HttpError(405, 'method', 'Use POST.');
    const text = await req.text();
    if (text.length > 64_000) throw new HttpError(413, 'too_large', 'Request is too large.');
    let raw: unknown;
    try {
      raw = JSON.parse(text || '{}');
    } catch {
      throw new HttpError(400, 'bad_json', 'Request body must be JSON.');
    }
    const env = Envelope.safeParse(raw);
    if (!env.success) throw new HttpError(400, 'validation', 'Unknown request.');
    const act = Object.hasOwn(ACTIONS, env.data.action) ? ACTIONS[env.data.action] : undefined;
    if (!act) throw new HttpError(404, 'unknown_action', 'Unknown action.');

    if (act.access !== 'public') {
      await authenticate(ctx);
      if (!(await allow(ctx.db, `admin:api:${ctx.sessionId}`, 300, '1 minute'))) throw new HttpError(429, 'rate_limited', 'Too many requests. Slow down a little.');
      if (act.access !== 'session' && !ctx.can(act.access)) {
        await audit(ctx, 'auth.forbidden', { metadata: { action: env.data.action, needs: act.access } });
        throw new HttpError(403, 'forbidden', 'Your role does not allow this.');
      }
    }

    const parsed = act.schema.safeParse(env.data.data ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
      throw new HttpError(400, 'validation', `${where}${issue?.message ?? 'Some details are missing or not valid.'}`.slice(0, 200));
    }
    return reply({ data: (await act.run(ctx, parsed.data)) ?? { ok: true } });
  } catch (err) {
    if (err instanceof HttpError) return reply({ error: { code: err.code, message: err.message } }, err.status);
    const e = err instanceof Error ? err : new Error(String((err as { message?: string })?.message ?? err));
    // Name and message only: never request bodies.
    console.error(JSON.stringify({ fn: 'admin-api', error: e.name, message: e.message.slice(0, 200) }));
    return reply({ error: { code: 'server', message: 'Something went wrong. Please try again.' } }, 500);
  }
});
