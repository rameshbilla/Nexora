import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { AbstractControl, ValidationErrors } from '@angular/forms';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { AuthChannel, normalizeEmail, normalizePhone } from '../../core/auth/identifier';
import { LogoComponent } from '../../shared/ui/logo.component';
import { errorText, matches, strongPassword } from '../../shared/validators/validators';

@Component({
  selector: 'nx-sign-up',
  imports: [IonContent, IonIcon, ReactiveFormsModule, RouterLink, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <main class="auth">
        <nx-logo [size]="32" />
        <div>
            <h1 class="nx-title">Create your account</h1>
            <p class="nx-muted">Messages, money, bills and reminders in one place.</p>
          </div>
          @if (error()) {
            <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
          }
          <form class="nx-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <div class="nx-field">
              <label for="su-name">Full name</label>
              <input id="su-name" formControlName="fullName" autocomplete="name" />
              @if (err('fullName', 'Full name'); as e) { <span class="err">{{ e }}</span> }
            </div>
            <div class="nx-segment" role="tablist" aria-label="Sign up with">
              <button type="button" role="tab" [class.active]="channel() === 'email'" [attr.aria-selected]="channel() === 'email'" (click)="setChannel('email')"><ion-icon name="mail-outline"></ion-icon> Email</button>
              <button type="button" role="tab" [class.active]="channel() === 'phone'" [attr.aria-selected]="channel() === 'phone'" (click)="setChannel('phone')"><ion-icon name="phone-portrait-outline"></ion-icon> Mobile number</button>
            </div>
            @if (channel() === 'phone' && auth.phoneEnabled() === false) {
              <div class="nx-banner info" role="status"><ion-icon name="information-circle-outline"></ion-icon><span>Mobile number sign-in is not switched on yet. Please use your email for now.</span></div>
            }
            @if (channel() === 'email') {
              <div class="nx-field">
                <label for="su-email">Email</label>
                <input id="su-email" type="email" formControlName="email" autocomplete="email" inputmode="email" />
                @if (err('email', 'Email'); as e) { <span class="err">{{ e }}</span> }
              </div>
            } @else {
              <div class="nx-field">
                <label for="su-phone">Mobile number</label>
                <div class="cc"><span>+91</span><input id="su-phone" type="tel" formControlName="phone" autocomplete="tel-national" inputmode="tel" placeholder="98765 43210" /></div>
                @if (err('phone', 'Mobile number'); as e) { <span class="err">{{ e }}</span> }
              </div>
            }
            <div class="nx-field">
              <label for="su-password">Password</label>
              <div class="pw">
                <input id="su-password" [type]="showPw() ? 'text' : 'password'" formControlName="password" autocomplete="new-password" />
                <button type="button" class="nx-icon-btn" (click)="showPw.set(!showPw())" [attr.aria-label]="showPw() ? 'Hide password' : 'Show password'">
                  <ion-icon [name]="showPw() ? 'eye-off-outline' : 'eye-outline'"></ion-icon>
                </button>
              </div>
              @if (err('password', 'Password'); as e) { <span class="err">{{ e }}</span> }
            </div>
            <div class="nx-field">
              <label for="su-confirm">Confirm password</label>
              <div class="pw">
                <input id="su-confirm" [type]="showConfirm() ? 'text' : 'password'" formControlName="confirm" autocomplete="new-password" />
                <button type="button" class="nx-icon-btn" (click)="showConfirm.set(!showConfirm())" [attr.aria-label]="showConfirm() ? 'Hide password' : 'Show password'">
                  <ion-icon [name]="showConfirm() ? 'eye-off-outline' : 'eye-outline'"></ion-icon>
                </button>
              </div>
              @if (err('confirm', 'Confirmation'); as e) { <span class="err">{{ e }}</span> }
            </div>
            <p class="fine">We'll send a one-time code {{ channel() === 'phone' ? 'by SMS' : 'to your email' }} to verify it's you. Then you'll review our Terms, Privacy Policy and AI processing choices.</p>
            <button class="nx-btn" type="submit" [disabled]="busy() || phoneOff()">{{ busy() ? 'Creating account…' : 'Create Account' }}</button>
          </form>
          <p class="switch">Already have an account? <a routerLink="/auth/sign-in">Sign In</a></p>
      </main>
    </ion-content>
  `,
  styles: `
    .auth { max-width: 420px; margin: 0 auto; padding: calc(32px + env(safe-area-inset-top, 0px)) 20px 32px; display: flex; flex-direction: column; gap: 20px; }
    .auth p { margin: 4px 0 0; }
    .fine { font-size: 12.5px; color: var(--nx-muted); }
    .pw { position: relative; }
    .pw input { padding-right: 48px; }
    .pw .nx-icon-btn { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); }
    .switch { text-align: center; color: var(--nx-muted); }
    .switch a { color: var(--nx-primary); font-weight: 600; text-decoration: none; }
    .nx-segment button { display: inline-flex; gap: 6px; align-items: center; justify-content: center; }
    .cc { display: flex; align-items: stretch; gap: 8px; }
    .cc span { display: grid; place-items: center; padding: 0 12px; border-radius: 12px; background: var(--nx-surface-2); color: var(--nx-ink); font-weight: 600; }
    .cc input { flex: 1; min-width: 0; }
  `,
})
export class SignUpPage implements OnInit {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly busy = signal(false);

  ngOnInit(): void {
    void this.auth.loadCapabilities();
  }

  readonly error = signal<string | null>(null);
  readonly channel = signal<Exclude<AuthChannel, 'username'>>('email');
  /** Mobile chosen but SMS codes are switched off on the server. */
  readonly phoneOff = computed(() => this.channel() === 'phone' && this.auth.phoneEnabled() === false);
  readonly showPw = signal(false);
  readonly showConfirm = signal(false);

  readonly form = inject(NonNullableFormBuilder).group({
    fullName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(80)]],
    email: ['', [Validators.required, Validators.email]],
    phone: [{ value: '', disabled: true }, [Validators.required, mobile]],
    password: ['', [Validators.required, strongPassword]],
    confirm: ['', [Validators.required, matches('password')]],
  });

  err(name: keyof typeof this.form.controls, label: string) {
    const c = this.form.controls[name];
    if (c.touched && c.hasError('mobile')) return 'Enter a valid 10-digit mobile number.';
    return errorText(c, label);
  }

  /** Only the chosen field is validated and sent. */
  setChannel(ch: Exclude<AuthChannel, 'username'>): void {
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

  async submit(): Promise<void> {
    this.form.controls.confirm.updateValueAndValidity();
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { fullName, email, phone, password } = this.form.getRawValue();
      const id = this.channel() === 'email' ? { kind: 'email' as const, value: normalizeEmail(email)! } : { kind: 'phone' as const, value: normalizePhone(phone)! };
      const res = await this.auth.signUp(fullName, id, password);
      await this.router.navigateByUrl(res.status === 'verify_otp' ? '/auth/verify' : '/onboarding/consent', { replaceUrl: res.status !== 'verify_otp' });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not create the account.');
    } finally {
      this.busy.set(false);
    }
  }
}

/** A valid mobile number (Indian numbers may be typed without +91). */
function mobile(c: AbstractControl): ValidationErrors | null {
  return !c.value || normalizePhone(String(c.value)) ? null : { mobile: true };
}
