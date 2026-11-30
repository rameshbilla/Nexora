import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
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
          <div class="nx-banner info"><ion-icon name="flask-outline"></ion-icon><span>Development mode: any email and an 8+ character password signs in with sample data.</span></div>
        }
        @if (error()) {
          <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
        }

        <form class="nx-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="nx-field">
            <label for="si-email">Email</label>
            <input id="si-email" type="email" formControlName="email" autocomplete="email" inputmode="email" />
            @if (err('email', 'Email'); as e) { <span class="err">{{ e }}</span> }
          </div>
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
          <a class="forgot" routerLink="/auth/forgot">Forgot password?</a>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Signing in…' : 'Sign In' }}</button>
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
    .forgot { align-self: flex-end; color: var(--nx-primary); font-size: 13px; font-weight: 600; text-decoration: none; margin-top: -6px; }
    .switch { text-align: center; color: var(--nx-muted); }
    .switch a { color: var(--nx-primary); font-weight: 600; text-decoration: none; }
  `,
})
export class SignInPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly prod = environment.production;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly show = signal(false);

  readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  err(name: 'email' | 'password', label: string) {
    return errorText(this.form.controls[name], label);
  }

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { email, password } = this.form.getRawValue();
      await this.auth.signIn(email, password);
      await this.router.navigateByUrl('/tabs/home', { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      this.busy.set(false);
    }
  }
}
