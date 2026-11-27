import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { environment } from '../../../environments/environment';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { AccountService } from './account.service';

const CONFIRM_WORD = 'DELETE';

/** In-app account deletion (Google Play requirement). A web form exists at environment.deleteAccountUrl. */
@Component({
  selector: 'nx-delete-account',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Delete account" fallback="/settings/privacy" />
      <main class="nx-page">
        <div class="nx-banner err"><ion-icon name="warning-outline"></ion-icon><span>This can't be undone.</span></div>
        <section class="nx-card">
          <p>Deleting your account will:</p>
          <ul>
            <li>Disconnect every email account and revoke Nexora's access</li>
            <li>Delete all transactions, bills, policies, loans, reminders and messages</li>
            <li>Delete every document you uploaded</li>
            <li>Remove your login</li>
          </ul>
          <p class="nx-muted small">Records of the consents you gave are kept in pseudonymous form where the law requires it. Export your data first if you want a copy.</p>
        </section>
        <div class="nx-field">
          <label for="del-confirm">Type {{ word }} to confirm</label>
          <input id="del-confirm" autocomplete="off" [value]="typed()" (input)="typed.set($any($event.target).value)" />
        </div>
        <button class="nx-btn danger" type="button" [disabled]="typed() !== word || busy()" (click)="remove()">{{ busy() ? 'Deleting…' : 'Permanently delete my account' }}</button>
        <p class="nx-muted small">You can also request deletion on the web: {{ webUrl }}</p>
      </main>
    </ion-content>
  `,
  styles: `
    ul { margin: 8px 0 12px; padding-left: 18px; font-size: 14px; line-height: 1.6; }
    p { margin: 0; font-size: 14px; }
    .small { font-size: 12px; }
  `,
})
export class DeleteAccountPage {
  private readonly svc = inject(AccountService);
  private readonly toast = inject(ToastService);
  readonly word = CONFIRM_WORD;
  readonly webUrl = environment.deleteAccountUrl;
  readonly typed = signal('');
  readonly busy = signal(false);

  async remove(): Promise<void> {
    if (this.typed() !== CONFIRM_WORD) return;
    this.busy.set(true);
    try {
      await this.svc.deleteAccount(CONFIRM_WORD);
    } catch (e) {
      await this.toast.error(e, 'Could not delete the account. Please try again or contact support.');
      this.busy.set(false);
    }
  }
}
