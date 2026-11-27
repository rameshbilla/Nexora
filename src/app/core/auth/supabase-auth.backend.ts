import { inject, Injectable } from '@angular/core';
import { AuthError as SbAuthError, Session } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';
import { Profile } from '../../shared/models/domain';
import { SUPABASE } from '../supabase/supabase.client';
import { AuthBackend, AuthError, AuthSession, SignUpResult } from './auth-backend';

function toSession(s: Session | null): AuthSession | null {
  if (!s?.user) return null;
  return { userId: s.user.id, email: s.user.email ?? '', emailConfirmed: !!s.user.email_confirmed_at };
}

function mapError(err: SbAuthError | null | unknown): AuthError {
  const e = err as SbAuthError | null;
  const code = e?.code ?? '';
  if (code === 'invalid_credentials') return new AuthError('Email or password is incorrect.', 'invalid_credentials');
  if (code === 'email_not_confirmed') return new AuthError('Please confirm your email first. Check your inbox for the link.', 'email_not_confirmed');
  if (code === 'weak_password') return new AuthError('Choose a stronger password: at least 8 characters with letters and numbers.', 'weak_password');
  if (code === 'user_already_exists' || code === 'email_exists') return new AuthError('An account with this email already exists. Sign in instead.', 'email_taken');
  if (code === 'over_request_rate_limit' || e?.status === 429) return new AuthError('Too many attempts. Wait a minute and try again.', 'rate_limited');
  if (typeof navigator !== 'undefined' && !navigator.onLine) return new AuthError('You are offline. Connect to the internet and try again.', 'network');
  return new AuthError('Something went wrong. Please try again.', 'unknown');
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

  async signUp(fullName: string, email: string, password: string): Promise<SignUpResult> {
    const { data, error } = await this.sb.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName }, emailRedirectTo: environment.oauthRedirect },
    });
    if (error) throw mapError(error);
    const session = toSession(data.session);
    return session ? { status: 'signed_in', session } : { status: 'confirm_email' };
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw mapError(error);
    return toSession(data.session)!;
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
    const { error } = await this.sb.auth.updateUser({ password: newPassword });
    if (error) throw mapError(error);
  }

  async signOut(): Promise<void> {
    await this.sb.auth.signOut();
  }

  async loadProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await this.sb.from('profiles').select('id, full_name, email, avatar_path, plan, locale, timezone').eq('id', userId).maybeSingle();
    if (error) throw mapError(error);
    return data as Profile | null;
  }

  async updateProfile(userId: string, patch: Partial<Pick<Profile, 'full_name' | 'avatar_path'>>): Promise<Profile> {
    const { data, error } = await this.sb.from('profiles').update(patch).eq('id', userId).select('id, full_name, email, avatar_path, plan, locale, timezone').single();
    if (error) throw mapError(error);
    return data as Profile;
  }
}
