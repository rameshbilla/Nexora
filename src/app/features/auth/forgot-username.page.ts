import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { normalizePhone, normalizeUsername } from '../../core/auth/identifier';
import { DataGateway } from '../../core/data/data-gateway';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

/**
 * Forgot password. A customer's request goes to their owner, who sends a reset link; any other
 * username account's request goes to the super admin. The answer never says which one it was.
 */
@Component({
  selector: 'nx-forgot-username',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header title="Forgot password" fallback="/auth/sign-in" />
      <main class="nx-page wrap">
        @if (sent()) {
          <div class="nx-banner ok" role="status">
            <ion-icon name="checkmark-circle"></ion-icon>
            <span>{{ sent() }}</span>
          </div>
          <p class="nx-muted">If they send you a code, tap &ldquo;I have a code&rdquo; and choose a new password. If they give you a password, sign in with it and then choose your own.</p>
          <a class="nx-btn" routerLink="/auth/activate">I have a code</a>
          <a class="nx-btn outline" routerLink="/auth/sign-in">Back to Sign In</a>
        } @else {
          <p class="nx-muted">Your owner, lender or admin gets your request and helps you set a new password.</p>
          @if (error()) {
            <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
          }
          <form class="nx-form" (submit)="$event.preventDefault(); submit()" novalidate>
            <div class="nx-field">
              <label for="fu-username">Mobile number or username</label>
              <input id="fu-username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="30" [value]="username()" (input)="username.set($any($event.target).value)" />
            </div>
            <div class="nx-field">
              <label for="fu-message">Message (optional)</label>
              <textarea id="fu-message" rows="4" maxlength="300" placeholder="e.g. Please reset my password, I forgot it." [value]="message()" (input)="message.set($any($event.target).value)"></textarea>
              <span class="hint">{{ message().length }}/300</span>
            </div>
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Send request' }}</button>
          </form>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { display: flex; flex-direction: column; gap: 16px; }
    .wrap p { margin: 0; }
    textarea { resize: vertical; }
    .hint { font-size: 12px; color: var(--nx-muted); align-self: flex-end; }
  `,
})
export class ForgotUsernamePage {
  private readonly api = inject(DataGateway);
  readonly username = signal('');
  readonly message = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** The confirmation shown once the request is sent. */
  readonly sent = signal<string | null>(null);

  async submit(): Promise<void> {
    if (this.busy()) return;
    const identifier = normalizePhone(this.username()) ?? normalizeUsername(this.username());
    if (!identifier) return this.error.set('Enter your mobile number or username.');
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.invoke('customer-access', { action: 'forgot', identifier, message: this.message().trim() });
      this.sent.set('If that account exists, your request was sent.');
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not send the request. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
