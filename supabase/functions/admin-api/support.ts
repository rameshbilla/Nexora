import { z } from 'zod';
import { HttpError } from '../_shared/http.ts';
import { can } from '../_shared/admin/permissions.ts';
import { Action, action, likeTerm, must, mutate, notFound, uuid } from './core.ts';

/**
 * Support tickets. Users open tickets from the app (RLS: their own only); staff manage them here.
 * Every change is recorded in support_ticket_events (resolution history) and the audit log.
 */

const STATUS = ['open', 'in_progress', 'waiting_user', 'resolved', 'closed'] as const;
const PRIORITY = ['low', 'normal', 'high', 'urgent'] as const;
const CATEGORY = ['account', 'login', 'sync', 'notifications', 'feature', 'bug', 'data_privacy', 'billing', 'other'] as const;

interface Ticket {
  id: string;
  number: number;
  status: string;
  priority: string;
  category: string;
  assigned_to: string | null;
  resolution: string;
  user_id: string | null;
}

const list = action(
  'support.view',
  z.object({
    status: z.enum(['', 'active', ...STATUS]).optional(),
    priority: z.enum(['', ...PRIORITY]).optional(),
    category: z.enum(['', ...CATEGORY]).optional(),
    assigned: z.union([z.enum(['', 'me', 'unassigned']), uuid]).optional(),
    user_id: uuid.optional(),
    q: z.string().trim().max(120).optional(),
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).optional(),
  }),
  async (ctx, b) => {
    const limit = b.limit ?? 25;
    const offset = b.offset ?? 0;
    let q = ctx.db
      .from('support_tickets')
      .select('id, number, subject, category, priority, status, source, assigned_to, created_at, updated_at, resolved_at, user_id, contact_email, user:profiles(full_name, email)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);
    if (b.status === 'active') q = q.in('status', ['open', 'in_progress', 'waiting_user']);
    else if (b.status) q = q.eq('status', b.status);
    if (b.priority) q = q.eq('priority', b.priority);
    if (b.category) q = q.eq('category', b.category);
    if (b.assigned === 'me') q = q.eq('assigned_to', ctx.admin!.id);
    else if (b.assigned === 'unassigned') q = q.is('assigned_to', null);
    else if (b.assigned) q = q.eq('assigned_to', b.assigned);
    if (b.user_id) q = q.eq('user_id', b.user_id);
    if (b.q) q = /^#?\d{1,9}$/.test(b.q) ? q.eq('number', Number(b.q.replace('#', ''))) : q.ilike('subject', likeTerm(b.q));
    const { data, error, count } = await q;
    if (error) throw new HttpError(500, 'server', 'Could not load tickets.');
    return { total: count ?? 0, rows: data ?? [] };
  },
);

const get = action('support.view', z.object({ id: uuid }), async (ctx, b) => {
  const ticket = must(await ctx.db.from('support_tickets').select('*, user:profiles(id, full_name, email, phone, plan)').eq('id', b.id).maybeSingle()) as (Ticket & Record<string, unknown>) | null;
  if (!ticket) throw notFound('That ticket');
  const events = must(await ctx.db.from('support_ticket_events').select('*').eq('ticket_id', b.id).order('at'));
  let access = null;
  let status = null;
  if (ticket.user_id) {
    access = must(
      await ctx.db
        .from('support_access_grants')
        .select('granted_at, expires_at, ticket_id')
        .eq('user_id', ticket.user_id)
        .is('revoked_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('expires_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    );
    status = (must(await ctx.db.from('user_account_status').select('status, reason').eq('user_id', ticket.user_id).maybeSingle()) as { status: string } | null) ?? { status: 'active' };
  }
  return { ticket, events, support_access: access, account_status: status };
});

const create = action(
  'support.manage',
  z
    .object({
      user_id: uuid.nullable().optional(),
      contact_email: z.string().trim().email().max(254).nullable().optional(),
      subject: z.string().trim().min(3).max(140),
      description: z.string().trim().max(5000).default(''),
      category: z.enum(CATEGORY).default('other'),
      priority: z.enum(PRIORITY).default('normal'),
      source: z.enum(['email', 'admin']).default('admin'),
    })
    .refine((v) => v.user_id || v.contact_email, 'Link a user or give a contact email'),
  async (ctx, b) => {
    const row = await mutate<Ticket>(
      ctx,
      'insert',
      'support_tickets',
      null,
      { ...b, user_id: b.user_id ?? null, contact_email: b.contact_email ?? null, created_by_admin: ctx.admin!.id, status: 'open' },
      'support.create',
    );
    must(await ctx.db.from('support_ticket_events').insert({ ticket_id: row.id, author_type: 'admin', author_admin_id: ctx.admin!.id, kind: 'created', body: '' }));
    return row;
  },
);

const update = action(
  'support.manage',
  z.object({
    id: uuid,
    status: z.enum(STATUS).optional(),
    priority: z.enum(PRIORITY).optional(),
    category: z.enum(CATEGORY).optional(),
    assigned_to: uuid.nullable().optional(),
    resolution: z.string().trim().max(2000).optional(),
  }),
  async (ctx, b) => {
    const t = must(await ctx.db.from('support_tickets').select('id, number, status, priority, category, assigned_to, resolution, user_id').eq('id', b.id).maybeSingle()) as Ticket | null;
    if (!t) throw notFound('That ticket');

    if (b.assigned_to) {
      const a = must(await ctx.db.from('admin_accounts').select('role, status').eq('id', b.assigned_to).maybeSingle()) as { role: string; status: string } | null;
      if (!a || a.status !== 'active' || !can(a.role, 'support.manage')) throw new HttpError(400, 'validation', 'Assign the ticket to an active staff member who handles support.');
    }
    if ((b.status === 'resolved' || b.status === 'closed') && !(b.resolution ?? t.resolution)) throw new HttpError(400, 'validation', 'Add a resolution note before resolving or closing.');

    const patch: Record<string, unknown> = {};
    const events: Record<string, unknown>[] = [];
    const change = (field: 'status' | 'priority' | 'category' | 'assigned_to', kind: string) => {
      const next = b[field];
      if (next === undefined || next === t[field]) return;
      patch[field] = next;
      events.push({ ticket_id: t.id, author_type: 'admin', author_admin_id: ctx.admin!.id, kind, from_value: t[field], to_value: next });
    };
    change('status', 'status');
    change('priority', 'priority');
    change('category', 'category');
    change('assigned_to', 'assignment');
    if (b.resolution !== undefined && b.resolution !== t.resolution) patch.resolution = b.resolution;
    if (patch.status === 'resolved') patch.resolved_at = new Date().toISOString();
    if (patch.status === 'closed') patch.closed_at = new Date().toISOString();
    if (patch.status === 'open' || patch.status === 'in_progress') {
      patch.resolved_at = null;
      patch.closed_at = null;
    }
    if (!Object.keys(patch).length) return t;

    const row = await mutate(ctx, 'update', 'support_tickets', t.id, patch, 'support.update');
    if (events.length) must(await ctx.db.from('support_ticket_events').insert(events));
    return row;
  },
);

const comment = action('support.manage', z.object({ id: uuid, body: z.string().trim().min(1).max(5000), internal: z.boolean().default(false) }), async (ctx, b) => {
  const t = must(await ctx.db.from('support_tickets').select('id, status').eq('id', b.id).maybeSingle()) as { id: string; status: string } | null;
  if (!t) throw notFound('That ticket');
  if (t.status === 'closed') throw new HttpError(409, 'conflict', 'Reopen the ticket before adding a comment.');
  return must(
    await ctx.db
      .from('support_ticket_events')
      .insert({ ticket_id: t.id, author_type: 'admin', author_admin_id: ctx.admin!.id, kind: 'comment', body: b.body, internal: b.internal })
      .select('*')
      .single(),
  );
});

export const SUPPORT_ACTIONS: Record<string, Action> = {
  'support.list': list,
  'support.get': get,
  'support.create': create,
  'support.update': update,
  'support.comment': comment,
};
