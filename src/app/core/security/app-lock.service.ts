import { inject, Injectable, NgZone, signal } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Biometric, BiometricAvailability } from '../native/biometric';
import { isNative } from '../native/platform';
import { SecureStore } from '../native/secure-storage';
import { SettingsService } from '../settings/settings.service';

/** Lock again after this long in the background. */
export const LOCK_AFTER_MS = 2 * 60 * 1000;
const ENABLED_KEY = 'lock.biometric';

/**
 * Fingerprint / face login.
 *
 * The Supabase session stays in the Android Keystore; when fingerprint login is on, the app
 * opens on the fingerprint screen at every cold start and after 2 minutes in the background.
 * The choice is stored per device (a new phone asks again). Signing out turns it off.
 */
@Injectable({ providedIn: 'root' })
export class AppLockService {
  private readonly settings = inject(SettingsService);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);
  private readonly _locked = signal(false);
  private readonly _enabled = signal(false);
  private initP: Promise<void> | null = null;
  private listening = false;
  private backgroundedAt: number | null = null;

  readonly locked = this._locked.asReadonly();
  readonly enabled = this._enabled.asReadonly();

  /** Reads the device setting once per app launch. A cold start begins locked. */
  init(): Promise<void> {
    this.initP ??= (async () => {
      const on = (await SecureStore.get({ key: ENABLED_KEY }).catch(() => ({ value: null }))).value === '1';
      this._enabled.set(on);
      this._locked.set(on && isNative());
      await this.listen();
    })();
    return this.initP;
  }

  private async listen(): Promise<void> {
    if (!isNative() || this.listening) return;
    this.listening = true;
    await App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        this.backgroundedAt = Date.now();
        return;
      }
      if (this._enabled() && this.backgroundedAt && Date.now() - this.backgroundedAt > LOCK_AFTER_MS) {
        this._locked.set(true);
        const next = this.router.url.startsWith('/lock') ? '/tabs/home' : this.router.url;
        this.zone.run(() => void this.router.navigate(['/lock'], { queryParams: { next }, replaceUrl: true }));
      }
      this.backgroundedAt = null;
    });
  }

  isAvailable(): Promise<BiometricAvailability> {
    return Biometric.isAvailable();
  }

  /** Asks for a fingerprint first, so it is never turned on without a working sensor. */
  async enable(): Promise<boolean> {
    const avail = await this.isAvailable();
    if (!avail.available) return false;
    const res = await Biometric.authenticate({ title: 'Turn on fingerprint login', subtitle: 'Confirm it is you', allowDeviceCredential: true });
    if (!res.success) return false;
    await SecureStore.set({ key: ENABLED_KEY, value: '1' });
    this._enabled.set(true);
    await this.settings.update({ biometric_required: true }).catch(() => undefined);
    return true;
  }

  async disable(): Promise<void> {
    await SecureStore.remove({ key: ENABLED_KEY });
    this._enabled.set(false);
    this._locked.set(false);
    await this.settings.update({ biometric_required: false }).catch(() => undefined);
  }

  async unlock(): Promise<boolean> {
    const res = await Biometric.authenticate({ title: 'Sign in to Nexora', subtitle: 'Use your fingerprint or screen lock', allowDeviceCredential: true });
    if (res.success) {
      this._locked.set(false);
      this.backgroundedAt = null;
    }
    return res.success;
  }

  /** Called on sign-out: the next person to sign in chooses again. */
  async reset(): Promise<void> {
    await SecureStore.remove({ key: ENABLED_KEY }).catch(() => undefined);
    this._enabled.set(false);
    this._locked.set(false);
  }
}
