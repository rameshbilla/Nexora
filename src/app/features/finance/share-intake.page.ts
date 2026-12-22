import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FinanceService } from './finance.service';
import { firstUrlIn, isOtpText, sourceForUrl } from '../../shared/domain/smart-links';

/**
 * "Share to Nexora" and paste flow. The user chooses to share a bank SMS from their
 * messaging app; Nexora parses it on the device with rules (no AI, no SMS permission).
 */
@Component({
  selector: 'nx-share-intake',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Add from message" fallback="/tabs/messages" />
      <main class="nx-page">
        <p class="nx-muted">Paste a bank SMS or email alert, or share one to Nexora from your messages app. It's read on your phone; nothing is sent to AI.</p>
        <div class="nx-field">
          <label for="share-text">Message text</label>
          <textarea id="share-text" rows="5" [value]="text()" (input)="text.set($any($event.target).value)" placeholder="Rs.1,850.00 debited from A/c XX4521 on 22-04-25 to BSES Rajdhani. UPI Ref 412345678901"></textarea>
        </div>

        @if (text().trim().length > 10) {
          @if (parsed(); as p) {
            <section class="nx-card found">
              <h2><ion-icon name="checkmark-circle"></ion-icon> Transaction found</h2>
              <dl class="nx-kv">
                <dt>Type</dt><dd [class]="p.direction === 'credit' ? 'nx-in' : 'nx-out'">{{ p.direction === 'credit' ? 'Money in' : 'Money out' }}</dd>
                <dt>Amount</dt><dd>{{ p.amount | inr }}</dd>
                <dt>Account</dt><dd>{{ p.accountLastFour ? '••' + p.accountLastFour : 'Not found' }}</dd>
                <dt>Date</dt><dd>{{ p.txnDate ? (p.txnDate | shortDate) : 'Today' }}</dd>
                <dt>To / from</dt><dd>{{ p.counterparty ?? '—' }}</dd>
                <dt>Reference</dt><dd>{{ p.reference ?? '—' }}</dd>
              </dl>
              @if (p.confidence < 0.85) { <p class="nx-muted small">Some details are missing, so this will go to Review for you to check.</p> }
              <button class="nx-btn" type="button" (click)="save()" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Add transaction' }}</button>
            </section>
          } @else if (balance(); as b) {
            <section class="nx-card found">
              <h2><ion-icon name="checkmark-circle"></ion-icon> Account balance found</h2>
              <dl class="nx-kv">
                <dt>Balance</dt><dd><b>{{ b.balance | inr }}</b></dd>
                <dt>Account</dt><dd>{{ b.account ? b.account.bank_name + ' ••' + b.account.last4 : (b.accountLast4 ? '••' + b.accountLast4 + ' (not added yet)' : 'Not found') }}</dd>
              </dl>
              @if (b.account) {
                <p class="nx-muted small">This becomes the latest bank-reported balance of this account on Home and in Banks &amp; accounts.</p>
                <button class="nx-btn" type="button" (click)="saveBalance()" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Update balance' }}</button>
              } @else {
                <p class="nx-muted small">Add this account first (bank name and last 4 digits), then share the message again.</p>
                <a class="nx-btn outline" routerLink="/finance/accounts">Add account</a>
              }
            </section>
          } @else {
            <div class="nx-banner warn"><ion-icon name="help-circle-outline"></ion-icon><span>This doesn't look like a bank transaction or balance message. OTP messages are never saved as transactions.</span></div>
          }

          @if (!isOtp()) {
            <section class="nx-card keep">
              <h2><ion-icon name="bookmarks-outline"></ion-icon> Or keep it in Smart Links</h2>
              <p class="nx-muted small">Save this as an important message to find and open later.</p>
              <div class="btns">
                <button class="nx-btn sm outline" type="button" (click)="keep('sms')">As SMS</button>
                <button class="nx-btn sm outline" type="button" (click)="keep('whatsapp')">As WhatsApp</button>
                @if (urlInText(); as u) { <button class="nx-btn sm outline" type="button" (click)="keepUrl(u)">Save the link</button> }
              </div>
            </section>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    textarea { resize: vertical; min-height: 110px; }
    .found { display: flex; flex-direction: column; gap: 12px; }
    .found h2 { font-family: var(--nx-font-display); font-size: 16px; margin: 0; display: flex; gap: 6px; align-items: center; }
    .found h2 ion-icon { color: var(--nx-success); }
    .small { font-size: 12.5px; margin: 0; }
    .keep { display: flex; flex-direction: column; gap: 8px; }
    .keep h2 { font-family: var(--nx-font-display); font-size: 15px; margin: 0; display: flex; gap: 6px; align-items: center; }
    .keep h2 ion-icon { color: var(--nx-primary); }
    .btns { display: flex; gap: 8px; flex-wrap: wrap; }
  `,
})
export class ShareIntakePage implements OnInit {
  private readonly svc = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly text = signal((inject(Router).getCurrentNavigation()?.extras.state?.['text'] as string | undefined) ?? '');
  readonly busy = signal(false);
  readonly parsed = computed(() => {
    const p = this.svc.parseShared(this.text());
    return p ? { ...p, accountLastFour: p.accountLast4 } : null;
  });

  readonly isOtp = computed(() => isOtpText(this.text()));
  readonly urlInText = computed(() => firstUrlIn(this.text()));
  private readonly router = inject(Router);

  /** Opens the Smart Links form with this text (the user still reviews and saves it). */
  keep(source: 'sms' | 'whatsapp'): void {
    void this.router.navigate(['/links/new'], { queryParams: { source }, state: { text: this.text() } });
  }

  keepUrl(url: string): void {
    void this.router.navigate(['/links/new'], { queryParams: { source: sourceForUrl(url) }, state: { url } });
  }

  readonly balance = computed(() => (this.parsed() ? null : this.svc.parseSharedBalance(this.text())));

  async saveBalance(): Promise<void> {
    const b = this.balance();
    if (!b?.account) return;
    this.busy.set(true);
    try {
      await this.svc.saveSharedBalance(this.text());
      await this.toast.show(`${b.account.bank_name} balance updated`, 'success');
      await this.nav.navigateRoot('/tabs/home');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  ngOnInit(): void {
    void this.svc.load();
  }

  async save(): Promise<void> {
    const p = this.svc.parseShared(this.text());
    if (!p) return;
    this.busy.set(true);
    try {
      const t = await this.svc.saveParsed(p, { source: 'shared', messageId: null, text: this.text() });
      await this.toast.show(t.status === 'confirmed' ? 'Transaction added' : 'Added to Review', 'success');
      await this.nav.navigateRoot('/tabs/finance');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
