import { inject, Injectable } from '@angular/core';
import { AuthError as SbAuthError, FunctionsHttpError, Session } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';
import { Profile } from '../../shared/models/domain';
import { SUPABASE } from '../supabase/supabase.client';
import { BlockedInfo, parseBlocked } from './account-blocked';
import { AuthBackend, AuthCapabilities, AuthError, AuthEvent, AuthSession, OtpPurpose, SignUpResult } from './auth-backend';
import { AuthIdentifier, usernameFromEmail } from './identifier';

const PROFILE_COLS = 'id, full_name, email, phone, avatar_path, plan, locale, timezone';

function toSession(s: Session | null): AuthSession | null {
  if (!s?.user) return null;
  const phone = s.user.phone ? (s.user.phone.startsWith('+') ? s.user.phone : `+${s.user.phone}`) : '';
  return {
    userId: s.user.id,
    email: s.user.email ?? '',
    phone,
    emailConfirmed: !!s.user.email_confirmed_at || !!s.user.phone_confirmed_at,
    mustChangePassword: s.user.user_metadata?.['must_change_password'] === true,
    superAdmin: s.user.app_metadata?.['role'] === 'super_admin',
  };
}

export function mapError(err: SbAuthError | null | unknown, id?: AuthIdentifier): AuthError {
  const e = err as SbAuthError | null;
  const code = e?.code ?? '';
  const phone = id?.kind === 'phone';
  if (code === 'invalid_credentials')
    return new AuthError(phone ? 'Mobile number or password is incorrect.' : usernameFromEmail(id?.value) ? 'Username or password is incorrect.' : 'Email or password is incorrect.', 'invalid_credentials');
  if (code === 'user_banned') return new AuthError('This account is blocked. Please contact your admin.', 'account_blocked');
  if (code === 'email_not_confirmed') return new AuthError('Please verify your email first. Enter the code we sent you.', 'email_not_confirmed');
  if (code === 'phone_not_confirmed') return new AuthError('Please verify your mobile number first. Enter the code we sent you.', 'phone_not_confirmed');
  if (code === 'same_password') return new AuthError('Your new password must be different from the current one.', 'weak_password');
  if (code === 'weak_password') return new AuthError('Choose a stronger password: at least 8 characters with letters and numbers.', 'weak_password');
  if (code === 'user_already_exists' || code === 'email_exists') return new AuthError('An account with this email already exists. Sign in instead.', 'email_taken');
  if (code === 'phone_exists') return new AuthError('An account with this mobile number already exists. Sign in instead.', 'phone_taken');
  if (code === 'otp_expired' || code === 'invalid_otp') return new AuthError('That code is wrong or has expired. Check it, or send a new code.', 'invalid_otp');
  if (code === 'phone_provider_disabled' || (phone && code === 'otp_disabled'))
    return new AuthError('Sign-up with a mobile number is not switched on yet. Please use your email for now.', 'otp_unavailable');
  if (code === 'user_not_found' || code === 'otp_disabled' || code === 'signup_disabled')
    return new AuthError(phone ? 'No account uses this mobile number. Create an account first.' : 'No account uses this email. Create an account first.', 'no_account');
  if (code === 'sms_send_failed' || code === 'email_provider_disabled')
    return new AuthError(phone ? 'We could not send an SMS code right now. Try again later, or use your email.' : 'We could not send the email code right now. Try again later.', 'otp_unavailable');
  if (code === 'over_request_rate_limit' || code === 'over_sms_send_rate_limit' || code === 'over_email_send_rate_limit' || e?.status === 429)
    return new AuthError('Too many attempts. Wait a minute and try again.', 'rate_limited');
  if (typeof navigator !== 'undefined' && !navigator.onLine) return new AuthError('You are offline. Connect to the internet and try again.', 'network');
  return new AuthError('Something went wrong. Please try again.', 'unknown');
}

/** `{ email }` or `{ phone }` for the Supabase auth calls. */
function target(id: AuthIdentifier): { email: string } | { phone: string } {
  return id.kind === 'email' ? { email: id.value } : { phone: id.value };
}

@Injectable()
export class SupabaseAuthBackend extends AuthBackend {
  private readonly sb = inject(SUPABASE);

  async currentSession(): Promise<AuthSession | null> {
    const { data } = await this.sb.auth.getSession();
    return toSession(data.session);
  }

  onChange(cb: (s: AuthSession | null) => void): () => void {
    const { data } = this.sb.auth.onAuthStateChange((_event, session) => cb(toSession(session)));
    return () => data.subscription.unsubscribe();
  }

  async signUp(fullName: string, id: AuthIdentifier, password: string): Promise<SignUpResult> {
    const options = { data: { full_name: fullName }, ...(id.kind === 'email' ? { emailRedirectTo: environment.oauthRedirect } : {}) };
    const { data, error } = await this.sb.auth.signUp({ ...target(id), password, options } as Parameters<typeof this.sb.auth.signUp>[0]);
    if (error) throw mapError(error, id);
    // With confirmations on, an address that is already registered comes back with no identities.
    if (data.user && !data.session && (data.user.identities?.length ?? 0) === 0) throw mapError({ code: id.kind === 'email' ? 'email_exists' : 'phone_exists' }, id);
    const session = toSession(data.session);
    return session ? { status: 'signed_in', session } : { status: 'verify_otp', to: id };
  }

  async signIn(id: AuthIdentifier, password: string): Promise<AuthSession> {
    const { data, error } = await this.sb.auth.signInWithPassword({ ...target(id), password } as Parameters<typeof this.sb.auth.signInWithPassword>[0]);
    const username = usernameFromEmail(id.value);
    if (error?.code === 'user_banned' && username) {
      // A suspended customer: the server explains, but only to someone with the right password.
      const r = await this.access<{ blocked: unknown }>({ action: 'blocked', username, password }).catch(() => null);
      const info = parseBlocked(r?.blocked);
      if (info) throw this.blockedError(info);
    }
    if (error) throw mapError(error, id);
    return toSession(data.session)!;
  }

  async signInMobile(mobile: string, password: string): Promise<AuthSession> {
    const r = await this.access<{ access_token?: string; refresh_token?: string; blocked?: unknown }>({ action: 'login', mobile, password });
    const info = parseBlocked(r.blocked);
    if (info) throw this.blockedError(info);
    const { data, error } = await this.sb.auth.setSession({ access_token: r.access_token ?? '', refresh_token: r.refresh_token ?? '' });
    if (error || !data.session) throw mapError(error);
    return toSession(data.session)!;
  }

  private blockedError(info: BlockedInfo): AuthError {
    return new AuthError(info.status === 'suspended' ? 'Your account is suspended.' : 'Your account is closed.', 'account_blocked', info);
  }

  /** The customer-access function (before sign-in). Its messages are written for users. */
  private async access<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.functions.invoke<T>('customer-access', { body });
    if (!error) return data as T;
    if (error instanceof FunctionsHttpError) {
      const e = ((await error.context.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null)?.error;
      if (e?.code === 'invalid_credentials') throw new AuthError(e.message!, 'invalid_credentials');
      if (e?.code === 'rate_limited') throw new AuthError(e.message!, 'rate_limited');
    }
    throw mapError(null);
  }

  async sendOtp(id: AuthIdentifier, purpose: OtpPurpose): Promise<void> {
    const { error } =
      purpose === 'signup'
        ? id.kind === 'email'
          ? await this.sb.auth.resend({ type: 'signup', email: id.value, options: { emailRedirectTo: environment.oauthRedirect } })
          : await this.sb.auth.resend({ type: 'sms', phone: id.value })
        : await this.sb.auth.signInWithOtp({ ...target(id), options: { shouldCreateUser: false } } as Parameters<typeof this.sb.auth.signInWithOtp>[0]);
    if (error) throw mapError(error, id);
  }

  async verifyOtp(id: AuthIdentifier, code: string, purpose: OtpPurpose): Promise<AuthSession> {
    const { data, error } =
      id.kind === 'email'
        ? await this.sb.auth.verifyOtp({ email: id.value, token: code, type: purpose === 'signup' ? 'signup' : 'email' })
        : await this.sb.auth.verifyOtp({ phone: id.value, token: code, type: 'sms' });
    if (error) throw mapError(error, id);
    const s = toSession(data.session);
    if (!s) throw new AuthError('That code is wrong or has expired. Check it, or send a new code.', 'invalid_otp');
    return s;
  }

  private caps: Promise<AuthCapabilities> | null = null;

  capabilities(): Promise<AuthCapabilities> {
    this.caps ??= fetch(`${environment.supabaseUrl}/auth/v1/settings`, { headers: { apikey: environment.supabaseAnonKey } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { external?: { phone?: boolean }; mailer_autoconfirm?: boolean }) => ({ phone: j.external?.phone !== false, emailNeedsCode: j.mailer_autoconfirm !== true }))
      .catch(() => {
        this.caps = null; // offline: ask again next time
        return { phone: true, emailNeedsCode: true };
      });
    return this.caps;
  }

  async logEvent(e: AuthEvent): Promise<void> {
    try {
      await this.sb.rpc('log_auth_event', { p_event: e.event, p_channel: e.channel, p_identifier: e.identifier, p_detail: e.detail ?? null });
    } catch {
      /* tracking must never block signing in */
    }
  }

  async signInWithGoogleIdToken(idToken: string, nonce: string): Promise<AuthSession> {
    const { data, error } = await this.sb.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce });
    if (error) throw mapError(error);
    return toSession(data.session)!;
  }

  async handleAuthRedirect(url: string): Promise<AuthSession | null> {
    const q = new URL(url.replace('app.nexora.android://', 'https://app.invalid/')).searchParams;
    if (q.get('error_description')) throw new AuthError(q.get('error_description')!, 'unknown');
    const code = q.get('code');
    if (!code) return null;
    // PKCE: works when the link is opened on the same phone that requested it.
    const { data, error } = await this.sb.auth.exchangeCodeForSession(code);
    if (error) throw mapError(error);
    return toSession(data.session);
  }

  async sendPasswordReset(email: string): Promise<void> {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: `${environment.oauthRedirect}?type=recovery` });
    if (error) throw mapError(error);
  }

  async updatePassword(newPassword: string): Promise<void> {
    const { error } = await this.sb.auth.updateUser({ password: newPassword, data: { must_change_password: false } });
    if (error) throw mapError(error);
  }

  async signOut(): Promise<void> {
    await this.sb.auth.signOut();
  }

  async loadProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await this.sb.from('profiles').select(PROFILE_COLS).eq('id', userId).maybeSingle();
    if (error) throw mapError(error);
    return data as Profile | null;
  }

  async updateProfile(userId: string, patch: Partial<Pick<Profile, 'full_name' | 'avatar_path'>>): Promise<Profile> {
    const { data, error } = await this.sb.from('profiles').update(patch).eq('id', userId).select(PROFILE_COLS).single();
    if (error) throw mapError(error);
    return data as Profile;
  }
}
