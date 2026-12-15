import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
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
import { detectBank, messageHeadline } from '../../shared/domain/txn-label';
import { CardBillsService } from '../bills/card-bills.service';
import { BillsService } from '../bills/bills.service';
import { CalendarService } from '../calendar/calendar.service';
import { FinanceService } from '../finance/finance.service';
import { MessagesService } from './messages.service';

import { TranslateComponent } from '../../shared/ui/translate.component';

@Component({
  selector: 'nx-message-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, TranslateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Message" fallback="/tabs/messages">
        @if (msg(); as m) {
          <button class="nx-icon-btn" type="button" (click)="archive()" aria-label="Archive"><ion-icon name="archive-outline"></ion-icon></button>
          <button class="nx-icon-btn" type="button" (click)="remove()" aria-label="Delete message"><ion-icon name="trash-outline"></ion-icon></button>
        }
      </nx-back-header>
      <main class="nx-page" data-no-tab-swipe (touchstart)="touchStart($event)" (touchmove)="touchMove($event)" (touchend)="touchEnd($event)" (touchcancel)="touchEnd($event)">
        @if (msg(); as m) {
          @if (siblings().length > 1) {
            <nav class="pager" aria-label="Next and previous messages">
              <button class="nx-icon-btn" type="button" (click)="go(-1)" [disabled]="!prevId()" aria-label="Previous message"><ion-icon name="chevron-back"></ion-icon></button>
              <span class="nx-muted">{{ svc.navLabel() ? svc.navLabel() + ' · ' : '' }}{{ position() + 1 }} of {{ siblings().length }} · swipe to move</span>
              <button class="nx-icon-btn" type="button" (click)="go(1)" [disabled]="!nextId()" aria-label="Next message"><ion-icon name="chevron-forward"></ion-icon></button>
            </nav>
          }
          <article class="nx-card msgcard" [class.in-left]="slide() === 'left'" [class.in-right]="slide() === 'right'" [class.settling]="!dragging()" [style.transform]="cardTransform()" [style.opacity]="cardOpacity()">
            <div class="meta">
              <span class="nx-pill info">{{ channel(m.channel) }}</span>
              <span class="nx-muted">{{ when(m.received_at) }}</span>
            </div>
            @if (headline(); as h) { <h2>{{ h }}</h2><p class="subj nx-muted">{{ m.subject }}</p> } @else { <h2>{{ m.subject }}</h2> }
            <p class="from">From <b>{{ m.sender }}</b></p>
            <p class="snippet">{{ m.snippet }}</p>
            <nx-translate [text]="m.snippet" />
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
    .msgcard { will-change: transform; touch-action: pan-y; }
    .msgcard.settling { transition: transform .2s ease-out, opacity .2s ease-out; }
    .msgcard.in-right { animation: nxInRight .28s cubic-bezier(.2,.8,.2,1); }
    .msgcard.in-left { animation: nxInLeft .28s cubic-bezier(.2,.8,.2,1); }
    @keyframes nxInRight { from { transform: translateX(85%) rotate(4deg); opacity: .2; } to { transform: none; opacity: 1; } }
    @keyframes nxInLeft { from { transform: translateX(-85%) rotate(-4deg); opacity: .2; } to { transform: none; opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .msgcard.in-right, .msgcard.in-left { animation: none; } .msgcard.settling { transition: none; } }
    .meta { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; }
    h2 { font-family: var(--nx-font-display); font-size: 18px; margin: 12px 0 4px; }
    h3 { font-family: var(--nx-font-display); font-size: 15px; margin: 0 0 6px; display: flex; gap: 6px; align-items: center; }
    .subj { margin: 0 0 4px; font-size: 13px; }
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
  private readonly nav = inject(NavController);
  private readonly store = inject(DataStore);
  private readonly cardBills = inject(CardBillsService);
  private readonly billsSvc = inject(BillsService);
  private readonly calendar = inject(CalendarService);
  readonly id = input.required<string>();
  readonly msg = computed(() => this.svc.byId(this.id()));
  readonly headline = computed(() => {
    const m = this.msg();
    return m && m.category !== 'otp' ? messageHeadline(m) : null;
  });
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
    this.playEnter();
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
  /** Card follows the finger while swiping (px), like a deck of cards. */
  readonly dragX = signal(0);
  readonly dragging = signal(false);
  readonly cardTransform = computed(() => {
    const x = this.dragX();
    return x ? `translateX(${x}px) rotate(${x / 25}deg)` : null;
  });
  readonly cardOpacity = computed(() => {
    const x = Math.abs(this.dragX());
    return x ? String(Math.max(0.35, 1 - x / 600)) : null;
  });
  private touchX = 0;
  private touchY = 0;
  /** null until the gesture is known to be sideways (drag) or vertical (scroll). */
  private axis: 'x' | 'y' | null = null;
  private moving = false;

  touchStart(e: TouchEvent) {
    const tag = (e.target as HTMLElement | null)?.tagName;
    this.axis = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || this.moving ? 'y' : null;
    this.touchX = e.changedTouches[0].clientX;
    this.touchY = e.changedTouches[0].clientY;
  }

  touchMove(e: TouchEvent) {
    if (this.axis === 'y') return;
    const dx = e.changedTouches[0].clientX - this.touchX;
    const dy = e.changedTouches[0].clientY - this.touchY;
    if (!this.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      this.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (this.axis === 'y') return;
      this.dragging.set(true);
    }
    // Resist at the ends of the list, so the card only stretches a little.
    const hasTarget = dx < 0 ? !!this.nextId() : !!this.prevId();
    this.dragX.set(hasTarget ? dx : dx / 4);
  }

  touchEnd(e: TouchEvent) {
    const wasDrag = this.axis === 'x';
    this.axis = null;
    if (!wasDrag) return;
    this.dragging.set(false);
    const dx = e.changedTouches[0].clientX - this.touchX;
    const step = dx < 0 ? 1 : -1;
    const target = step > 0 ? this.nextId() : this.prevId();
    if (Math.abs(dx) < 80 || !target) {
      this.dragX.set(0); // snap back
      return;
    }
    this.go(step);
  }

  /** Throws the card off-screen, then opens the next (+1) or previous (-1) message; it slides in from the other side. */
  go(step: 1 | -1) {
    const target = step > 0 ? this.nextId() : this.prevId();
    if (!target || this.moving) return;
    this.moving = true;
    this.dragging.set(false);
    this.dragX.set(step > 0 ? -window.innerWidth : window.innerWidth);
    setTimeout(() => {
      this.resetForms();
      this.svc.enterFrom.set(step > 0 ? 'right' : 'left');
      void this.nav.navigateForward(['/messages', target], { replaceUrl: true, animated: false }).finally(() => {
        // Same screen reused for the next message: bring the card back in.
        this.moving = false;
        this.dragX.set(0);
        this.playEnter();
      });
    }, 170);
  }

  /** Plays the slide-in when this screen was opened by a swipe. */
  private playEnter() {
    const from = this.svc.enterFrom();
    if (!from) return;
    this.svc.enterFrom.set(null);
    this.slide.set(from);
    setTimeout(() => this.slide.set(null), 300);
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
