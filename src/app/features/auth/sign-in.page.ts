import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { AuthChannel, AuthIdentifier, normalizeEmail, normalizePhone } from '../../core/auth/identifier';
import { environment } from '../../../environments/environment';
import { LogoComponent } from '../../shared/ui/logo.component';
import { errorText } from '../../shared/validators/validators';

@Component({
  selector: 'nx-sign-in',
  imports: [IonContent, IonIcon, ReactiveFormsModule, RouterLink, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <main class="auth">
        <nx-logo [size]="32" />
        <div>
          <h1 class="nx-title">Welcome back</h1>
          <p class="nx-muted">Sign in to see your money, bills and reminders.</p>
        </div>

        @if (!prod) {
          <div class="nx-banner info"><ion-icon name="flask-outline"></ion-icon><span>Development mode: any email or mobile number and an 8+ character password (or any 6-digit code) signs in with sample data.</span></div>
        }
        @if (error()) {
          <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
        }

        <form class="nx-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="nx-segment" role="tablist" aria-label="Sign in with">
            <button type="button" role="tab" [class.active]="channel() === 'email'" [attr.aria-selected]="channel() === 'email'" (click)="setChannel('email')"><ion-icon name="mail-outline"></ion-icon> Email</button>
            <button type="button" role="tab" [class.active]="channel() === 'phone'" [attr.aria-selected]="channel() === 'phone'" (click)="setChannel('phone')"><ion-icon name="phone-portrait-outline"></ion-icon> Mobile number</button>
          </div>
          @if (channel() === 'phone' && auth.phoneEnabled() === false) {
            <div class="nx-banner info" role="status"><ion-icon name="information-circle-outline"></ion-icon><span>Mobile number sign-in is not switched on yet. Please use your email for now.</span></div>
          }
          @if (channel() === 'email') {
            <div class="nx-field">
              <label for="si-email">Email</label>
              <input id="si-email" type="email" formControlName="email" autocomplete="email" inputmode="email" />
              @if (err('email', 'Email'); as e) { <span class="err">{{ e }}</span> }
            </div>
          } @else {
            <div class="nx-field">
              <label for="si-phone">Mobile number</label>
              <div class="cc"><span>+91</span><input id="si-phone" type="tel" formControlName="phone" autocomplete="tel-national" inputmode="tel" placeholder="98765 43210" /></div>
              @if (err('phone', 'Mobile number'); as e) { <span class="err">{{ e }}</span> }
            </div>
          }
          <div class="nx-field">
            <label for="si-password">Password</label>
            <div class="pw">
              <input id="si-password" [type]="show() ? 'text' : 'password'" formControlName="password" autocomplete="current-password" />
              <button type="button" class="nx-icon-btn" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide password' : 'Show password'">
                <ion-icon [name]="show() ? 'eye-off-outline' : 'eye-outline'"></ion-icon>
              </button>
            </div>
            @if (err('password', 'Password'); as e) { <span class="err">{{ e }}</span> }
          </div>
          @if (channel() === 'email') { <a class="forgot" routerLink="/auth/forgot">Forgot password?</a> }
          <button class="nx-btn" type="submit" [disabled]="busy() || phoneOff()">{{ busy() ? 'Signing in…' : 'Sign In' }}</button>
          <button class="nx-btn ghost" type="button" (click)="sendCode()" [disabled]="busy() || phoneOff()">
            <ion-icon name="key-outline"></ion-icon> {{ channel() === 'phone' ? 'Get a code by SMS instead' : 'Get a code by email instead' }}
          </button>
        </form>

        <p class="switch">New to Nexora? <a routerLink="/auth/sign-up">Create an account</a></p>
        <p class="switch admin"><a routerLink="/admin/login">Admin login</a></p>
      </main>
    </ion-content>
  `,
  styles: `
    .auth { max-width: 420px; margin: 0 auto; padding: calc(32px + env(safe-area-inset-top, 0px)) 20px 32px; display: flex; flex-direction: column; gap: 20px; }
    .auth p { margin: 4px 0 0; }
    .admin { text-align: center; font-size: 12.5px; opacity: .8; }
    .pw { position: relative; }
    .pw input { padding-right: 48px; }
    .pw .nx-icon-btn { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); }
    .nx-segment button, .nx-btn.ghost { display: inline-flex; gap: 6px; align-items: center; justify-content: center; }
    .cc { display: flex; align-items: stretch; gap: 8px; }
    .cc span { display: grid; place-items: center; padding: 0 12px; border-radius: 12px; background: var(--nx-surface-2); color: var(--nx-ink); font-weight: 600; }
    .cc input { flex: 1; min-width: 0; }
    .forgot { align-self: flex-end; color: var(--nx-primary); font-size: 13px; font-weight: 600; text-decoration: none; margin-top: -6px; }
    .switch { text-align: center; color: var(--nx-muted); }
    .switch a { color: var(--nx-primary); font-weight: 600; text-decoration: none; }
  `,
})
export class SignInPage implements OnInit {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly prod = environment.production;
  readonly busy = signal(false);

  ngOnInit(): void {
    void this.auth.loadCapabilities();
  }

  readonly error = signal<string | null>(null);
  readonly show = signal(false);
  readonly channel = signal<AuthChannel>('email');
  /** Mobile chosen but SMS codes are switched off on the server. */
  readonly phoneOff = computed(() => this.channel() === 'phone' && this.auth.phoneEnabled() === false);

  readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    phone: [{ value: '', disabled: true }, [Validators.required]],
    password: ['', [Validators.required]],
  });

  err(name: 'email' | 'phone' | 'password', label: string) {
    return errorText(this.form.controls[name], label);
  }

  setChannel(ch: AuthChannel): void {
    this.channel.set(ch);
    this.error.set(null);
    const { email, phone } = this.form.controls;
    if (ch === 'email') {
      email.enable();
      phone.disable();
    } else {
      phone.enable();
      email.disable();
    }
  }

  /** The email / mobile number typed, or null (with the field marked) when it is not valid. */
  private identifier(): AuthIdentifier | null {
    const { email, phone } = this.form.getRawValue();
    const id: AuthIdentifier | null =
      this.channel() === 'email'
        ? (v => (v ? { kind: 'email', value: v } : null))(normalizeEmail(email))
        : (v => (v ? { kind: 'phone', value: v } : null))(normalizePhone(phone));
    if (!id) {
      const c = this.channel() === 'email' ? this.form.controls.email : this.form.controls.phone;
      c.markAsTouched();
      this.error.set(this.channel() === 'email' ? 'Enter a valid email address.' : 'Enter a valid 10-digit mobile number.');
    }
    return id;
  }

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    const id = this.identifier();
    if (!id || this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.signIn(id, this.form.getRawValue().password);
      await this.router.navigateByUrl('/tabs/home', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      this.busy.set(false);
    }
  }

  /** Password-free sign-in: a one-time code to the email / mobile number of an existing account. */
  async sendCode(): Promise<void> {
    const id = this.identifier();
    if (!id || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.sendOtp(id, 'login');
      await this.router.navigateByUrl('/auth/verify');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not send a code.');
    } finally {
      this.busy.set(false);
    }
  }
}
