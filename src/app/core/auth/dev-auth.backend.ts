/**
 * DEVELOPMENT-ONLY auth backend. Any well-formed email or mobile number and an 8+ character
 * password signs in as the synthetic user; any 6-digit code passes OTP checks. Provided only
 * when environment.useMockData is true.
 */
import { Injectable } from '@angular/core';
import { Profile } from '../../shared/models/domain';
import { DEV_PROFILE, DEV_USER_ID } from '../data/dev/dev-seed';
import { SecureStore } from '../native/secure-storage';
import { AuthBackend, AuthCapabilities, AuthError, AuthEvent, AuthSession, SignUpResult } from './auth-backend';
import { AuthIdentifier, cleanOtp } from './identifier';

const KEY = 'dev.session';

@Injectable()
export class DevAuthBackend extends AuthBackend {
  private listeners = new Set<(s: AuthSession | null) => void>();
  private profile: Profile = { ...DEV_PROFILE };

  private emit(s: AuthSession | null) {
    this.listeners.forEach((cb) => cb(s));
  }

  async currentSession(): Promise<AuthSession | null> {
    const raw = (await SecureStore.get({ key: KEY })).value;
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  }

  onChange(cb: (s: AuthSession | null) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private async start(id: AuthIdentifier): Promise<AuthSession> {
    const email = id.kind === 'email' ? id.value : '';
    const phone = id.kind === 'phone' ? id.value : '';
    const s: AuthSession = { userId: DEV_USER_ID, email, phone, emailConfirmed: true };
    await SecureStore.set({ key: KEY, value: JSON.stringify(s) });
    this.profile = { ...this.profile, email, phone: phone || null };
    this.emit(s);
    return s;
  }

  async signUp(fullName: string, id: AuthIdentifier, password: string): Promise<SignUpResult> {
    if (password.length < 8) throw new AuthError('Choose a stronger password: at least 8 characters with letters and numbers.', 'weak_password');
    this.profile = { ...this.profile, full_name: fullName };
    return { status: 'verify_otp', to: id };
  }

  async signIn(id: AuthIdentifier, password: string): Promise<AuthSession> {
    await new Promise((r) => setTimeout(r, 400));
    if (password.length < 8) throw new AuthError('Email or password is incorrect.', 'invalid_credentials');
    return this.start(id);
  }

  async sendOtp(): Promise<void> {
    await new Promise((r) => setTimeout(r, 300));
  }

  async verifyOtp(id: AuthIdentifier, code: string): Promise<AuthSession> {
    await new Promise((r) => setTimeout(r, 300));
    if (cleanOtp(code)?.length !== 6) throw new AuthError('That code is wrong or has expired. Check it, or send a new code.', 'invalid_otp');
    return this.start(id);
  }

  async capabilities(): Promise<AuthCapabilities> {
    return { phone: true, emailNeedsCode: true };
  }

  async logEvent(_e: AuthEvent): Promise<void> {
    /* nothing to record in development */
  }

  async signInWithGoogleIdToken(): Promise<AuthSession> {
    return this.start({ kind: 'email', value: DEV_PROFILE.email });
  }

  async handleAuthRedirect(): Promise<AuthSession | null> {
    return null;
  }

  async sendPasswordReset(): Promise<void> {
    await new Promise((r) => setTimeout(r, 400));
  }

  async updatePassword(): Promise<void> {
    await new Promise((r) => setTimeout(r, 300));
  }

  async signOut(): Promise<void> {
    await SecureStore.remove({ key: KEY });
    this.emit(null);
  }

  async loadProfile(): Promise<Profile | null> {
    return this.profile;
  }

  async updateProfile(_userId: string, patch: Partial<Pick<Profile, 'full_name' | 'avatar_path'>>): Promise<Profile> {
    this.profile = { ...this.profile, ...patch };
    return this.profile;
  }
}
