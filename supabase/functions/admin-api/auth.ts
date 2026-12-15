import { z } from 'zod';
import { env, HttpError } from '../_shared/http.ts';
import {
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  hashPassword,
  needsRehash,
  otpauthUri,
  passwordProblem,
  randomToken,
  sha256Hex,
  verifyPassword,
  verifyTotp,
} from '../_shared/admin/crypto.ts';
import { permissionsFor } from '../_shared/admin/permissions.ts';
import { Action, action, AdminIdentity, allow, audit, bucketKey, Ctx, must, mutate, publicAdmin, revokeAllSessions, revokeSession, sessionSettings, uuid } from './core.ts';

/**
 * Admin sign-in, two-step:
 *   auth.login  { email, password }   -> { challenge }        (5-minute, single-purpose token)
 *   auth.verify { challenge, code }   -> { token, admin, … }  (TOTP; new session token issued)
 * Invite and reset links (auth.setup_info / auth.setup_complete) set the password and enrol TOTP.
 * Every failure returns the same message so accounts cannot be enumerated.
 */

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const MFA_MINUTES = 5;
const MFA_MAX_ATTEMPTS = 5;
const SIGN_IN_FAILED = 'Sign-in failed. Check your details, or wait 15 minutes if you tried several times.';

const email = z.string().trim().toLowerCase().email().max(254);
const code = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');
const linkToken = z.string().trim().min(20).max(200);

function encKey(): string {
  return env('ADMIN_ENCRYPTION_KEY');
}

interface AccountRow extends AdminIdentity {
  password_hash: string | null;
  totp_secret_enc: string | null;
  totp_pending_enc: string | null;
  totp_last_step: number;
  failed_attempts: number;
  locked_until: string | null;
}

const ACCOUNT_COLS = 'id, email, full_name, role, status, password_hash, totp_secret_enc, totp_pending_enc, totp_last_step, failed_attempts, locked_until';

async function loadAccount(ctx: Ctx, by: { id?: string; email?: string }): Promise<AccountRow | null> {
  let q = ctx.db.from('admin_accounts').select(ACCOUNT_COLS);
  q = by.id ? q.eq('id', by.id) : q.eq('email', by.email ?? '');
  return must(await q.maybeSingle()) as AccountRow | null;
}

async function newSession(ctx: Ctx, adminId: string, stage: 'mfa' | 'active', minutes: number) {
  const token = randomToken();
  const expires = new Date(Date.now() + minutes * 60_000).toISOString();
  const row = must(
    await ctx.db
      .from('admin_sessions')
      .insert({ admin_id: adminId, token_hash: await sha256Hex(token), stage, expires_at: expires, ip: ctx.ip, user_agent: ctx.ua })
      .select('id')
      .single(),
  ) as { id: string };
  return { token, id: row.id, expires_at: expires };
}

const login = action('public', z.object({ email, password: z.string().min(1).max(200) }), async (ctx, b) => {
  const okIp = await allow(ctx.db, await bucketKey('admin:login:ip', ctx.ip), 10, '15 minutes');
  const okEmail = await allow(ctx.db, await bucketKey('admin:login:email', b.email), 10, '15 minutes');
  if (!okIp || !okEmail) {
    await audit(ctx, 'auth.login_rate_limited', { admin_email: b.email, admin_id: null, admin_role: null });
    throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait 15 minutes and try again.');
  }

  const acct = await loadAccount(ctx, { email: b.email });
  // Always run the hash, so a missing account takes as long as a wrong password.
  const passwordOk = await verifyPassword(b.password, acct?.password_hash);
  const locked = !!acct?.locked_until && new Date(acct.locked_until).getTime() > Date.now();

  const reason = !acct ? 'unknown_account' : locked ? 'locked' : acct.status !== 'active' ? `status_${acct.status}` : !passwordOk ? 'bad_password' : !acct.totp_secret_enc ? 'no_2fa' : null;
  if (reason) {
    if (acct && reason === 'bad_password') {
      const failed = acct.failed_attempts + 1;
      const lock = failed >= MAX_FAILED;
      await ctx.db
        .from('admin_accounts')
        .update(lock ? { failed_attempts: 0, locked_until: new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() } : { failed_attempts: failed })
        .eq('id', acct.id);
      if (lock) await audit(ctx, 'auth.account_locked', { admin_id: acct.id, admin_email: acct.email, admin_role: acct.role, entity_type: 'admin_accounts', entity_id: acct.id });
    }
    await audit(ctx, 'auth.login_failed', { admin_id: acct?.id ?? null, admin_email: b.email, admin_role: acct?.role ?? null, metadata: { reason } });
    throw new HttpError(401, 'unauthorized', SIGN_IN_FAILED);
  }

  const a = acct as AccountRow;
  const patch: Record<string, unknown> = {};
  if (a.failed_attempts) patch.failed_attempts = 0;
  if (a.password_hash && needsRehash(a.password_hash)) patch.password_hash = await hashPassword(b.password);
  if (Object.keys(patch).length) await ctx.db.from('admin_accounts').update(patch).eq('id', a.id);

  const challenge = await newSession(ctx, a.id, 'mfa', MFA_MINUTES);
  return { stage: 'mfa', challenge: challenge.token, expires_at: challenge.expires_at };
});

const verify = action('public', z.object({ challenge: linkToken, code }), async (ctx, b) => {
  const expired = new HttpError(401, 'unauthorized', 'Your sign-in expired. Please start again.');
  const s = must(
    await ctx.db.from('admin_sessions').select('id, admin_id, stage, expires_at, revoked_at, mfa_attempts').eq('token_hash', await sha256Hex(b.challenge)).maybeSingle(),
  ) as { id: string; admin_id: string; stage: string; expires_at: string; revoked_at: string | null; mfa_attempts: number } | null;
  if (!s || s.stage !== 'mfa' || s.revoked_at || new Date(s.expires_at).getTime() <= Date.now()) throw expired;
  if (s.mfa_attempts >= MFA_MAX_ATTEMPTS) {
    await revokeSession(ctx.db, s.id, 'mfa_attempts');
    throw expired;
  }
  const a = await loadAccount(ctx, { id: s.admin_id });
  if (!a || a.status !== 'active' || !a.totp_secret_enc) throw expired;

  const step = await verifyTotp(await decryptSecret(a.totp_secret_enc, encKey()), b.code, Date.now(), Number(a.totp_last_step));
  if (step === null) {
    await ctx.db.from('admin_sessions').update({ mfa_attempts: s.mfa_attempts + 1 }).eq('id', s.id);
    await audit(ctx, 'auth.mfa_failed', { admin_id: a.id, admin_email: a.email, admin_role: a.role });
    throw new HttpError(401, 'bad_code', 'That code is not right. Check your authenticator app and try again.');
  }
  // Claim the step atomically: a code can be used once, even by two requests at the same moment.
  const claimed = must(
    await ctx.db
      .from('admin_accounts')
      .update({ totp_last_step: step, last_login_at: new Date().toISOString(), last_login_ip: ctx.ip, locked_until: null })
      .eq('id', a.id)
      .lt('totp_last_step', step)
      .select('id'),
  ) as unknown[];
  if (!claimed.length) throw new HttpError(401, 'bad_code', 'That code was already used. Wait for the next one.');

  // A fresh token for the real session; the challenge token dies here.
  await revokeSession(ctx.db, s.id, 'mfa_complete');
  const { idleMinutes, maxHours } = await sessionSettings(ctx.db);
  const session = await newSession(ctx, a.id, 'active', maxHours * 60);
  ctx.admin = a;
  ctx.sessionId = session.id;
  await audit(ctx, 'auth.login', { entity_type: 'admin_accounts', entity_id: a.id });
  return { token: session.token, expires_at: session.expires_at, idle_minutes: idleMinutes, admin: publicAdmin(a) };
});

// ------------------------------------------------------------------- invite / reset links

async function loadLink(ctx: Ctx, token: string) {
  const t = must(
    await ctx.db.from('admin_tokens').select('id, admin_id, purpose, expires_at, used_at').eq('token_hash', await sha256Hex(token)).maybeSingle(),
  ) as { id: string; admin_id: string; purpose: 'invite' | 'reset'; expires_at: string; used_at: string | null } | null;
  if (!t || t.used_at || new Date(t.expires_at).getTime() <= Date.now()) throw new HttpError(400, 'link_invalid', 'This link is invalid or has expired. Ask a Super Admin for a new one.');
  const a = await loadAccount(ctx, { id: t.admin_id });
  if (!a) throw new HttpError(400, 'link_invalid', 'This link is invalid or has expired.');
  return { link: t, account: a };
}

const setupInfo = action('public', z.object({ token: linkToken }), async (ctx, b) => {
  if (!(await allow(ctx.db, await bucketKey('admin:setup:ip', ctx.ip), 30, '15 minutes'))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait and try again.');
  const { link, account } = await loadLink(ctx, b.token);
  let secret: string;
  if (account.totp_pending_enc) {
    secret = await decryptSecret(account.totp_pending_enc, encKey());
  } else {
    secret = generateTotpSecret();
    await ctx.db.from('admin_accounts').update({ totp_pending_enc: await encryptSecret(secret, encKey()) }).eq('id', account.id);
  }
  return {
    purpose: link.purpose,
    email: account.email,
    full_name: account.full_name,
    role: account.role,
    expires_at: link.expires_at,
    totp_secret: secret,
    otpauth_uri: otpauthUri(secret, account.email),
  };
});

const setupComplete = action('public', z.object({ token: linkToken, password: z.string().min(1).max(128), code }), async (ctx, b) => {
  if (!(await allow(ctx.db, await bucketKey('admin:setup:ip', ctx.ip), 30, '15 minutes'))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait and try again.');
  const { link, account } = await loadLink(ctx, b.token);
  const problem = passwordProblem(b.password, account.email);
  if (problem) throw new HttpError(400, 'weak_password', problem);
  if (!account.totp_pending_enc) throw new HttpError(400, 'link_invalid', 'Reload this page to get your authenticator key.');
  const pending = await decryptSecret(account.totp_pending_enc, encKey());
  const step = await verifyTotp(pending, b.code, Date.now(), 0);
  if (step === null) throw new HttpError(400, 'bad_code', 'That code is not right. Check the key in your authenticator app and try again.');

  // Claim the link first so it cannot be used twice.
  const claimed = must(await ctx.db.from('admin_tokens').update({ used_at: new Date().toISOString() }).eq('id', link.id).is('used_at', null).select('id')) as unknown[];
  if (!claimed.length) throw new HttpError(400, 'link_invalid', 'This link was already used.');

  ctx.admin = account;
  await mutate(
    ctx,
    'update',
    'admin_accounts',
    account.id,
    {
      password_hash: await hashPassword(b.password),
      totp_secret_enc: account.totp_pending_enc,
      totp_pending_enc: null,
      totp_last_step: step,
      status: account.status === 'invited' ? 'active' : account.status,
      failed_attempts: 0,
      locked_until: null,
      password_changed_at: new Date().toISOString(),
    },
    link.purpose === 'invite' ? 'admin.invite_accepted' : 'admin.access_reset_completed',
  );
  await revokeAllSessions(ctx.db, account.id, 'credentials_reset');
  return { ok: true, email: account.email };
});

// ------------------------------------------------------------------------ signed-in actions

const me = action('session', z.object({}), async (ctx) => {
  const { idleMinutes } = await sessionSettings(ctx.db);
  return { admin: publicAdmin(ctx.admin!), session: { id: ctx.sessionId, expires_at: ctx.sessionExpiresAt, idle_minutes: idleMinutes } };
});

const logout = action('session', z.object({}), async (ctx) => {
  await revokeSession(ctx.db, ctx.sessionId!, 'logout');
  await audit(ctx, 'auth.logout', { entity_type: 'admin_accounts', entity_id: ctx.admin!.id });
  return { ok: true };
});

const sessions = action('session', z.object({}), async (ctx) => {
  const rows = must(
    await ctx.db
      .from('admin_sessions')
      .select('id, created_at, last_seen_at, expires_at, ip, user_agent')
      .eq('admin_id', ctx.admin!.id)
      .eq('stage', 'active')
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }),
  ) as { id: string }[];
  return rows.map((r) => ({ ...r, current: r.id === ctx.sessionId }));
});

const revokeOwnSession = action('session', z.object({ id: uuid }), async (ctx, b) => {
  const rows = must(
    await ctx.db.from('admin_sessions').update({ revoked_at: new Date().toISOString(), revoke_reason: 'user_revoked' }).eq('id', b.id).eq('admin_id', ctx.admin!.id).is('revoked_at', null).select('id'),
  ) as unknown[];
  if (rows.length) await audit(ctx, 'auth.session_revoked', { entity_type: 'admin_sessions', entity_id: b.id });
  return { ok: true };
});

const changePassword = action('session', z.object({ current: z.string().min(1).max(200), next: z.string().min(1).max(128), code }), async (ctx, b) => {
  const a = (await loadAccount(ctx, { id: ctx.admin!.id }))!;
  if (!(await allow(ctx.db, await bucketKey('admin:pwchange', a.id), 5, '15 minutes'))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait 15 minutes.');
  if (!(await verifyPassword(b.current, a.password_hash))) throw new HttpError(400, 'bad_password', 'Your current password is not right.');
  const step = a.totp_secret_enc ? await verifyTotp(await decryptSecret(a.totp_secret_enc, encKey()), b.code, Date.now(), Number(a.totp_last_step)) : null;
  if (step === null) throw new HttpError(400, 'bad_code', 'That code is not right.');
  const problem = passwordProblem(b.next, a.email);
  if (problem) throw new HttpError(400, 'weak_password', problem);
  if (await verifyPassword(b.next, a.password_hash)) throw new HttpError(400, 'weak_password', 'Choose a password you have not used here before.');
  await mutate(ctx, 'update', 'admin_accounts', a.id, { password_hash: await hashPassword(b.next), totp_last_step: step, password_changed_at: new Date().toISOString() }, 'admin.password_changed');
  await revokeAllSessions(ctx.db, a.id, 'password_changed', ctx.sessionId!);
  return { ok: true };
});

export const AUTH_ACTIONS: Record<string, Action> = {
  'auth.login': login,
  'auth.verify': verify,
  'auth.setup_info': setupInfo,
  'auth.setup_complete': setupComplete,
  'auth.me': me,
  'auth.logout': logout,
  'auth.sessions': sessions,
  'auth.revoke_session': revokeOwnSession,
  'auth.change_password': changePassword,
};

// Re-exported for tests.
export { permissionsFor };
