import { computed, inject, Injectable, NgZone, signal } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { isNative } from '../native/platform';
import { Profile } from '../../shared/models/domain';
import { LocalDbService } from '../db/local-db.service';
import { CardVaultService } from '../security/card-vault.service';
import { PasswordVaultService } from '../security/password-vault.service';
import { AppLockService } from '../security/app-lock.service';
import { AuthBackend, AuthSession, SignUpResult } from './auth-backend';

export type AuthStatus = 'unknown' | 'signed_out' | 'signed_in';

/** App-wide authentication state, exposed as signals. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly backend = inject(AuthBackend);
  private readonly local = inject(LocalDbService);
  private readonly router = inject(Router);
  private readonly lock = inject(AppLockService);
  private readonly zone = inject(NgZone);
  private readonly vault = inject(CardVaultService);
  private readonly passwords = inject(PasswordVaultService);

  private readonly _session = signal<AuthSession | null>(null);
  private readonly _status = signal<AuthStatus>('unknown');
  private readonly _profile = signal<Profile | null>(null);
  private ready: Promise<void> | null = null;

  readonly session = this._session.asReadonly();
  readonly status = this._status.asReadonly();
  readonly profile = this._profile.asReadonly();
  readonly userId = computed(() => this._session()?.userId ?? null);
  readonly firstName = computed(() => (this._profile()?.full_name ?? '').split(' ')[0] || 'there');

  /** Resolves once the stored session has been read. Guards await this. */
  init(): Promise<void> {
    this.ready ??= (async () => {
      const s = await this.backend.currentSession().catch(() => null);
      await this.apply(s);
      this.backend.onChange((next) => void this.apply(next));
      if (isNative()) {
        await App.addListener('appUrlOpen', ({ url }) => this.zone.run(() => void this.handleDeepLink(url)));
      }
    })();
    return this.ready;
  }

  /**
   * Links that open the app: the email-confirmation link (app.nexora.android://auth/callback?code=…)
   * signs the user in; the mailbox OAuth return (…://settings/accounts) opens My Accounts.
   */
  private async handleDeepLink(url: string): Promise<void> {
    if (url.startsWith('app.nexora.android://auth')) {
      try {
        const s = await this.backend.handleAuthRedirect(url);
        if (s) {
          await this.apply(s);
          await this.router.navigateByUrl('/tabs/home', { replaceUrl: true });
        }
      } catch {
        await this.router.navigateByUrl('/auth/sign-in', { replaceUrl: true });
      }
    } else if (url.startsWith('app.nexora.android://settings/accounts')) {
      await this.router.navigateByUrl('/settings/accounts');
    }
  }

  private async apply(s: AuthSession | null) {
    this._session.set(s);
    this._status.set(s ? 'signed_in' : 'signed_out');
    if (s) {
      try {
        this._profile.set(await this.backend.loadProfile(s.userId));
      } catch {
        this._profile.set(null);
      }
    } else {
      this._profile.set(null);
    }
  }

  async signIn(email: string, password: string): Promise<void> {
    await this.apply(await this.backend.signIn(email.trim().toLowerCase(), password));
  }

  async signUp(fullName: string, email: string, password: string): Promise<SignUpResult> {
    const res = await this.backend.signUp(fullName.trim(), email.trim().toLowerCase(), password);
    if (res.status === 'signed_in') await this.apply(res.session);
    return res;
  }

  sendPasswordReset(email: string): Promise<void> {
    return this.backend.sendPasswordReset(email.trim().toLowerCase());
  }

  updatePassword(newPassword: string): Promise<void> {
    return this.backend.updatePassword(newPassword);
  }

  async updateProfile(patch: Partial<Pick<Profile, 'full_name' | 'avatar_path'>>): Promise<void> {
    const id = this.userId();
    if (!id) return;
    this._profile.set(await this.backend.updateProfile(id, patch));
  }

  /** Signs out and wipes every local copy of the user's data. */
  async signOut(): Promise<void> {
    await this.backend.signOut();
    await this.lock.reset();
    await this.local.wipe();
    // Card numbers, CVVs and PINs live only on this phone: remove them with the account.
    await this.vault.wipe().catch(() => undefined);
    await this.passwords.wipe().catch(() => undefined);
    await this.apply(null);
    await this.router.navigateByUrl('/welcome', { replaceUrl: true });
  }
}
