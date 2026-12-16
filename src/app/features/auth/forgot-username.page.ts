import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { normalizeUsername } from '../../core/auth/identifier';
import { DataGateway } from '../../core/data/data-gateway';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

/**
 * Forgot password, for accounts that sign in with a username (made by the super admin): sends
 * the username and a short message to the admin, who resets the password from the notification.
 */
@Component({
  selector: 'nx-forgot-username',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Forgot password" fallback="/auth/sign-in" />
      <main class="nx-page wrap">
        @if (sent()) {
          <div class="nx-banner ok" role="status">
            <ion-icon name="checkmark-circle"></ion-icon>
            <span>{{ sent() }}</span>
          </div>
          <p class="nx-muted">When the admin resets it, sign in with the password they give you. You will then choose your own new password.</p>
          <a class="nx-btn" routerLink="/auth/sign-in">Back to Sign In</a>
        } @else {
          <p class="nx-muted">Send a request to your admin. They will reset your password and tell you the new one.</p>
          @if (error()) {
            <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
          }
          <form class="nx-form" (submit)="$event.preventDefault(); submit()" novalidate>
            <div class="nx-field">
              <label for="fu-username">Username</label>
              <input id="fu-username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="30" [value]="username()" (input)="username.set($any($event.target).value)" />
            </div>
            <div class="nx-field">
              <label for="fu-message">Message to the admin (optional)</label>
              <textarea id="fu-message" rows="4" maxlength="300" placeholder="e.g. Please reset my password, I forgot it." [value]="message()" (input)="message.set($any($event.target).value)"></textarea>
              <span class="hint">{{ message().length }}/300</span>
            </div>
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Send to admin' }}</button>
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
    const username = normalizeUsername(this.username());
    if (!username) return this.error.set('Enter your username.');
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await this.api.invoke<{ message: string }>('password-help', { username, message: this.message().trim() });
      this.sent.set(r.message);
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not send the request. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
