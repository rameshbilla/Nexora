import { ChangeDetectionStrategy, Component, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { ProfilePhotoService } from '../profile/profile-photo.service';
import { AppLockService } from '../../core/security/app-lock.service';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { LogoComponent } from '../../shared/ui/logo.component';

/** Fingerprint login screen: shown at app start and after 2 minutes in the background. */
@Component({
  selector: 'nx-lock',
  imports: [IonContent, IonIcon, LogoComponent, AvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <main class="lock">
        <nx-logo [size]="30" />
        <div class="who">
          <nx-avatar [name]="auth.profile()?.full_name ?? ''" [size]="72" [src]="photo.url()" />
          <h1 class="nx-title">Welcome back{{ auth.firstName() !== 'there' ? ', ' + auth.firstName() : '' }}</h1>
          <p class="nx-muted">{{ auth.session()?.email || auth.session()?.phone }}</p>
        </div>
        <button class="finger" type="button" (click)="unlock()" [disabled]="busy()" aria-label="Sign in with fingerprint">
          <ion-icon name="finger-print"></ion-icon>
        </button>
        <p class="hint">Touch the sensor or tap the fingerprint to sign in</p>
        @if (error()) {
          <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
        }
        <button class="nx-btn ghost" type="button" (click)="usePassword()">Use password instead</button>
      </main>
    </ion-content>
  `,
  styles: `
    .lock { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: calc(32px + env(safe-area-inset-top, 0px)) 24px 32px; text-align: center; max-width: 380px; margin: 0 auto; }
    .who { display: flex; flex-direction: column; align-items: center; gap: 8px; margin: 24px 0 12px; }
    .who p { margin: 0; }
    .finger { width: 96px; height: 96px; border-radius: 50%; border: 0; display: grid; place-items: center; background: var(--nx-hero-gradient); color: #fff; font-size: 52px; box-shadow: var(--nx-shadow-hero); cursor: pointer; }
    .finger:disabled { opacity: .7; }
    .hint { margin: 0; font-size: 13px; color: var(--nx-muted); }
  `,
})
export class LockPage implements OnInit {
  readonly auth = inject(AuthService);
  readonly photo = inject(ProfilePhotoService);
  private readonly lock = inject(AppLockService);
  private readonly router = inject(Router);
  readonly next = input<string>('/tabs/home');
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);

  ngOnInit(): void {
    void this.unlock();
  }

  async unlock(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const ok = await this.lock.unlock().catch(() => false);
      if (ok) await this.router.navigateByUrl(this.next() || '/tabs/home', { replaceUrl: true });
      else this.error.set('Not recognised. Try again, or use your password.');
    } finally {
      this.busy.set(false);
    }
  }

  /** Falls back to email + password: signs out of this device and opens the sign-in screen. */
  async usePassword(): Promise<void> {
    // Same person signing back in: keep the passwords and cards saved on this phone.
    await this.auth.signOut({ keepVaults: true });
    await this.router.navigateByUrl('/auth/sign-in', { replaceUrl: true });
  }
}
