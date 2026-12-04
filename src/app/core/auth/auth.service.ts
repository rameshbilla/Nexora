import { computed, inject, Injectable, NgZone, signal } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { isNative } from '../native/platform';
import { Profile } from '../../shared/models/domain';
import { LocalDbService } from '../db/local-db.service';
import { CardVaultService } from '../security/card-vault.service';
import { PasswordVaultService } from '../security/password-vault.service';
import { SecureStore } from '../native/secure-storage';

const VAULT_OWNER_KEY = 'vault.owner';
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
    if (s) await this.claimVaults(s.userId);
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

  /** Passwords and cards saved on this phone belong to one account: another account never sees them. */
  private async claimVaults(userId: string): Promise<void> {
    try {
      const owner = (await SecureStore.get({ key: VAULT_OWNER_KEY })).value;
      if (owner && owner !== userId) {
        await this.vault.wipe();
        await this.passwords.wipe();
      }
      if (owner !== userId) await SecureStore.set({ key: VAULT_OWNER_KEY, value: userId });
    } catch {
      /* storage unavailable: leave the vaults as they are */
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

  /**
   * Signs out and wipes every local copy of the user's data. Saved passwords and card
   * details exist only on this phone, so they are kept when `keepVaults` is set (the lock
   * screen's "use your password" fallback: the same person signs straight back in). They are
   * still removed if a different account signs in next (see claimVaults).
   */
  async signOut(opts: { keepVaults?: boolean } = {}): Promise<void> {
    await this.backend.signOut();
    await this.lock.reset();
    await this.local.wipe();
    if (!opts.keepVaults) {
      await this.vault.wipe().catch(() => undefined);
      await this.passwords.wipe().catch(() => undefined);
      await SecureStore.remove({ key: VAULT_OWNER_KEY }).catch(() => undefined);
    }
    await this.apply(null);
    await this.router.navigateByUrl('/welcome', { replaceUrl: true });
  }
}
