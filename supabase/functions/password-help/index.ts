import { z } from 'zod';
import { adminClient, CORS_HEADERS, HttpError, json } from '../_shared/http.ts';

/**
 * "Forgot password" for username accounts, before sign-in (verify_jwt is off). The user sends
 * their username and a short message; every super admin gets an in-app notification that opens
 * the request with a "Reset password" button (/admin/password-request/:userId).
 *
 * The answer is the same whether or not the username exists, so it cannot be used to find
 * accounts. Limited per IP and per username through admin_login_attempt().
 */

const schema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._]{2,29}$/),
  message: z.string().trim().max(300).optional().default(''),
});

const OK = { ok: true, message: 'Your request was sent to the admin. They will reset your password and tell you the new one.' };

async function allowed(bucket: string, limit: number, window: string): Promise<boolean> {
  const { data, error } = await adminClient().rpc('admin_login_attempt', { p_bucket: bucket, p_limit: limit, p_window: window });
  return !error && data === true;
}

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
    if (!parsed.success) throw new HttpError(400, 'validation', 'Enter your username (3–30 letters, numbers, dots or underscores).');
    const { username, message } = parsed.data;

    const ip = (req.headers.get('x-forwarded-for') ?? req.headers.get('cf-connecting-ip') ?? '').split(',')[0].trim();
    if (!(await allowed(`pwhelp:ip:${await sha(ip)}`, 10, '1 hour')) || !(await allowed(`pwhelp:user:${username}`, 3, '1 hour')))
      throw new HttpError(429, 'rate_limited', 'Too many requests. Please wait a while and try again.');

    // Finds the account and notifies every super admin (see migration 0028). Returns 0 when the
    // username does not exist: the answer stays the same so usernames cannot be discovered.
    const { error } = await adminClient().rpc('request_password_help', { p_username: username, p_message: message });
    if (error) throw error;
    return json(OK);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: { code: err.code, message: err.message } }, err.status);
    const e = err instanceof Error ? err : new Error(String(err));
    console.error(JSON.stringify({ fn: 'password-help', error: e.name, message: e.message.slice(0, 200) }));
    return json({ error: { code: 'server', message: 'Something went wrong. Please try again.' } }, 500);
  }
});
