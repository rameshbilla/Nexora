import { z } from 'zod';
import { HttpError } from '../_shared/http.ts';
import { deleteUserAccount, subjectHash } from '../_shared/account-deletion.ts';
import { Action, action, audit, Ctx, maskEmail, maskPhone, must, mutate, notFound, uuid } from './core.ts';

/**
 * Registered users: list, profile, status, plan, sign-in history, devices, deletion requests.
 * Everything returned is account metadata. Record counts (never amounts or content) are shown to
 * Admins, and to Support Admins only while the user has granted support access.
 */

const BAN_FOREVER = '876000h';

const listUsers = action(
  'users.view',
  z.object({
    q: z.string().trim().max(120).optional(),
    status: z.enum(['', 'active', 'deactivated', 'blocked']).optional(),
    plan: z.enum(['', 'free', 'premium']).optional(),
    method: z.enum(['', 'email', 'phone', 'google']).optional(),
    verified: z.enum(['', 'true', 'false']).optional(),
    activity: z.enum(['', 'active', 'inactive']).optional(),
    sort: z.enum(['newest', 'oldest', 'last_active', 'name']).optional(),
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).max(1_000_000).optional(),
  }),
  async (ctx, b) => must(await ctx.db.rpc('admin_users_page', { p: b })),
);

const getUser = action('users.view', z.object({ id: uuid }), async (ctx, b) => {
  let counts = ctx.can('users.activity');
  let viaGrant = false;
  if (!counts && ctx.can('support.diagnostics')) {
    viaGrant = must(await ctx.db.rpc('admin_support_access_active', { p_user: b.id })) === true;
    counts = viaGrant;
  }
  const detail = must(await ctx.db.rpc('admin_user_detail', { p_user: b.id, p_counts: counts })) as Record<string, unknown> | null;
  if (!detail) throw notFound('That user');
  // Support diagnostics are only visible because the user allowed it: record every look.
  if (viaGrant) await audit(ctx, 'user.diagnostics_view', { entity_type: 'user', entity_id: b.id, metadata: { grant: detail.support_access } });
  if (!ctx.can('users.devices')) delete detail.devices;
  if (!ctx.can('deletion.view')) delete detail.deletion_requests;
  if (!ctx.can('support.view')) delete detail.tickets;
  return { ...detail, counts_source: counts ? (viaGrant ? 'user_grant' : 'admin') : null };
});

const loginHistory = action('users.login_history', z.object({ id: uuid, limit: z.number().int().min(1).max(500).optional() }), async (ctx, b) =>
  must(await ctx.db.rpc('admin_login_history', { p_user: b.id, p_limit: b.limit ?? 100 })),
);

async function currentStatus(ctx: Ctx, userId: string): Promise<string> {
  const row = must(await ctx.db.from('user_account_status').select('status').eq('user_id', userId).maybeSingle()) as { status: string } | null;
  return row?.status ?? 'active';
}

/**
 * Deactivate / block: the account is banned in Supabase Auth, so sign-in and token refresh stop
 * (an already-issued access token lasts at most its 1-hour lifetime). Nothing is deleted: the
 * user's data, and data already on their phone, stay as they are.
 */
const setStatus = action(
  'users.manage',
  z.object({ id: uuid, status: z.enum(['active', 'deactivated', 'blocked']), reason: z.string().trim().max(500).default('') }),
  async (ctx, b) => {
    if (b.status !== 'active' && b.reason.length < 3) throw new HttpError(400, 'validation', 'Give a reason (it is kept in the audit log).');
    const { data: u, error } = await ctx.db.auth.admin.getUserById(b.id);
    if (error || !u?.user) throw notFound('That user');
    const previous = await currentStatus(ctx, b.id);
    if (previous === b.status) return { status: previous };

    const ban = b.status === 'active' ? 'none' : BAN_FOREVER;
    const res = await ctx.db.auth.admin.updateUserById(b.id, { ban_duration: ban });
    if (res.error) throw new HttpError(502, 'auth', 'Could not update the account in Supabase Auth. Nothing was changed.');

    const verb = b.status === 'blocked' ? 'user.block' : b.status === 'deactivated' ? 'user.deactivate' : previous === 'blocked' ? 'user.unblock' : 'user.activate';
    try {
      return await mutate(
        ctx,
        'upsert',
        'user_account_status',
        b.id,
        { user_id: b.id, status: b.status, reason: b.reason, changed_by: ctx.admin!.id, changed_at: new Date().toISOString() },
        verb,
        { entity_type: 'user' },
      );
    } catch (e) {
      // Keep Auth and the status table in step if the audited write failed.
      await ctx.db.auth.admin.updateUserById(b.id, { ban_duration: previous === 'active' ? 'none' : BAN_FOREVER });
      throw e;
    }
  },
);

/** The user's plan is their role in the app (free / premium), used for feature availability. */
const setPlan = action('users.manage', z.object({ id: uuid, plan: z.enum(['free', 'premium']), reason: z.string().trim().max(500).default('') }), async (ctx, b) =>
  mutate(ctx, 'update', 'profiles', b.id, { plan: b.plan }, 'user.role_change', { entity_type: 'user', metadata: { reason: b.reason } }),
);

// ---------------------------------------------------------------------- deletion requests

const listDeletions = action('deletion.view', z.object({ status: z.enum(['', 'pending', 'approved', 'rejected', 'cancelled', 'completed']).optional() }), async (ctx, b) => {
  let q = ctx.db.from('account_deletion_requests').select('*, user:profiles(full_name, email)').order('requested_at', { ascending: false }).limit(200);
  if (b.status) q = q.eq('status', b.status);
  return must(await q);
});

const createDeletion = action(
  'users.delete',
  z.object({ user_id: uuid, source: z.enum(['support', 'web', 'admin']), reason: z.string().trim().max(1000).default('') }),
  async (ctx, b) => {
    const { data: u, error } = await ctx.db.auth.admin.getUserById(b.user_id);
    if (error || !u?.user) throw notFound('That user');
    const open = must(await ctx.db.from('account_deletion_requests').select('id').eq('user_id', b.user_id).in('status', ['pending', 'approved']).limit(1)) as unknown[];
    if (open.length) throw new HttpError(409, 'conflict', 'This user already has an open deletion request.');
    return mutate(
      ctx,
      'insert',
      'account_deletion_requests',
      null,
      {
        user_id: b.user_id,
        subject_hash: await subjectHash(b.user_id),
        contact_masked: u.user.email ? maskEmail(u.user.email) : maskPhone(u.user.phone ?? ''),
        source: b.source,
        reason: b.reason,
      },
      'user.deletion_requested',
    );
  },
);

const decideDeletion = action(
  'users.delete',
  z.object({ id: uuid, decision: z.enum(['approve', 'reject', 'cancel']), note: z.string().trim().max(1000).default('') }),
  async (ctx, b) => {
    const r = must(await ctx.db.from('account_deletion_requests').select('id, status').eq('id', b.id).maybeSingle()) as { id: string; status: string } | null;
    if (!r) throw notFound('That request');
    const allowedFrom = b.decision === 'cancel' ? ['pending', 'approved'] : ['pending'];
    if (!allowedFrom.includes(r.status)) throw new HttpError(409, 'conflict', `A ${r.status} request cannot be changed this way.`);
    if (b.decision === 'reject' && b.note.length < 3) throw new HttpError(400, 'validation', 'Say why the request is rejected.');
    const status = { approve: 'approved', reject: 'rejected', cancel: 'cancelled' }[b.decision];
    return mutate(ctx, 'update', 'account_deletion_requests', b.id, { status, decided_at: new Date().toISOString(), decided_by: ctx.admin!.id, decision_note: b.note }, `user.deletion_${b.decision}`);
  },
);

/**
 * Carries out an approved request: the same steps as the user's own in-app deletion. The admin
 * must type the account's email, mobile number or id to confirm. Irreversible.
 */
const executeDeletion = action('users.delete', z.object({ id: uuid, confirm: z.string().trim().min(3).max(254) }), async (ctx, b) => {
  const r = must(await ctx.db.from('account_deletion_requests').select('id, status, user_id').eq('id', b.id).maybeSingle()) as { id: string; status: string; user_id: string | null } | null;
  if (!r) throw notFound('That request');
  if (r.status !== 'approved' || !r.user_id) throw new HttpError(409, 'conflict', 'Only an approved request for an existing account can be carried out.');
  const { data: u, error } = await ctx.db.auth.admin.getUserById(r.user_id);
  if (error || !u?.user) throw notFound('That user');
  const want = [u.user.email?.toLowerCase(), u.user.phone, u.user.id].filter(Boolean) as string[];
  if (!want.includes(b.confirm.toLowerCase().replace(/^\+/, ''))) throw new HttpError(400, 'confirm', 'Type the account’s email, mobile number or id exactly to confirm.');

  await audit(ctx, 'user.deletion_started', { entity_type: 'account_deletion_requests', entity_id: r.id, metadata: { subject: await subjectHash(r.user_id) } });
  await deleteUserAccount(r.user_id, { request_id: r.id, by_admin: ctx.admin!.id });
  return mutate(ctx, 'update', 'account_deletion_requests', r.id, { status: 'completed', completed_at: new Date().toISOString() }, 'user.deletion_completed');
});

export const USER_ACTIONS: Record<string, Action> = {
  'users.list': listUsers,
  'users.get': getUser,
  'users.login_history': loginHistory,
  'users.set_status': setStatus,
  'users.set_plan': setPlan,
  'deletion.list': listDeletions,
  'deletion.create': createDeletion,
  'deletion.decide': decideDeletion,
  'deletion.execute': executeDeletion,
};
