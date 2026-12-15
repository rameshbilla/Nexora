import { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { adminClient, HttpError } from '../_shared/http.ts';
import { sha256Hex } from '../_shared/admin/crypto.ts';
import { AdminRole, can, Permission, permissionsFor } from '../_shared/admin/permissions.ts';

/**
 * Shared plumbing for the admin-api function: request context, CORS, session checks,
 * rate limits, audited writes and database error mapping.
 */

export interface AdminIdentity {
  id: string;
  email: string;
  full_name: string;
  role: AdminRole;
  status: string;
}

export interface Ctx {
  req: Request;
  db: SupabaseClient;
  ip: string;
  ua: string;
  admin: AdminIdentity | null;
  sessionId: string | null;
  sessionExpiresAt: string | null;
  can(p: Permission): boolean;
}

/** 'public': no session (sign-in, setup links). 'session': any signed-in admin. Else a permission. */
export type Access = 'public' | 'session' | Permission;

export interface Action {
  access: Access;
  schema: z.ZodType;
  run(ctx: Ctx, body: unknown): Promise<unknown>;
}

export function action<S extends z.ZodType>(access: Access, schema: S, run: (ctx: Ctx, body: z.infer<S>) => Promise<unknown>): Action {
  return { access, schema, run: (ctx, body) => run(ctx, body as z.infer<S>) };
}

export const ADMIN_TOKEN_HEADER = 'x-admin-token';

// ----------------------------------------------------------------------------------- CORS

function allowedOrigins(): string[] {
  return (Deno.env.get('ADMIN_CONSOLE_ORIGINS') ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

export function responseHeaders(req: Request): Record<string, string> {
  const h: Record<string, string> = {
    'Access-Control-Allow-Headers': `authorization, x-client-info, apikey, content-type, ${ADMIN_TOKEN_HEADER}`,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'application/json',
  };
  const origin = req.headers.get('origin');
  if (origin && allowedOrigins().includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

/** Browsers must come from a configured console origin. (Non-browser callers still need a session.) */
export function checkOrigin(req: Request): void {
  const origin = req.headers.get('origin');
  if (origin && !allowedOrigins().includes(origin)) throw new HttpError(403, 'origin', 'This origin is not allowed to use the admin API.');
}

// -------------------------------------------------------------------------------- context

export function clientIp(req: Request): string {
  return (req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('cf-connecting-ip') || 'unknown').slice(0, 64);
}

export function makeCtx(req: Request): Ctx {
  const ctx: Ctx = {
    req,
    db: adminClient(),
    ip: clientIp(req),
    ua: (req.headers.get('user-agent') ?? '').slice(0, 300),
    admin: null,
    sessionId: null,
    sessionExpiresAt: null,
    can: (p) => !!ctx.admin && can(ctx.admin.role, p),
  };
  return ctx;
}

// ------------------------------------------------------------------------------- settings

export interface SessionSettings {
  idleMinutes: number;
  maxHours: number;
  supportAccessMaxDays: number;
}

let settingsCache: { at: number; value: SessionSettings } | null = null;

export function clearSettingsCache(): void {
  settingsCache = null;
}

export async function sessionSettings(db: SupabaseClient): Promise<SessionSettings> {
  if (settingsCache && Date.now() - settingsCache.at < 60_000) return settingsCache.value;
  const { data } = await db.from('app_settings').select('key, value').in('key', ['admin_session_idle_minutes', 'admin_session_max_hours', 'support_access_max_days']);
  const get = (k: string, def: number, min: number, max: number) => {
    const v = Number((data ?? []).find((r) => r.key === k)?.value);
    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
  };
  const value = {
    idleMinutes: get('admin_session_idle_minutes', 30, 5, 120),
    maxHours: get('admin_session_max_hours', 12, 1, 24),
    supportAccessMaxDays: get('support_access_max_days', 7, 1, 7),
  };
  settingsCache = { at: Date.now(), value };
  return value;
}

// ----------------------------------------------------------------------------- rate limit

/** Fixed-window counter (public.admin_login_attempt). Fails closed. */
export async function allow(db: SupabaseClient, bucket: string, limit: number, window: string): Promise<boolean> {
  const { data, error } = await db.rpc('admin_login_attempt', { p_bucket: bucket, p_limit: limit, p_window: window });
  return !error && data === true;
}

export async function bucketKey(prefix: string, value: string): Promise<string> {
  return `${prefix}:${(await sha256Hex(value)).slice(0, 32)}`;
}

// -------------------------------------------------------------------------------- session

const unauthorized = (msg = 'Please sign in to the admin console again.') => new HttpError(401, 'unauthorized', msg);

export async function revokeSession(db: SupabaseClient, id: string, reason: string): Promise<void> {
  await db.from('admin_sessions').update({ revoked_at: new Date().toISOString(), revoke_reason: reason }).eq('id', id).is('revoked_at', null);
}

export async function revokeAllSessions(db: SupabaseClient, adminId: string, reason: string, exceptId?: string): Promise<void> {
  let q = db.from('admin_sessions').update({ revoked_at: new Date().toISOString(), revoke_reason: reason }).eq('admin_id', adminId).is('revoked_at', null);
  if (exceptId) q = q.neq('id', exceptId);
  await q;
}

/** Loads the signed-in admin from the x-admin-token header, enforcing idle and absolute expiry. */
export async function authenticate(ctx: Ctx): Promise<void> {
  const token = ctx.req.headers.get(ADMIN_TOKEN_HEADER) ?? '';
  if (token.length < 20 || token.length > 200) throw unauthorized();
  const { data: s } = await ctx.db
    .from('admin_sessions')
    .select('id, stage, expires_at, last_seen_at, revoked_at, admin:admin_accounts(id, email, full_name, role, status)')
    .eq('token_hash', await sha256Hex(token))
    .maybeSingle();
  if (!s || s.stage !== 'active' || s.revoked_at) throw unauthorized();
  const now = Date.now();
  if (new Date(s.expires_at).getTime() <= now) throw unauthorized('Your admin session expired. Please sign in again.');
  const { idleMinutes } = await sessionSettings(ctx.db);
  const lastSeen = new Date(s.last_seen_at).getTime();
  if (now - lastSeen > idleMinutes * 60_000) {
    await revokeSession(ctx.db, s.id, 'idle');
    throw unauthorized('You were signed out after a period of inactivity.');
  }
  const admin = (Array.isArray(s.admin) ? s.admin[0] : s.admin) as AdminIdentity | null;
  if (!admin || admin.status !== 'active') {
    await revokeSession(ctx.db, s.id, 'account_inactive');
    throw unauthorized();
  }
  // Sliding idle window; written at most once a minute.
  if (now - lastSeen > 60_000) await ctx.db.from('admin_sessions').update({ last_seen_at: new Date(now).toISOString() }).eq('id', s.id);
  ctx.admin = admin;
  ctx.sessionId = s.id;
  ctx.sessionExpiresAt = s.expires_at;
}

export function publicAdmin(a: AdminIdentity) {
  return { id: a.id, email: a.email, full_name: a.full_name, role: a.role, permissions: permissionsFor(a.role) };
}

// ---------------------------------------------------------------------------------- audit

export interface AuditFields {
  entity_type?: string;
  entity_id?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
  /** Overrides for events before sign-in completes (e.g. failed logins). */
  admin_id?: string | null;
  admin_email?: string | null;
  admin_role?: string | null;
}

function auditBase(ctx: Ctx, actionName: string, f: AuditFields = {}): Record<string, unknown> {
  const base: Record<string, unknown> = {
    action: actionName,
    admin_id: f.admin_id !== undefined ? f.admin_id : (ctx.admin?.id ?? null),
    admin_email: f.admin_email !== undefined ? f.admin_email : (ctx.admin?.email ?? null),
    admin_role: f.admin_role !== undefined ? f.admin_role : (ctx.admin?.role ?? null),
    ip: ctx.ip,
    user_agent: ctx.ua,
    session_id: ctx.sessionId,
    metadata: f.metadata ?? {},
  };
  if (f.entity_type) base.entity_type = f.entity_type;
  if (f.entity_id) base.entity_id = f.entity_id;
  if (f.before !== undefined) base.before = f.before;
  if (f.after !== undefined) base.after = f.after;
  return base;
}

/** Appends one audit record. Throws if it cannot be written: an unaudited action must not report success. */
export async function audit(ctx: Ctx, actionName: string, f: AuditFields = {}): Promise<void> {
  const { error } = await ctx.db.rpc('admin_audit_write', { p: auditBase(ctx, actionName, f) });
  if (error) throw dbError(error);
}

export type MutateOp = 'insert' | 'update' | 'upsert' | 'delete';

/** Changes one row and writes its audit record (before / after) in a single transaction. */
export async function mutate<T = Record<string, unknown>>(
  ctx: Ctx,
  op: MutateOp,
  table: string,
  key: string | null,
  row: Record<string, unknown> | null,
  actionName: string,
  f: AuditFields = {},
): Promise<T> {
  const { data, error } = await ctx.db.rpc('admin_mutate', { p_op: op, p_table: table, p_key: key, p_row: row, p_audit: auditBase(ctx, actionName, f) });
  if (error) throw dbError(error);
  return data as T;
}

// --------------------------------------------------------------------------------- errors

interface PgError {
  code?: string;
  message?: string;
}

/** Maps database errors to safe client messages. Our own raised messages (42501/22023/P0002) are shown. */
export function dbError(e: PgError): HttpError {
  switch (e.code) {
    case '42501':
      return new HttpError(403, 'forbidden', e.message ?? 'Not allowed.');
    case 'P0002':
      return new HttpError(404, 'not_found', 'That record no longer exists.');
    case '23505':
      return new HttpError(409, 'conflict', 'That name or key is already in use.');
    case '22023':
    case '23514':
    case '23502':
    case '22P02':
      return new HttpError(400, 'validation', 'Some values are not allowed.');
    default: {
      const err = new HttpError(500, 'server', 'Something went wrong. Please try again.');
      console.error(JSON.stringify({ fn: 'admin-api', db_code: e.code, message: (e.message ?? '').slice(0, 200) }));
      return err;
    }
  }
}

export function must<T>(res: { data: T | null; error: PgError | null }): T {
  if (res.error) throw dbError(res.error);
  return res.data as T;
}

export function notFound(what = 'That record'): HttpError {
  return new HttpError(404, 'not_found', `${what} was not found.`);
}

// -------------------------------------------------------------------------------- helpers

export const uuid = z.string().uuid();
export const semver = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/, 'Use a version like 1.4.0');
export const inAppLink = z.string().regex(/^\/[a-z0-9/_-]*$/, 'Use an in-app path such as /money').max(200);

/** Escapes a user-typed search term for a PostgREST ilike filter. */
export function likeTerm(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/[,()]/g, ' ')}%`;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '';
  return `${local.slice(0, 2)}***@${domain.slice(0, 1)}***`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 4 ? `+** *** ***${digits.slice(-2)}` : '';
}
