import { User } from '@supabase/supabase-js';
import { z } from 'zod';
import { deleteUserAccount } from '../_shared/account-deletion.ts';
import { adminClient, handler, HttpError } from '../_shared/http.ts';

/**
 * Super admin tools for the mobile app: create username accounts, reset a user's password to the
 * default, delete accounts (e.g. sign-ups with made-up emails), and see every user's sign-in activity. Only a caller whose app_metadata.role is
 * 'super_admin' may use it (app_metadata can be set only with the service-role key).
 *
 * Username accounts are ordinary Supabase email accounts on a domain that never receives mail
 * (`<username>@users.nexora.app`, confirmed on creation). The app maps "username" to that address.
 * A new or reset account carries user_metadata.must_change_password, and the app makes the user
 * choose a new password before anything else.
 */

const USERNAME_DOMAIN = 'users.nexora.app';
const DEFAULT_PASSWORD = '123456';
const USERNAME = /^[a-z0-9][a-z0-9._]{2,29}$/;

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list_users') }),
  z.object({
    action: z.literal('create_user'),
    username: z.string().trim().toLowerCase().regex(USERNAME),
    full_name: z.string().trim().min(1).max(80),
  }),
  z.object({ action: z.literal('reset_password'), user_id: z.string().uuid() }),
  z.object({ action: z.literal('delete_user'), user_id: z.string().uuid() }),
  z.object({
    action: z.literal('send_message'),
    /** Empty = every user. */
    user_ids: z.array(z.string().uuid()).max(500).default([]),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().max(2000).default(''),
  }),
  z.object({ action: z.literal('list_tickets'), status: z.enum(['active', 'all', 'open', 'in_progress', 'waiting_user', 'resolved', 'closed']).default('active') }),
  z.object({ action: z.literal('get_ticket'), ticket_id: z.string().uuid() }),
  z.object({
    action: z.literal('reply_ticket'),
    ticket_id: z.string().uuid(),
    body: z.string().trim().max(5000).default(''),
    status: z.enum(['open', 'in_progress', 'waiting_user', 'resolved', 'closed']).optional(),
  }),
  z.object({ action: z.literal('activity'), user_id: z.string().uuid().optional(), limit: z.number().int().min(1).max(500).optional() }),
]);

function usernameOf(u: User): string | null {
  const e = u.email ?? '';
  return e.endsWith(`@${USERNAME_DOMAIN}`) ? e.slice(0, -USERNAME_DOMAIN.length - 1) : null;
}

function summary(u: User) {
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const username = usernameOf(u);
  return {
    id: u.id,
    username,
    email: username ? null : (u.email ?? null),
    phone: u.phone ? `+${u.phone.replace(/^\+/, '')}` : null,
    full_name: typeof meta['full_name'] === 'string' ? meta['full_name'] : '',
    super_admin: u.app_metadata?.['role'] === 'super_admin',
    must_change_password: meta['must_change_password'] === true,
    created_at: u.created_at,
    last_sign_in_at: u.last_sign_in_at ?? null,
  };
}

async function allUsers(): Promise<User[]> {
  const db = adminClient();
  const out: User[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 500 });
    if (error) throw error;
    out.push(...data.users);
    if (data.users.length < 500) break;
  }
  return out;
}

function weakPasswordError(e: { code?: string; message?: string }): never {
  if (e.code === 'weak_password')
    throw new HttpError(400, 'weak_password', 'The server password policy rejects the default password 123456. In Supabase, set the minimum password length to 6 with no character rules.');
  throw e;
}

Deno.serve(
  handler({ name: 'user-admin', schema, perMinute: 60 }, async ({ user, body }) => {
    if (user.app_metadata?.['role'] !== 'super_admin') throw new HttpError(403, 'forbidden', 'Only the super admin can do this.');
    const db = adminClient();

    switch (body.action) {
      case 'list_users': {
        const users = (await allUsers()).map(summary);
        users.sort((a, b) => (b.last_sign_in_at ?? '').localeCompare(a.last_sign_in_at ?? '') || b.created_at.localeCompare(a.created_at));
        return { users, default_password: DEFAULT_PASSWORD };
      }

      case 'create_user': {
        const { data, error } = await db.auth.admin.createUser({
          email: `${body.username}@${USERNAME_DOMAIN}`,
          password: DEFAULT_PASSWORD,
          email_confirm: true,
          user_metadata: { full_name: body.full_name, username: body.username, must_change_password: true },
        });
        if (error) {
          if (error.code === 'email_exists' || error.code === 'user_already_exists' || (error.status === 422 && /already/i.test(error.message)))
            throw new HttpError(400, 'username_taken', `The username "${body.username}" is already taken.`);
          weakPasswordError(error);
        }
        return { user: summary(data.user!), default_password: DEFAULT_PASSWORD };
      }

      case 'reset_password': {
        const { data: found, error: getErr } = await db.auth.admin.getUserById(body.user_id);
        if (getErr || !found.user) throw new HttpError(400, 'not_found', 'That user no longer exists.');
        const { data, error } = await db.auth.admin.updateUserById(body.user_id, {
          password: DEFAULT_PASSWORD,
          user_metadata: { ...(found.user.user_metadata ?? {}), must_change_password: true },
        });
        if (error) weakPasswordError(error);
        return { user: summary(data.user), default_password: DEFAULT_PASSWORD };
      }

      case 'delete_user': {
        if (body.user_id === user.id) throw new HttpError(400, 'self', 'You cannot delete your own account here.');
        const { data: found, error: getErr } = await db.auth.admin.getUserById(body.user_id);
        if (getErr || !found.user) throw new HttpError(400, 'not_found', 'That user no longer exists.');
        if (found.user.app_metadata?.['role'] === 'super_admin') throw new HttpError(400, 'super_admin', 'A super admin account cannot be deleted here.');
        // Same steps as a user deleting their own account: mailbox tokens, files, then every row.
        await deleteUserAccount(body.user_id, { deleted_by: 'super_admin' });
        return { deleted: true };
      }

      case 'send_message': {
        const { data, error } = await db.rpc('send_admin_message', { p_user_ids: body.user_ids, p_title: body.title, p_body: body.body });
        if (error) throw error;
        return { sent: Number(data ?? 0) };
      }

      // Support inbox (migration 0030). Users' tickets and replies also arrive as notifications.
      case 'list_tickets': {
        const { data, error } = await db.rpc('admin_app_tickets', { p_status: body.status });
        if (error) throw error;
        return { tickets: data ?? [] };
      }

      case 'get_ticket': {
        const { data, error } = await db.rpc('admin_app_ticket', { p_ticket: body.ticket_id });
        if (error) throw error;
        if (!data) throw new HttpError(400, 'not_found', 'That support request no longer exists.');
        return data;
      }

      case 'reply_ticket': {
        if (!body.body && !body.status) throw new HttpError(400, 'validation', 'Write a reply or choose a status.');
        const { data, error } = await db.rpc('admin_app_ticket_reply', { p_ticket: body.ticket_id, p_body: body.body, p_status: body.status ?? null });
        if (error) throw error;
        return data;
      }

      case 'activity': {
        // auth_events is read through admin_login_history() (granted to service_role), one user at a time.
        const limit = body.limit ?? 200;
        const ids = body.user_id ? [body.user_id] : (await allUsers()).sort((a, b) => (b.last_sign_in_at ?? '').localeCompare(a.last_sign_in_at ?? '')).slice(0, 200).map((u) => u.id);
        const perUser = body.user_id ? limit : Math.min(limit, 50);
        const events: Array<{ at: string; user_id: string; event: string; channel: string; identifier: null; detail: string | null }> = [];
        for (let i = 0; i < ids.length; i += 10) {
          const chunk = ids.slice(i, i + 10);
          const results = await Promise.all(chunk.map((id) => db.rpc('admin_login_history', { p_user: id, p_limit: perUser })));
          results.forEach((r, j) => {
            if (r.error) throw r.error;
            for (const e of (r.data ?? []) as Array<{ at: string; event: string; channel: string; detail: string | null }>)
              events.push({ at: e.at, user_id: chunk[j], event: e.event, channel: e.channel, identifier: null, detail: e.detail });
          });
        }
        events.sort((a, b) => b.at.localeCompare(a.at));
        return { events: events.slice(0, limit) };
      }
    }
  }),
);
