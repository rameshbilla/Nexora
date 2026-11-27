import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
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
        @if (confirmSent()) {
          <div class="nx-card done">
            <ion-icon name="mail-unread-outline" aria-hidden="true"></ion-icon>
            <h1 class="nx-title">Check your email</h1>
            <p class="nx-muted">We sent a confirmation link to <b>{{ form.controls.email.value }}</b>. Open it on this phone to finish creating your account.</p>
            <a class="nx-btn" routerLink="/auth/sign-in">Back to Sign In</a>
          </div>
        } @else {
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
            <div class="nx-field">
              <label for="su-email">Email</label>
              <input id="su-email" type="email" formControlName="email" autocomplete="email" inputmode="email" />
              @if (err('email', 'Email'); as e) { <span class="err">{{ e }}</span> }
            </div>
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
            <p class="fine">You'll review our Terms, Privacy Policy and AI processing choices on the next screen.</p>
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Creating account…' : 'Create Account' }}</button>
          </form>
          <p class="switch">Already have an account? <a routerLink="/auth/sign-in">Sign In</a></p>
        }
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
    .done { display: flex; flex-direction: column; gap: 12px; text-align: center; align-items: center; }
    .done ion-icon { font-size: 48px; color: var(--nx-primary); }
  `,
})
export class SignUpPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly confirmSent = signal(false);
  readonly showPw = signal(false);
  readonly showConfirm = signal(false);

  readonly form = inject(NonNullableFormBuilder).group({
    fullName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(80)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, strongPassword]],
    confirm: ['', [Validators.required, matches('password')]],
  });

  err(name: keyof typeof this.form.controls, label: string) {
    return errorText(this.form.controls[name], label);
  }

  async submit(): Promise<void> {
    this.form.controls.confirm.updateValueAndValidity();
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { fullName, email, password } = this.form.getRawValue();
      const res = await this.auth.signUp(fullName, email, password);
      if (res.status === 'confirm_email') this.confirmSent.set(true);
      else await this.router.navigateByUrl('/onboarding/consent', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not create the account.');
    } finally {
      this.busy.set(false);
    }
  }
}
