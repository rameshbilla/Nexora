import { z } from 'zod';
import { HttpError } from '../_shared/http.ts';
import { randomToken, sha256Hex } from '../_shared/admin/crypto.ts';
import { ADMIN_ROLES, can, PERMISSIONS, ROLE_LABELS, ROLE_PERMISSIONS } from '../_shared/admin/permissions.ts';
import { Action, action, audit, Ctx, must, mutate, notFound, revokeAllSessions, uuid } from './core.ts';

/** Administrator management (Super Admin only) and the role matrix. */

const INVITE_HOURS = 72;
const RESET_HOURS = 24;

interface AdminRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  status: string;
  totp_secret_enc?: string | null;
}

async function loadAdmin(ctx: Ctx, id: string): Promise<AdminRow> {
  const a = must(await ctx.db.from('admin_accounts').select('id, email, full_name, role, status').eq('id', id).maybeSingle()) as AdminRow | null;
  if (!a) throw notFound('That administrator');
  return a;
}

async function issueLink(ctx: Ctx, adminId: string, purpose: 'invite' | 'reset', hours: number) {
  // Any earlier unused link for this admin stops working.
  await ctx.db.from('admin_tokens').update({ used_at: new Date().toISOString() }).eq('admin_id', adminId).is('used_at', null);
  const token = randomToken();
  const expires = new Date(Date.now() + hours * 3600_000).toISOString();
  must(await ctx.db.from('admin_tokens').insert({ admin_id: adminId, purpose, token_hash: await sha256Hex(token), created_by: ctx.admin!.id, expires_at: expires }));
  return { setup_token: token, expires_at: expires };
}

async function activeSuperAdmins(ctx: Ctx, excluding: string): Promise<number> {
  const { count } = await ctx.db.from('admin_accounts').select('id', { count: 'exact', head: true }).eq('role', 'super_admin').eq('status', 'active').neq('id', excluding);
  return count ?? 0;
}

const list = action('admins.manage', z.object({}), async (ctx) => {
  const rows = must(
    await ctx.db
      .from('admin_accounts')
      .select('id, email, full_name, role, status, totp_secret_enc, last_login_at, last_login_ip, locked_until, password_changed_at, created_at')
      .order('created_at'),
  ) as (AdminRow & Record<string, unknown>)[];
  return rows.map(({ totp_secret_enc, ...r }) => ({ ...r, two_factor: !!totp_secret_enc }));
});

/** Active admins (no secrets): used for ticket assignment and audit filters. */
const directory = action('session', z.object({}), async (ctx) => {
  const rows = must(await ctx.db.from('admin_accounts').select('id, email, full_name, role, status').order('full_name')) as AdminRow[];
  return rows.map((r) => ({ ...r, can_support: can(r.role, 'support.manage') }));
});

const invite = action(
  'admins.manage',
  z.object({ email: z.string().trim().toLowerCase().email().max(254), full_name: z.string().trim().min(1).max(80), role: z.enum(ADMIN_ROLES) }),
  async (ctx, b) => {
    const exists = must(await ctx.db.from('admin_accounts').select('id').eq('email', b.email).maybeSingle());
    if (exists) throw new HttpError(409, 'conflict', 'An administrator with this email already exists.');
    const row = await mutate<AdminRow>(ctx, 'insert', 'admin_accounts', null, { email: b.email, full_name: b.full_name, role: b.role, status: 'invited', created_by: ctx.admin!.id }, 'admin.invite');
    return { id: row.id, ...(await issueLink(ctx, row.id, 'invite', INVITE_HOURS)) };
  },
);

const update = action(
  'admins.manage',
  z
    .object({ id: uuid, role: z.enum(ADMIN_ROLES).optional(), status: z.enum(['active', 'disabled']).optional(), full_name: z.string().trim().min(1).max(80).optional() })
    .refine((v) => v.role || v.status || v.full_name, 'Nothing to change'),
  async (ctx, b) => {
    const target = await loadAdmin(ctx, b.id);
    if (target.id === ctx.admin!.id && (b.role || b.status)) throw new HttpError(403, 'forbidden', 'You cannot change your own role or status. Ask another Super Admin.');
    const demoting = target.role === 'super_admin' && ((b.role && b.role !== 'super_admin') || b.status === 'disabled');
    if (demoting && target.status === 'active' && (await activeSuperAdmins(ctx, target.id)) === 0) {
      throw new HttpError(409, 'last_super_admin', 'Nexora must keep at least one active Super Admin.');
    }
    if (b.status === 'active' && target.status === 'invited') throw new HttpError(409, 'conflict', 'This administrator has not accepted the invite yet.');

    const patch: Record<string, unknown> = {};
    if (b.role && b.role !== target.role) patch.role = b.role;
    if (b.status && b.status !== target.status) patch.status = b.status;
    if (b.full_name && b.full_name !== target.full_name) patch.full_name = b.full_name;
    if (!Object.keys(patch).length) return target;

    const actionName = patch.role ? 'admin.role_change' : patch.status === 'disabled' ? 'admin.disable' : patch.status === 'active' ? 'admin.enable' : 'admin.update';
    const row = await mutate(ctx, 'update', 'admin_accounts', target.id, patch, actionName);
    // Role or status changes take effect immediately: existing sessions end.
    if (patch.role || patch.status === 'disabled') await revokeAllSessions(ctx.db, target.id, patch.role ? 'role_changed' : 'disabled');
    return row;
  },
);

/** Issues a one-time reset link that sets a new password AND re-enrols two-factor. Old credentials stop working now. */
const resetAccess = action('admins.manage', z.object({ id: uuid }), async (ctx, b) => {
  const target = await loadAdmin(ctx, b.id);
  if (target.id === ctx.admin!.id) throw new HttpError(403, 'forbidden', 'Use “Change password” for your own account.');
  if (target.status === 'invited') {
    await audit(ctx, 'admin.invite_reissued', { entity_type: 'admin_accounts', entity_id: target.id });
    return issueLink(ctx, target.id, 'invite', INVITE_HOURS);
  }
  await mutate(ctx, 'update', 'admin_accounts', target.id, { totp_secret_enc: null, totp_pending_enc: null, failed_attempts: 0, locked_until: null }, 'admin.reset_access');
  await revokeAllSessions(ctx.db, target.id, 'access_reset');
  return issueLink(ctx, target.id, 'reset', RESET_HOURS);
});

const revokeSessions = action('admins.manage', z.object({ id: uuid }), async (ctx, b) => {
  const target = await loadAdmin(ctx, b.id);
  await revokeAllSessions(ctx.db, target.id, 'revoked_by_admin', target.id === ctx.admin!.id ? ctx.sessionId! : undefined);
  await audit(ctx, 'admin.sessions_revoked', { entity_type: 'admin_accounts', entity_id: target.id });
  return { ok: true };
});

const unlock = action('admins.manage', z.object({ id: uuid }), async (ctx, b) => {
  const target = await loadAdmin(ctx, b.id);
  return mutate(ctx, 'update', 'admin_accounts', target.id, { failed_attempts: 0, locked_until: null }, 'admin.unlock');
});

const matrix = action('roles.view', z.object({}), () =>
  Promise.resolve({
    roles: ADMIN_ROLES.map((r) => ({ key: r, label: ROLE_LABELS[r], permissions: ROLE_PERMISSIONS[r] })),
    permissions: Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description })),
  }),
);

export const ADMIN_ACTIONS: Record<string, Action> = {
  'admins.list': list,
  'admins.directory': directory,
  'admins.invite': invite,
  'admins.update': update,
  'admins.reset_access': resetAccess,
  'admins.revoke_sessions': revokeSessions,
  'admins.unlock': unlock,
  'roles.matrix': matrix,
};
