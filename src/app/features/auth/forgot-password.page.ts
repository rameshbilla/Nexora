import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { errorText } from '../../shared/validators/validators';

@Component({
  selector: 'nx-forgot-password',
  imports: [IonContent, IonIcon, ReactiveFormsModule, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Reset password" fallback="/auth/sign-in" />
      <main class="nx-page">
        @if (sent()) {
          <div class="nx-banner ok" role="status">
            <ion-icon name="checkmark-circle"></ion-icon>
            <span>If an account exists for that email, a reset link is on its way. The link opens Nexora so you can choose a new password.</span>
          </div>
          <a class="nx-btn" routerLink="/auth/sign-in">Back to Sign In</a>
        } @else {
          <p class="nx-muted">Enter the email you signed up with. We'll send a link to reset your password.</p>
          @if (error()) {
            <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
          }
          <form class="nx-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <div class="nx-field">
              <label for="fp-email">Email</label>
              <input id="fp-email" type="email" formControlName="email" autocomplete="email" />
              @if (emailErr(); as e) { <span class="err">{{ e }}</span> }
            </div>
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Send reset link' }}</button>
          </form>
        }
      </main>
    </ion-content>
  `,
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);
  readonly busy = signal(false);
  readonly sent = signal(false);
  readonly error = signal<string | null>(null);
  readonly form = inject(NonNullableFormBuilder).group({ email: ['', [Validators.required, Validators.email]] });

  emailErr() {
    return errorText(this.form.controls.email, 'Email');
  }

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.sendPasswordReset(this.form.controls.email.value);
      this.sent.set(true);
    } catch (e) {
      // Rate limits and network problems are reported; unknown emails are not, to avoid account enumeration.
      this.error.set(e instanceof Error ? e.message : 'Could not send the link.');
    } finally {
      this.busy.set(false);
    }
  }
}
