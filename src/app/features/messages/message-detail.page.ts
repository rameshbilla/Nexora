import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { parseBankAlert } from '../../shared/domain/bank-alert-parser';
import { parseRupees } from '../../shared/domain/money';
import { nonTransactionReason } from '../../shared/domain/txn-filter';
import { MESSAGE_CATEGORIES, MESSAGE_CATEGORY_ORDER } from '../../shared/domain/catalog';
import { longDate } from '../../shared/domain/dates';
import { MessageCategorySlug } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { DataStore } from '../../core/state/data-store';
import { looksLikeCardDue } from '../../shared/domain/card-statement';
import { detectBank } from '../../shared/domain/txn-label';
import { CardBillsService } from '../bills/card-bills.service';
import { BillsService } from '../bills/bills.service';
import { CalendarService } from '../calendar/calendar.service';
import { FinanceService } from '../finance/finance.service';
import { MessagesService } from './messages.service';

@Component({
  selector: 'nx-message-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Message" fallback="/tabs/messages">
        @if (msg(); as m) {
          <button class="nx-icon-btn" type="button" (click)="archive()" aria-label="Archive"><ion-icon name="archive-outline"></ion-icon></button>
          <button class="nx-icon-btn" type="button" (click)="remove()" aria-label="Delete message"><ion-icon name="trash-outline"></ion-icon></button>
        }
      </nx-back-header>
      <main class="nx-page" (touchstart)="touchStart($event)" (touchend)="touchEnd($event)">
        @if (msg(); as m) {
          @if (siblings().length > 1) {
            <nav class="pager" aria-label="Next and previous messages">
              <button class="nx-icon-btn" type="button" (click)="go(-1)" [disabled]="!prevId()" aria-label="Previous message"><ion-icon name="chevron-back"></ion-icon></button>
              <span class="nx-muted">{{ svc.navLabel() ? svc.navLabel() + ' · ' : '' }}{{ position() + 1 }} of {{ siblings().length }} · swipe to move</span>
              <button class="nx-icon-btn" type="button" (click)="go(1)" [disabled]="!nextId()" aria-label="Next message"><ion-icon name="chevron-forward"></ion-icon></button>
            </nav>
          }
          <article class="nx-card msgcard" [class.in-left]="slide() === 'left'" [class.in-right]="slide() === 'right'">
            <div class="meta">
              <span class="nx-pill info">{{ channel(m.channel) }}</span>
              <span class="nx-muted">{{ when(m.received_at) }}</span>
            </div>
            <h2>{{ m.subject }}</h2>
            <p class="from">From <b>{{ m.sender }}</b></p>
            <p class="snippet">{{ m.snippet }}</p>
            <p class="note nx-muted">Nexora keeps only this short preview. Open your mail app to read the full message.</p>
          </article>

          @if (m.category !== 'otp') {
            @if (linkedTxn(); as t) {
              <section class="nx-card found">
                <h3><ion-icon name="checkmark-circle"></ion-icon> In Finance</h3>
                <p><span [class]="t.direction === 'credit' ? 'nx-in' : 'nx-out'" class="nx-amount">{{ t.direction === 'credit' ? '+' : '−' }}{{ t.amount | inr }}</span> · {{ finance.describe(t).label }}
                  @if (t.status === 'rejected') { <span class="nx-pill">not counted</span> } @else if (t.status === 'suggested') { <span class="nx-pill warn">to review</span> }</p>
                <a class="nx-btn sm outline" [routerLink]="['/finance/transactions', t.id]">Open transaction</a>
              </section>
            } @else if (parsed(); as p) {
              <section class="nx-card found">
                <h3><ion-icon name="sparkles"></ion-icon> Transaction found</h3>
                <p><span [class]="p.direction === 'credit' ? 'nx-in' : 'nx-out'" class="nx-amount">{{ p.direction === 'credit' ? '+' : '−' }}{{ p.amount | inr }}</span>
                  @if (p.counterparty) { · {{ p.counterparty }} }</p>
                <button class="nx-btn sm" type="button" [disabled]="saving()" (click)="saveTxn()">Add to transactions</button>
              </section>
            } @else {
              <section class="nx-card found">
                <h3><ion-icon name="information-circle-outline"></ion-icon> Not counted in Finance</h3>
                <p class="nx-muted small">{{ reason() ? 'Reason: ' + reason() + '.' : "No amount with debited / credited wording was found." }} If money actually moved, add it yourself:</p>
                <div class="manual">
                  <div class="nx-segment mini" role="radiogroup" aria-label="Direction">
                    <button type="button" role="radio" [attr.aria-checked]="dir() === 'debit'" [class.active]="dir() === 'debit'" (click)="dir.set('debit')">Money out</button>
                    <button type="button" role="radio" [attr.aria-checked]="dir() === 'credit'" [class.active]="dir() === 'credit'" (click)="dir.set('credit')">Money in</button>
                  </div>
                  <input class="amt" inputmode="decimal" [value]="amountText()" (input)="amountText.set($any($event.target).value)" placeholder="Amount (₹)" aria-label="Amount in rupees" />
                </div>
                <button class="nx-btn sm" type="button" [disabled]="saving() || !manualAmount()" (click)="saveManual()">Add to transactions anyway</button>
              </section>
            }
          }

          @if (trackedBill(); as v) {
            <section class="nx-card found">
              <h3><ion-icon name="card-outline"></ion-icon> Credit card bill tracked</h3>
              <p><b class="nx-amount">{{ v.bill.expected_amount | inr }}</b>@if (v.bill.min_due) { · min {{ v.bill.min_due | inr }} } · due {{ when(v.bill.due_date) }}</p>
              <p class="nx-muted small">{{ v.bill.provider }}. Shown on the card with reminders 3 days, 1 day and on the due date.</p>
              <a class="nx-btn sm outline" [routerLink]="['/finance/bills', v.bill.id]">Open bill</a>
            </section>
          } @else if (showCardForm()) {
            <section class="nx-card found">
              <h3><ion-icon name="card-outline"></ion-icon> Credit card bill</h3>
              <p class="nx-muted small">{{ statement() ? 'Nexora read these details from the message. Check them and add the bill to your card.' : 'This looks like a card payment reminder. Enter the amounts to track it on your card.' }}</p>
              @if (creditCards().length) {
                <div class="cb">
                  <label>Card
                    <select (change)="cbCard.set($any($event.target).value)">
                      @for (c of creditCards(); track c.id) { <option [value]="c.id" [selected]="c.id === cbCard()">{{ c.bank_name }} ••{{ c.last4 }}</option> }
                    </select></label>
                  <label>Total due (₹)<input inputmode="decimal" [value]="cbTotal()" (input)="cbTotal.set($any($event.target).value)" /></label>
                  <label>Minimum due (₹)<input inputmode="decimal" [value]="cbMin()" (input)="cbMin.set($any($event.target).value)" placeholder="optional" /></label>
                  <label>Due date<input type="date" [value]="cbDue()" (input)="cbDue.set($any($event.target).value)" /></label>
                </div>
                <button class="nx-btn sm" type="button" [disabled]="saving() || !cbValid()" (click)="saveCardBill()">Track on card</button>
              } @else {
                <p class="nx-muted small">Add your credit card first, then open this message again.</p>
                <a class="nx-btn sm outline" routerLink="/finance/cards/new">Add credit card</a>
              }
            </section>
          }

          <section class="nx-card">
            <h3>Category</h3>
            <p class="nx-muted small">
              @if (m.category_source === 'user') { You set this category. }
              @else if (m.category_source === 'ai') { Sorted by AI{{ m.confidence ? ' (' + pct(m.confidence) + '% sure)' : '' }}. Change it if it's wrong. }
              @else { Sorted by rules. }
            </p>
            <div class="cats">
              @for (c of categories; track c) {
                <button type="button" [class.on]="m.category === c" (click)="reclassify(c)">{{ label(c) }}</button>
              }
            </div>
          </section>
        } @else {
          <nx-empty-state icon="mail-outline" title="Message not found" text="It may have been archived or removed." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .pager { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; }
    .pager .nx-icon-btn:disabled { opacity: .3; }
    .msgcard.in-right { animation: nxInRight .25s ease-out; }
    .msgcard.in-left { animation: nxInLeft .25s ease-out; }
    @keyframes nxInRight { from { transform: translateX(40px); opacity: .3; } to { transform: none; opacity: 1; } }
    @keyframes nxInLeft { from { transform: translateX(-40px); opacity: .3; } to { transform: none; opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .msgcard.in-right, .msgcard.in-left { animation: none; } }
    .meta { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; }
    h2 { font-family: var(--nx-font-display); font-size: 18px; margin: 12px 0 4px; }
    h3 { font-family: var(--nx-font-display); font-size: 15px; margin: 0 0 6px; display: flex; gap: 6px; align-items: center; }
    .from { margin: 0 0 12px; color: var(--nx-muted); font-size: 13px; }
    .snippet { margin: 0; line-height: 1.55; }
    .note, .small { font-size: 12px; margin: 10px 0 0; }
    .small { margin: 0 0 10px; }
    .found { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
    .manual { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .mini button { padding: 6px 12px; font-size: 13px; }
    .amt { border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; font: 14px var(--nx-font-body); width: 130px; background: var(--nx-surface); color: var(--nx-ink); }
    .found h3 ion-icon { color: var(--nx-primary); }
    .found p { margin: 0; }
    .cb { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; }
    .cb label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--nx-muted); min-width: 0; }
    .cb input, .cb select { border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); min-width: 0; }
    .cats { display: flex; flex-wrap: wrap; gap: 8px; }
    .cats button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .cats button.on { background: var(--nx-primary); color: var(--nx-primary-contrast); border-color: var(--nx-primary); }
  `,
})
export class MessageDetailPage implements OnInit {
  readonly svc = inject(MessagesService);
  readonly finance = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly store = inject(DataStore);
  private readonly cardBills = inject(CardBillsService);
  private readonly billsSvc = inject(BillsService);
  private readonly calendar = inject(CalendarService);
  readonly id = input.required<string>();
  readonly msg = computed(() => this.svc.byId(this.id()));
  readonly parsed = computed(() => {
    const m = this.msg();
    return m && m.category !== 'otp' ? (parseBankAlert(m.snippet, new Date(m.received_at)) ?? parseBankAlert(`${m.subject} ${m.snippet}`, new Date(m.received_at))) : null;
  });
  /** Transaction already created from this message, if any. */
  readonly linkedTxn = computed(() => this.finance.transactions().find((t) => t.source_message_id === this.id() && !t.deleted_at) ?? null);
  /** Why the rules skipped it (shown so the user understands, and can add it anyway). */
  readonly reason = computed(() => {
    const m = this.msg();
    return m ? nonTransactionReason(`${m.subject}
${m.snippet}`) : null;
  });
  readonly dir = signal<'debit' | 'credit'>('debit');
  readonly amountText = signal('');
  readonly manualAmount = computed(() => parseRupees(this.amountText()));
  readonly categories = MESSAGE_CATEGORY_ORDER.filter((c) => c !== 'otp');
  readonly saving = signal(false);

  // ---- credit card statement / due reminder
  readonly creditCards = computed(() => this.finance.creditCards());
  readonly trackedBill = computed(() => {
    const m = this.msg();
    this.store.bills.items();
    this.store.billPayments.items();
    return m && m.category !== 'otp' ? this.cardBills.billForMessage(m) : null;
  });
  readonly statement = computed(() => {
    const m = this.msg();
    return m && m.category !== 'otp' ? this.cardBills.readStatement(m) : null;
  });
  readonly showCardForm = computed(() => {
    const m = this.msg();
    return !!m && m.category !== 'otp' && !this.linkedTxn() && (!!this.statement() || looksLikeCardDue(`${m.subject}\n${m.snippet}`));
  });
  readonly cbCard = signal('');
  readonly cbTotal = signal('');
  readonly cbMin = signal('');
  readonly cbDue = signal('');
  readonly cbValid = computed(() => !!this.cbCard() && !!parseRupees(this.cbTotal()) && /^\d{4}-\d{2}-\d{2}$/.test(this.cbDue()) && (!this.cbMin() || parseRupees(this.cbMin()) !== null));
  private readonly cbPrefill = effect(() => {
    const m = this.msg();
    const cards = this.creditCards();
    if (!m || this.cbTotal() || this.cbCard()) return;
    const st = this.statement();
    const text = `${m.subject}\n${m.snippet}`;
    const last4 = st?.cardLast4 ?? /(?:card|cc)\s*(?:no\.?)?\s*(?:ending\s*(?:with|in)?)?\s*[x*•.\s]*(\d{4})\b/i.exec(text)?.[1];
    const bankKey = detectBank(m.sender, text)?.key;
    const card = cards.find((c) => c.last4 === last4) ?? cards.find((c) => bankKey && detectBank(c.bank_name)?.key === bankKey) ?? cards[0];
    if (card) this.cbCard.set(card.id);
    const amt = st?.totalDue ?? parseRupees(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text)?.[1] ?? '');
    if (amt) this.cbTotal.set(String(amt / 100));
    if (st?.minDue) this.cbMin.set(String(st.minDue / 100));
    if (st?.dueDate) this.cbDue.set(st.dueDate);
  });

  async saveCardBill(): Promise<void> {
    const card = this.creditCards().find((c) => c.id === this.cbCard());
    const total = parseRupees(this.cbTotal());
    if (!card || !total || !this.cbValid()) return;
    this.saving.set(true);
    try {
      await this.cardBills.addManual(card, total, this.cbMin() ? parseRupees(this.cbMin()) : null, this.cbDue());
      await this.calendar.scheduleNotifications().catch(() => 0);
      await this.toast.show(`Tracked on ${card.bank_name} ••${card.last4}. You will be reminded before the due date.`, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.saving.set(false);
    }
  }

  constructor() {
    effect(() => {
      const m = this.msg();
      if (m && !m.is_read) void this.svc.markRead(m);
    });
  }

  ngOnInit(): void {
    void this.svc.load();
    void this.finance.load();
    void this.billsSvc.load();
  }

  private readonly prefill = effect(() => {
    // Pre-fill the manual form from the first amount in the message.
    const m = this.msg();
    if (!m || this.amountText()) return;
    const a = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i.exec(m.snippet)?.[1];
    if (a) this.amountText.set(a.replace(/,/g, ''));
    if (/\b(credited|received|refund)/i.test(m.snippet) && !/\b(debited|spent|charged|paid)/i.test(m.snippet)) this.dir.set('credit');
  });

  label(c: MessageCategorySlug) {
    return MESSAGE_CATEGORIES[c].label;
  }
  channel(c: 'email' | 'sms' | 'shared') {
    return this.svc.channelLabel(c);
  }
  when(iso: string) {
    return longDate(iso);
  }
  pct(c: number) {
    return Math.round(c * 100);
  }

  async reclassify(c: MessageCategorySlug): Promise<void> {
    const m = this.msg();
    if (!m || m.category === c) return;
    try {
      await this.svc.reclassify(m, c);
      await this.toast.show(`Moved to ${this.label(c)}`, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  // ------------------------------------------------------------ next / previous (swipe)

  /** The list this message was opened from; otherwise the other messages in its category. */
  readonly siblings = computed(() => {
    const id = this.id();
    const nav = this.svc.navIds();
    if (nav.includes(id)) return nav.filter((x) => x === id || !!this.svc.byId(x));
    const m = this.msg();
    return m ? this.svc.inCategory(m.category).map((x) => x.id) : [];
  });
  readonly position = computed(() => this.siblings().indexOf(this.id()));
  readonly prevId = computed(() => (this.position() > 0 ? this.siblings()[this.position() - 1] : null));
  readonly nextId = computed(() => {
    const p = this.position();
    return p >= 0 && p < this.siblings().length - 1 ? this.siblings()[p + 1] : null;
  });
  readonly slide = signal<'left' | 'right' | null>(null);
  private touchX = 0;
  private touchY = 0;

  touchStart(e: TouchEvent) {
    this.touchX = e.changedTouches[0].clientX;
    this.touchY = e.changedTouches[0].clientY;
  }

  touchEnd(e: TouchEvent) {
    const dx = e.changedTouches[0].clientX - this.touchX;
    const dy = e.changedTouches[0].clientY - this.touchY;
    // A clear sideways swipe, not a scroll; ignore swipes that start on form fields.
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    this.go(dx < 0 ? 1 : -1);
  }

  /** Opens the next (+1) or previous (-1) message in the list. */
  go(step: 1 | -1) {
    const target = step > 0 ? this.nextId() : this.prevId();
    if (!target) return;
    this.resetForms();
    this.slide.set(step > 0 ? 'right' : 'left');
    setTimeout(() => this.slide.set(null), 260);
    void this.router.navigate(['/messages', target], { replaceUrl: true });
  }

  /** Per-message form state starts fresh on each message. */
  private resetForms() {
    this.amountText.set('');
    this.dir.set('debit');
    this.cbCard.set('');
    this.cbTotal.set('');
    this.cbMin.set('');
    this.cbDue.set('');
  }

  /** Moves the message to the Recycle bin and shows the next one (or goes back). */
  async remove(): Promise<void> {
    const m = this.msg();
    if (!m) return;
    const next = this.nextId() ?? this.prevId();
    try {
      await this.svc.delete(m);
      await this.toast.show('Moved to Recycle bin', 'success');
      if (next) {
        this.resetForms();
        await this.router.navigate(['/messages', next], { replaceUrl: true });
      } else {
        await this.router.navigateByUrl('/tabs/messages');
      }
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async archive(): Promise<void> {
    const m = this.msg();
    if (!m) return;
    try {
      await this.svc.archive(m);
      await this.toast.show('Archived', 'success');
      await this.router.navigateByUrl('/tabs/messages');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  /** Adds the message as a transaction when the rules did not (user's decision). */
  async saveManual(): Promise<void> {
    const m = this.msg();
    const amount = this.manualAmount();
    if (!m || !amount) return;
    this.saving.set(true);
    try {
      const last4 = /(?:a\/c|acct|account|card)\s*(?:no\.?\s*)?(?:ending\s*(?:with\s*)?)?[x*•.\s]*(\d{4})\b/i.exec(m.snippet)?.[1] ?? null;
      await this.finance.saveParsed(
        { direction: this.dir(), amount, accountLast4: last4, txnDate: null, reference: null, channel: 'other', counterparty: null, bank: null, balance: null, confidence: 0.9 },
        // Added by the user: kept as manual so automatic re-checks never remove it.
        { source: 'manual', messageId: m.id, receivedAt: m.received_at, text: m.snippet, sender: m.sender },
      );
      await this.toast.show('Transaction added', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.saving.set(false);
    }
  }

  async saveTxn(): Promise<void> {
    const p = this.parsed();
    if (!p) return;
    this.saving.set(true);
    try {
      const m = this.msg();
      const t = await this.finance.saveParsed(p, { source: m?.channel === 'sms' ? 'sms' : 'shared', messageId: m?.id ?? null, receivedAt: m?.received_at ?? null, text: m?.snippet ?? null, sender: m?.sender ?? null });
      await this.toast.show(t.status === 'confirmed' ? 'Transaction added' : 'Added to Review for a quick check', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.saving.set(false);
    }
  }
}
