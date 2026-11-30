import { z } from 'zod';
import { adminClient, CORS_HEADERS, env, HttpError, json } from '../_shared/http.ts';

/**
 * Admin console backend (verify_jwt = false: the admin is not a Supabase user).
 *
 *   { action: "login", username, password }  -> { token, expires_at }
 *   { action: "overview", token }            -> user counts, sign-ups, per-user activity, events
 *
 * The credentials live only in server secrets (ADMIN_USERNAME, ADMIN_PASSWORD_SHA256), never
 * in the app. Login attempts are rate limited per IP and globally. The token is an HMAC-signed
 * expiry (ADMIN_TOKEN_SECRET) valid for 2 hours. The overview is read-only and contains account
 * metadata and counts, not message or transaction content.
 */

const TOKEN_TTL_MS = 2 * 3600_000;

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('login'), username: z.string().trim().min(1).max(200), password: z.string().min(1).max(200) }),
  z.object({ action: z.literal('overview'), token: z.string().min(10).max(1000) }),
]);

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(env('ADMIN_TOKEN_SECRET')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}

/** Constant-time string comparison. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function issueToken(): Promise<{ token: string; expires_at: string }> {
  const exp = Date.now() + TOKEN_TTL_MS;
  const payload = `admin.${exp}`;
  return { token: `${payload}.${await hmac(payload)}`, expires_at: new Date(exp).toISOString() };
}

async function verifyToken(token: string): Promise<void> {
  const [role, exp, sig] = token.split('.');
  if (role !== 'admin' || !exp || !sig) throw new HttpError(401, 'unauthorized', 'Please sign in to the admin console again.');
  if (!same(sig, await hmac(`${role}.${exp}`)) || Number(exp) < Date.now()) throw new HttpError(401, 'unauthorized', 'Your admin session expired. Please sign in again.');
}

async function allowAttempt(req: Request): Promise<boolean> {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('cf-connecting-ip') || 'unknown';
  const db = adminClient();
  const perIp = await db.rpc('admin_login_attempt', { p_bucket: `ip:${(await sha256Hex(ip)).slice(0, 32)}`, p_limit: 5, p_window: '15 minutes' });
  const global = await db.rpc('admin_login_attempt', { p_bucket: 'global', p_limit: 30, p_window: '1 hour' });
  // Fail closed if the limiter is unavailable.
  return !perIp.error && !global.error && perIp.data === true && global.data === true;
}

Deno.serve(async (req: Request): Promise<Response> => {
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
    const parsed = Body.safeParse(raw);
    if (!parsed.success) throw new HttpError(400, 'validation', 'Some details are missing or not valid.');
    const body = parsed.data;

    if (body.action === 'login') {
      if (!(await allowAttempt(req))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait 15 minutes and try again.');
      const userOk = same(body.username.toLowerCase(), env('ADMIN_USERNAME').trim().toLowerCase());
      const passOk = same(await sha256Hex(body.password), env('ADMIN_PASSWORD_SHA256').trim().toLowerCase());
      if (!userOk || !passOk) throw new HttpError(401, 'unauthorized', 'Wrong username or password.');
      return json(await issueToken());
    }

    await verifyToken(body.token);
    const { data, error } = await adminClient().rpc('admin_overview');
    if (error) throw error;
    return json(data);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: { code: err.code, message: err.message } }, err.status);
    const e = err instanceof Error ? err : new Error(String((err as { message?: string })?.message ?? err));
    console.error(JSON.stringify({ fn: 'admin', error: e.name, message: e.message.slice(0, 200) }));
    return json({ error: { code: 'server', message: 'Something went wrong. Please try again.' } }, 500);
  }
});
