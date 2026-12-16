import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AppConfigService } from '../../core/config/app-config.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

const FAQ = [
  { q: 'Why doesn’t Nexora read my SMS automatically?', a: 'Google Play only allows a small set of approved apps to read SMS. Until Nexora is approved, share a bank SMS to Nexora from your messages app, or paste it on the Messages screen.' },
  { q: 'Is my bank password or UPI PIN stored?', a: 'Never. Nexora does not ask for banking passwords, PINs, CVVs or full card numbers, and cannot make payments.' },
  { q: 'Why is a bill not marked as paid?', a: 'Nexora only marks a bill paid when a payment clearly matches it, or when you confirm it. Open the bill and tap the matching transaction, or record the payment.' },
  { q: 'What does the AI see?', a: 'Only the short text needed for one task, with card numbers, account numbers, OTPs, phone numbers and email addresses removed first. You can turn AI off in Privacy & Security.' },
  { q: 'How is my balance calculated?', a: 'From the opening balance you entered for each account plus confirmed credits and debits. It is an estimate until bank alerts cover every transaction.' },
];

@Component({
  selector: 'nx-help',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Help & Support" fallback="/tabs/profile" />
      <main class="nx-page">
        @for (f of faq; track f.q) {
          <details class="nx-card"><summary>{{ f.q }}</summary><p>{{ f.a }}</p></details>
        }
        <a class="nx-card contact req" routerLink="/settings/chat">
          <ion-icon name="chatbubbles-outline"></ion-icon>
          <span><b>Chat with admin</b><span class="nx-muted">Send a message and get a reply in the app</span></span>
          <ion-icon class="chev" name="chevron-forward"></ion-icon>
        </a>
        <a class="nx-card contact req" routerLink="/settings/support">
          <ion-icon name="chatbubble-ellipses-outline"></ion-icon>
          <span><b>Contact support</b><span class="nx-muted">Send a request and follow our replies</span></span>
          <ion-icon class="chev" name="chevron-forward"></ion-icon>
        </a>
        <section class="nx-card contact">
          <ion-icon name="mail-outline"></ion-icon>
          <span><b>Email us</b><span class="nx-muted">{{ email() }}</span></span>
          <button class="nx-btn sm" type="button" (click)="copy()">Copy</button>
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    summary { font-weight: 600; cursor: pointer; font-size: 14.5px; }
    details p { margin: 10px 0 0; color: var(--nx-muted); font-size: 13.5px; line-height: 1.5; }
    .contact { display: flex; gap: 12px; align-items: center; }
    .contact ion-icon { font-size: 24px; color: var(--nx-primary); }
    .req { text-decoration: none; color: inherit; }
    .contact .chev { font-size: 18px; color: var(--nx-muted); }
    .contact > span { flex: 1; display: flex; flex-direction: column; font-size: 14px; }
  `,
})
export class HelpPage {
  private readonly toast = inject(ToastService);
  readonly faq = FAQ;
  /** Set by admins in the Admin Console; falls back to the built-in address. */
  readonly email = inject(AppConfigService).supportEmail;

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.email());
      await this.toast.show('Email address copied', 'success');
    } catch {
      await this.toast.show(this.email(), 'info');
    }
  }
}
