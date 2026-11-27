/**
 * DEVELOPMENT-ONLY auth backend. Any well-formed email and an 8+ character password
 * signs in as the synthetic user. Provided only when environment.useMockData is true.
 */
import { Injectable } from '@angular/core';
import { Profile } from '../../shared/models/domain';
import { DEV_PROFILE, DEV_USER_ID } from '../data/dev/dev-seed';
import { SecureStore } from '../native/secure-storage';
import { AuthBackend, AuthError, AuthSession, SignUpResult } from './auth-backend';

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

  private async start(email: string): Promise<AuthSession> {
    const s: AuthSession = { userId: DEV_USER_ID, email, emailConfirmed: true };
    await SecureStore.set({ key: KEY, value: JSON.stringify(s) });
    this.profile = { ...this.profile, email };
    this.emit(s);
    return s;
  }

  async signUp(fullName: string, email: string, password: string): Promise<SignUpResult> {
    if (password.length < 8) throw new AuthError('Choose a stronger password: at least 8 characters with letters and numbers.', 'weak_password');
    this.profile = { ...this.profile, full_name: fullName };
    return { status: 'signed_in', session: await this.start(email) };
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    await new Promise((r) => setTimeout(r, 400));
    if (password.length < 8) throw new AuthError('Email or password is incorrect.', 'invalid_credentials');
    return this.start(email);
  }

  async signInWithGoogleIdToken(): Promise<AuthSession> {
    return this.start(DEV_PROFILE.email);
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
