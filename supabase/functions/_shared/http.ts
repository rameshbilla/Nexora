import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { z } from 'zod';
import { consumeRateLimit } from './ratelimit.ts';

/**
 * Shared request handling for every Edge Function:
 *  - CORS preflight
 *  - JWT verification (the user is loaded from the token, never from the body)
 *  - per-user rate limiting
 *  - Zod body validation
 *  - one error shape: { error: { code, message } } with safe messages only
 */

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
}

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new HttpError(500, 'config', `Server is missing configuration (${name}).`);
  return v;
}

/** Client that acts as the caller: every query is subject to RLS. */
export function userClient(authHeader: string): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Service-role client. Bypasses RLS, so use only for narrowly scoped server work
 * (token vault, scheduled jobs, account deletion) and always filter by a verified user id.
 */
export function adminClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface Ctx<B> {
  req: Request;
  body: B;
  user: User;
  db: SupabaseClient;
}

interface Options<S extends z.ZodType> {
  name: string;
  schema: S;
  /** Requests per user per minute. */
  perMinute?: number;
}

export function handler<S extends z.ZodType>(opts: Options<S>, fn: (ctx: Ctx<z.infer<S>>) => Promise<unknown>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
    const started = Date.now();
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'method', 'Use POST.');
      const auth = req.headers.get('Authorization');
      if (!auth?.startsWith('Bearer ')) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
      const db = userClient(auth);
      const { data, error } = await db.auth.getUser(auth.slice(7));
      if (error || !data.user) throw new HttpError(401, 'unauthorized', 'Your session expired. Please sign in again.');

      if (!(await consumeRateLimit(data.user.id, opts.name, opts.perMinute ?? 30))) {
        throw new HttpError(429, 'rate_limited', 'Too many requests. Please wait a minute and try again.');
      }

      let raw: unknown = {};
      const text = await req.text();
      if (text) {
        if (text.length > 64_000) throw new HttpError(413, 'too_large', 'Request is too large.');
        try {
          raw = JSON.parse(text);
        } catch {
          throw new HttpError(400, 'bad_json', 'Request body must be JSON.');
        }
      }
      const parsed = opts.schema.safeParse(raw);
      if (!parsed.success) throw new HttpError(400, 'validation', 'Some details are missing or not valid.');

      const result = await fn({ req, body: parsed.data, user: data.user, db });
      return json(result ?? { ok: true });
    } catch (err) {
      if (err instanceof HttpError) return json({ error: { code: err.code, message: err.message } }, err.status);
      // Log name + message only: never request bodies, which may contain financial text.
      const e = err instanceof Error ? err : new Error(String(err));
      console.error(JSON.stringify({ fn: opts.name, error: e.name, message: e.message.slice(0, 200), ms: Date.now() - started }));
      return json({ error: { code: 'server', message: 'Something went wrong. Please try again.' } }, 500);
    }
  };
}

/** For functions invoked by pg_cron with the service-role key (no end user). */
export function requireServiceRole(req: Request): void {
  const auth = req.headers.get('Authorization') ?? '';
  if (auth !== `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`) throw new HttpError(401, 'unauthorized', 'Not allowed.');
}

export async function audit(userId: string, action: string, metadata: Record<string, unknown> = {}): Promise<void> {
  await adminClient().from('audit_logs').insert({ user_id: userId, actor_id: userId, action, metadata });
}
