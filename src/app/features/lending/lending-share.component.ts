import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { isShareCancel, shareText } from '../../core/native/file-export';
import { isNative } from '../../core/native/platform';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { interestRequestText } from '../../shared/domain/lending-share';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { phoneDigits } from '../rentals/rental-labels';
import { LendingItem } from './lending.service';

/** Asks a borrower for the pending interest on WhatsApp. The message can be changed before it is sent. */
@Component({
  selector: 'nx-lending-share',
  imports: [IonIcon, FinSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nx-fin-sheet title="Send interest details" (closed)="closed.emit()">
      <div class="nx-field"><label for="ls-text">Message (you can change it)</label><textarea id="ls-text" rows="13" [value]="text()" (input)="text.set($any($event.target).value)"></textarea></div>
      <p class="hint">{{ mobile() ? 'Opens the WhatsApp chat with ' + mobile() + '.' : 'No mobile number is saved for this person, so choose the chat in WhatsApp. You can add the number with Edit.' }} You press send there.</p>
      <a class="nx-btn" [href]="link()" [attr.target]="native ? null : '_blank'" rel="noopener" (click)="opened()"><ion-icon name="logo-whatsapp"></ion-icon> Open WhatsApp</a>
      <button class="nx-btn outline" type="button" (click)="other()"><ion-icon name="share-social-outline"></ion-icon> Send another way</button>
    </nx-fin-sheet>
  `,
  styles: `
    textarea { width: 100%; resize: vertical; font: 400 13.5px/1.5 var(--nx-font-body); }
    .hint { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    a.nx-btn { text-decoration: none; }
  `,
})
export class LendingShareComponent {
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  /** Loans to one person. */
  readonly items = input.required<readonly LendingItem[]>();
  readonly closed = output<void>();

  readonly native = isNative();
  readonly text = linkedSignal(() => interestRequestText(this.items(), todayIso(), this.auth.profile()?.full_name ?? ''));
  readonly mobile = computed(() => this.items().find((i) => i.rec.mobile)?.rec.mobile ?? '');
  /**
   * On the phone the message goes straight to the WhatsApp app. In a browser only the chat is
   * opened and the message is copied, so the amounts are never part of a web address.
   */
  readonly link = computed(() => {
    const phone = phoneDigits(this.mobile());
    if (!this.native) return phone ? `https://wa.me/${phone}` : 'https://web.whatsapp.com/';
    return `whatsapp://send?${phone ? `phone=${phone}&` : ''}text=${encodeURIComponent(this.text())}`;
  });

  opened(): void {
    if (this.native) {
      // The app goes to the background when WhatsApp opens; still visible means it is not installed.
      setTimeout(() => {
        if (document.visibilityState === 'visible') void this.toast.show('WhatsApp did not open. Use "Send another way".');
      }, 2500);
      return;
    }
    navigator.clipboard.writeText(this.text()).then(
      () => this.toast.show('Message copied. Paste it in the chat.', 'success'),
      () => this.toast.show('Copy the message above and paste it in the chat.'),
    );
  }

  async other(): Promise<void> {
    try {
      if ((await shareText('Interest details', this.text())) === 'copied') await this.toast.show('Message copied', 'success');
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not share the message.');
    }
  }
}
