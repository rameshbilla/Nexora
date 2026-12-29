import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { adminClient, CORS_HEADERS, env, HttpError, json } from '../_shared/http.ts';

/**
 * What a customer does before signing in (verify_jwt is off):
 *  - inspect:  who an activation or reset code is for
 *  - activate: choose the password; makes the account, or sets the new password
 *  - login:    sign in with the mobile number the owner registered
 *  - blocked:  why a sign-in was refused, only with the right password
 *  - forgot:   tell the owner a new password is needed
 * Codes have 80 random bits, work once and expire; only their SHA-256 is stored. Every action is
 * limited per IP, and per code / number. Passwords and codes are never logged.
 */

const USERNAME_DOMAIN = 'users.nexora.app';
const password = z.string().min(8).max(72).regex(/[A-Za-z]/).regex(/\d/);
const code = z.string().trim().min(16).max(40);
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('inspect'), code }),
  z.object({ action: z.literal('activate'), code, password }),
  z.object({ action: z.literal('login'), mobile: z.string().regex(/^\+[1-9]\d{7,14}$/), password: z.string().min(1).max(200) }),
  z.object({ action: z.literal('blocked'), username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._]{2,29}$/), password: z.string().min(1).max(200) }),
  z.object({ action: z.literal('forgot'), identifier: z.string().trim().toLowerCase().min(3).max(40), message: z.string().trim().max(300).default('') }),
]);

const WRONG = () => new HttpError(400, 'invalid_credentials', 'Mobile number or password is incorrect.');
const BAD_CODE = () => new HttpError(400, 'invalid_code', 'This code is wrong, already used or expired. Ask your owner for a new one.');

async function sha(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(d.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'method', 'Use POST.');
    const text = await req.text();
    if (text.length > 4000) throw new HttpError(413, 'too_large', 'Request is too large.');
    let raw: unknown;
    try {
      raw = JSON.parse(text || '{}');
    } catch {
      throw new HttpError(400, 'bad_json', 'Request body must be JSON.');
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      if (field === 'password') throw new HttpError(400, 'weak_password', 'Choose a password of at least 8 characters with letters and numbers.');
      if (field === 'code') throw BAD_CODE();
      throw new HttpError(400, 'validation', 'Some details are missing or not valid.');
    }
    const body = parsed.data;
    const db = adminClient();
    const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw new Error(`${fn}: ${error.message}`);
      return data as T;
    };
    const limit = async (bucket: string, n: number) => {
      if (!(await call<boolean>('consume_portal_try', { p_bucket: bucket, p_limit: n }))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait an hour and try again.');
    };
    const ip = await sha((req.headers.get('x-forwarded-for') ?? req.headers.get('cf-connecting-ip') ?? '').split(',')[0].trim());

    switch (body.action) {
      case 'inspect': {
        await limit(`code:${ip}`, 30);
        const info = await call<Record<string, unknown> | null>('customer_invite_inspect', { p_code: body.code });
        if (!info) throw BAD_CODE();
        return json(info);
      }

      case 'activate': {
        await limit(`code:${ip}`, 30);
        const c = await call<{ invite_id: string; kind: string; name: string; username: string; auth_user_id: string | null } | null>('customer_invite_claim', { p_code: body.code });
        if (!c) throw BAD_CODE();
        let created: string | null = null;
        try {
          if (c.kind === 'activate') {
            const { data, error } = await db.auth.admin.createUser({
              email: `${c.username}@${USERNAME_DOMAIN}`, password: body.password, email_confirm: true, user_metadata: { full_name: c.name, username: c.username },
            });
            if (error) {
              if (error.code === 'email_exists' || error.code === 'user_already_exists') throw new HttpError(409, 'username_taken', 'This username was taken meanwhile. Ask your owner to change it and send a new link.');
              if (error.code === 'weak_password') throw new HttpError(400, 'weak_password', 'Choose a stronger password: at least 8 characters with letters and numbers.');
              throw error;
            }
            created = data.user!.id;
            await call('customer_invite_finish', { p_invite: c.invite_id, p_user: created });
          } else {
            const { error } = await db.auth.admin.updateUserById(c.auth_user_id!, { password: body.password });
            if (error) {
              if (error.code === 'weak_password' || error.code === 'same_password') throw new HttpError(400, 'weak_password', 'Choose a different, stronger password: at least 8 characters with letters and numbers.');
              throw error;
            }
            await call('customer_end_sessions', { p_user: c.auth_user_id }).catch(() => undefined);
            await call('customer_invite_finish', { p_invite: c.invite_id, p_user: c.auth_user_id });
          }
        } catch (e) {
          // Nothing half-made: remove the account and let the code be used again.
          if (created) await db.auth.admin.deleteUser(created).catch(() => undefined);
          await call('customer_invite_release', { p_invite: c.invite_id }).catch(() => undefined);
          throw e;
        }
        return json({ username: c.username });
      }

      case 'login': {
        await limit(`login:${ip}`, 40);
        await limit(`login:${await sha(body.mobile)}`, 15);
        const emails = await call<string[]>('customer_login_emails', { p_mobile: body.mobile });
        for (const email of emails) {
          const client = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
          const { data } = await client.auth.signInWithPassword({ email, password: body.password });
          if (data.session) return json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
          const blocked = await call<unknown>('customer_blocked_reason', { p_email: email, p_password: body.password });
          if (blocked) return json({ blocked });
        }
        throw WRONG();
      }

      case 'blocked': {
        await limit(`login:${ip}`, 40);
        await limit(`login:${await sha(body.username)}`, 15);
        return json({ blocked: await call<unknown>('customer_blocked_reason', { p_email: `${body.username}@${USERNAME_DOMAIN}`, p_password: body.password }) });
      }

      case 'forgot': {
        await limit(`forgot:${ip}`, 10);
        await limit(`forgot:${await sha(body.identifier)}`, 3);
        const customer = await call<boolean>('customer_forgot', { p_identifier: body.identifier });
        // Other username accounts are looked after by the super admin, as before.
        if (!customer && /^[a-z0-9][a-z0-9._]{2,29}$/.test(body.identifier)) await call('request_password_help', { p_username: body.identifier, p_message: body.message });
        // The same answer whether or not the account exists.
        return json({ ok: true });
      }
    }
  } catch (err) {
    if (err instanceof HttpError) return json({ error: { code: err.code, message: err.message } }, err.status);
    const e = err instanceof Error ? err : new Error(String(err));
    console.error(JSON.stringify({ fn: 'customer-access', error: e.name, message: e.message.slice(0, 200) }));
    return json({ error: { code: 'server', message: 'Something went wrong. Please try again.' } }, 500);
  }
});
