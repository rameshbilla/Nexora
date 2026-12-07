import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { cleanOtp, displayIdentifier } from '../../core/auth/identifier';
import { environment } from '../../../environments/environment';
import { LogoComponent } from '../../shared/ui/logo.component';

/** Wait this long before a new code can be requested. */
const RESEND_AFTER_S = 30;

/** Enter the one-time code sent to an email address or mobile number (sign-up or sign-in). */
@Component({
  selector: 'nx-verify-otp',
  imports: [IonContent, IonIcon, RouterLink, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <main class="auth">
        <nx-logo [size]="32" />
        @if (pending(); as p) {
          <div>
            <h1 class="nx-title">Enter the code</h1>
            <p class="nx-muted">
              We sent a one-time code {{ p.id.kind === 'phone' ? 'by SMS' : 'by email' }} to <b>{{ shown() }}</b>.
              {{ p.purpose === 'signup' ? 'Enter it to verify your account.' : 'Enter it to sign in.' }}
            </p>
          </div>
          @if (!prod) {
            <div class="nx-banner info"><ion-icon name="flask-outline"></ion-icon><span>Development mode: any 6-digit code works.</span></div>
          }
          @if (error()) {
            <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
          }
          <form class="nx-form" (submit)="$event.preventDefault(); verify()" novalidate>
            <div class="nx-field">
              <label for="otp-code">One-time code (all digits from the {{ p.id.kind === 'phone' ? 'SMS' : 'email' }})</label>
              <input id="otp-code" class="code" [value]="code()" (input)="onInput($any($event.target).value)" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="Code" autofocus />
            </div>
            <button class="nx-btn" type="submit" [disabled]="busy() || !valid()">{{ busy() ? 'Verifying…' : 'Verify' }}</button>
          </form>
          <p class="switch">
            @if (wait() > 0) {
              Didn't get it? Send again in {{ wait() }}s
            } @else {
              Didn't get it? <button type="button" class="link" (click)="resend()" [disabled]="busy()">Send a new code</button>
            }
          </p>
          <p class="switch"><a [routerLink]="p.purpose === 'signup' ? '/auth/sign-up' : '/auth/sign-in'">Use a different {{ p.id.kind === 'phone' ? 'number' : 'email' }}</a></p>
        } @else {
          <div class="nx-card">
            <p>Nothing is waiting for a code. Start again from sign in.</p>
            <a class="nx-btn" routerLink="/auth/sign-in">Sign In</a>
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .auth { max-width: 420px; margin: 0 auto; padding: calc(32px + env(safe-area-inset-top, 0px)) 20px 32px; display: flex; flex-direction: column; gap: 20px; }
    .auth p { margin: 4px 0 0; }
    .code { font-size: 24px; letter-spacing: 8px; text-align: center; font-variant-numeric: tabular-nums; }
    .switch { text-align: center; color: var(--nx-muted); }
    .switch a, .link { color: var(--nx-primary); font-weight: 600; text-decoration: none; background: none; border: 0; padding: 0; font: inherit; font-weight: 600; cursor: pointer; }
  `,
})
export class VerifyOtpPage implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly prod = environment.production;
  readonly pending = this.auth.pendingOtp;
  readonly shown = computed(() => {
    const p = this.pending();
    return p ? displayIdentifier(p.id) : '';
  });
  readonly code = signal('');
  readonly valid = computed(() => cleanOtp(this.code()) !== null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  private readonly now = signal(Date.now());
  readonly wait = computed(() => Math.max(0, RESEND_AFTER_S - Math.floor((this.now() - (this.pending()?.sentAt ?? 0)) / 1000)));
  private timer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    this.timer = setInterval(() => this.now.set(Date.now()), 1000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  onInput(v: string): void {
    this.code.set(v.replace(/\D/g, '').slice(0, 10));
  }

  async verify(): Promise<void> {
    const code = cleanOtp(this.code());
    const p = this.pending();
    if (!code || !p || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.verifyOtp(code);
      await this.router.navigateByUrl(p.purpose === 'signup' ? '/onboarding/consent' : '/tabs/home', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not verify the code.');
      this.code.set('');
    } finally {
      this.busy.set(false);
    }
  }

  async resend(): Promise<void> {
    const p = this.pending();
    if (!p || this.busy() || this.wait() > 0) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.sendOtp(p.id, p.purpose);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not send a new code.');
    } finally {
      this.busy.set(false);
    }
  }
}
