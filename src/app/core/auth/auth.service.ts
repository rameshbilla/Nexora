import { computed, inject, Injectable, NgZone, signal } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { isNative } from '../native/platform';
import { Profile } from '../../shared/models/domain';
import { LocalDbService } from '../db/local-db.service';
import { CardVaultService } from '../security/card-vault.service';
import { BankDetailsService } from '../security/bank-details.service';
import { PasswordVaultService } from '../security/password-vault.service';
import { SecureStore } from '../native/secure-storage';
import { PushRegistrationService } from '../notifications/push-registration.service';

const VAULT_OWNER_KEY = 'vault.owner';
import { AppLockService } from '../security/app-lock.service';
import { accountBlocked$, BlockedInfo } from './account-blocked';
import { AuthBackend, AuthError, AuthEvent, AuthSession, OtpPurpose, SignUpResult } from './auth-backend';
import { AuthIdentifier, usernameFromEmail } from './identifier';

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
  private readonly bankDetails = inject(BankDetailsService);
  private readonly push = inject(PushRegistrationService);

  private readonly _session = signal<AuthSession | null>(null);
  private readonly _status = signal<AuthStatus>('unknown');
  private readonly _profile = signal<Profile | null>(null);
  private ready: Promise<void> | null = null;

  readonly session = this._session.asReadonly();
  readonly status = this._status.asReadonly();
  readonly profile = this._profile.asReadonly();
  readonly userId = computed(() => this._session()?.userId ?? null);
  readonly superAdmin = computed(() => this._session()?.superAdmin === true);
  /** The super admin created or reset this account: a new password must be chosen first. */
  readonly mustChangePassword = computed(() => this._session()?.mustChangePassword === true);
  /** Username of accounts the super admin created, else null. */
  readonly username = computed(() => usernameFromEmail(this._session()?.email));
  readonly firstName = computed(() => (this._profile()?.full_name ?? '').split(' ')[0] || 'there');

  /** Set when this account was suspended or closed; read by /auth/suspended. */
  readonly blocked = signal<BlockedInfo | null>(null);

  constructor() {
    accountBlocked$.subscribe((info) => this.zone.run(() => void this.onBlocked(info)));
  }

  /** The server refused a request because the owner suspended this account: sign out and say why. */
  private async onBlocked(info: BlockedInfo): Promise<void> {
    if (this.blocked() || this._status() !== 'signed_in') return;
    this.blocked.set(info);
    await this.signOut({ keepVaults: true }).catch(() => this.apply(null));
    await this.router.navigateByUrl('/auth/suspended', { replaceUrl: true });
  }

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
    } else if (url.startsWith('app.nexora.android://activate')) {
      // An invitation or password link: the code travels after '#', so it is never sent to a server.
      const code = url.split('#')[1] ?? '';
      await this.router.navigateByUrl(this.status() === 'signed_in' ? '/portal/join' : '/auth/activate', { state: { code } });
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
        await this.bankDetails.wipe();
      }
      if (owner !== userId) await SecureStore.set({ key: VAULT_OWNER_KEY, value: userId });
    } catch {
      /* storage unavailable: leave the vaults as they are */
    }
  }

  /** The email / mobile number waiting for a one-time code (read by the code screen). */
  readonly pendingOtp = signal<{ id: AuthIdentifier; purpose: OtpPurpose; sentAt: number } | null>(null);

  /** Mobile sign-up switched on in the server; null until known. */
  readonly phoneEnabled = signal<boolean | null>(null);

  async loadCapabilities(): Promise<void> {
    const c = await this.backend.capabilities();
    this.phoneEnabled.set(c.phone);
  }

  private log(e: AuthEvent): void {
    void this.backend.logEvent(e);
  }

  private failed(event: AuthEvent['event'], id: AuthIdentifier, err: unknown): never {
    this.log({ event, channel: id.kind, identifier: id.value, detail: err instanceof AuthError ? err.code : 'unknown' });
    throw err;
  }

  async signIn(id: AuthIdentifier, password: string): Promise<void> {
    this.blocked.set(null);
    let s: AuthSession;
    try {
      s = await this.backend.signIn(id, password);
    } catch (e) {
      this.failed('sign_in_failed', id, e);
    }
    await this.apply(s);
    this.log({ event: 'signed_in', channel: id.kind, identifier: id.value, detail: 'password' });
  }

  /** Customers may use the mobile number their owner registered instead of the username. */
  async signInMobile(mobile: string, password: string): Promise<void> {
    this.blocked.set(null);
    let s: AuthSession;
    try {
      s = await this.backend.signInMobile(mobile, password);
    } catch (e) {
      this.failed('sign_in_failed', { kind: 'phone', value: mobile }, e);
    }
    await this.apply(s);
    this.log({ event: 'signed_in', channel: 'phone', identifier: mobile, detail: 'password' });
  }

  /** Creates the account and sends a code to the email / mobile number (see pendingOtp). */
  async signUp(fullName: string, id: AuthIdentifier, password: string): Promise<SignUpResult> {
    let res: SignUpResult;
    try {
      res = await this.backend.signUp(fullName.trim(), id, password);
    } catch (e) {
      this.failed('sign_in_failed', id, e);
    }
    this.log({ event: 'signup_started', channel: id.kind, identifier: id.value });
    if (res.status === 'signed_in') {
      await this.apply(res.session);
    } else {
      this.pendingOtp.set({ id, purpose: 'signup', sentAt: Date.now() });
      this.log({ event: 'otp_sent', channel: id.kind, identifier: id.value, detail: 'signup' });
    }
    return res;
  }

  /** Sends a sign-in code (purpose `login`) or re-sends the pending one. */
  async sendOtp(id: AuthIdentifier, purpose: OtpPurpose): Promise<void> {
    const resend = this.pendingOtp()?.id.value === id.value;
    try {
      await this.backend.sendOtp(id, purpose);
    } catch (e) {
      this.failed('otp_failed', id, e);
    }
    this.pendingOtp.set({ id, purpose, sentAt: Date.now() });
    this.log({ event: resend ? 'otp_resent' : 'otp_sent', channel: id.kind, identifier: id.value, detail: purpose });
  }

  async verifyOtp(code: string): Promise<void> {
    const p = this.pendingOtp();
    if (!p) throw new AuthError('Start again: enter your email or mobile number.', 'unknown');
    let s: AuthSession;
    try {
      s = await this.backend.verifyOtp(p.id, code, p.purpose);
    } catch (e) {
      this.failed('otp_failed', p.id, e);
    }
    await this.apply(s);
    this.pendingOtp.set(null);
    this.log({ event: 'otp_verified', channel: p.id.kind, identifier: p.id.value, detail: p.purpose });
    if (p.purpose === 'login') this.log({ event: 'signed_in', channel: p.id.kind, identifier: p.id.value, detail: 'otp' });
  }

  sendPasswordReset(email: string): Promise<void> {
    return this.backend.sendPasswordReset(email.trim().toLowerCase());
  }

  updatePassword(newPassword: string): Promise<void> {
    return this.backend.updatePassword(newPassword);
  }

  /**
   * Changes the password of the signed-in account after checking the current one, and clears
   * the "must change password" flag. The new session comes back through onChange.
   */
  async changePassword(current: string, next: string): Promise<void> {
    const s = this._session();
    if (!s) throw new AuthError('Sign in again to change your password.', 'unknown');
    const id: AuthIdentifier = s.email ? { kind: 'email', value: s.email } : { kind: 'phone', value: s.phone };
    try {
      await this.backend.signIn(id, current);
    } catch (e) {
      if (e instanceof AuthError && e.code === 'invalid_credentials') throw new AuthError('Your current password is not correct.', 'invalid_credentials');
      throw e;
    }
    await this.backend.updatePassword(next);
    const fresh = await this.backend.currentSession();
    await this.apply(fresh ? { ...fresh, mustChangePassword: false } : fresh);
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
    const s = this._session();
    // Recorded while still signed in, so the event is tied to the account.
    if (s) await this.backend.logEvent({ event: 'signed_out', channel: s.phone && !s.email ? 'phone' : 'email', identifier: s.email || s.phone || null });
    // While still signed in: this phone stops getting this account's push notifications.
    await this.push.unregister().catch(() => undefined);
    await this.backend.signOut();
    await this.lock.reset();
    await this.local.wipe();
    if (!opts.keepVaults) {
      await this.vault.wipe().catch(() => undefined);
      await this.passwords.wipe().catch(() => undefined);
      await this.bankDetails.wipe().catch(() => undefined);
      await SecureStore.remove({ key: VAULT_OWNER_KEY }).catch(() => undefined);
    }
    await this.apply(null);
    await this.router.navigateByUrl('/welcome', { replaceUrl: true });
  }
}
