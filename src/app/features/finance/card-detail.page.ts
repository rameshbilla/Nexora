import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { CardVaultService } from '../../core/security/card-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { monthLabel, shortDate, toIsoDate } from '../../shared/domain/dates';
import { emiStatus } from '../../shared/domain/card-emi';
import { BILL_STATUS_LABEL, BillView } from '../../shared/domain/bill-status';
import { BillStatus, Transaction } from '../../shared/models/domain';
import { BillsService } from '../bills/bills.service';
import { CardBillsService } from '../bills/card-bills.service';
import { CalendarService } from '../calendar/calendar.service';
import { parseRupees } from '../../shared/domain/money';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { CardSummary, FinanceService } from './finance.service';
import { formatInr } from '../../shared/domain/money';
import { FlipCardComponent } from './flip-card.component';

type CardTab = 'spends' | 'payments' | 'all';

@Component({
  selector: 'nx-card-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, FlipCardComponent, TxnIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Card" fallback="/finance/cards">
        @if (card()) { <a class="nx-icon-btn" routerLink="/finance/transactions/new" [queryParams]="{ account: id() }" aria-label="Add transaction on this card"><ion-icon name="add"></ion-icon></a> }
        @if (card()) { <a class="nx-icon-btn" [routerLink]="['/finance/cards', id(), 'edit']" aria-label="Edit card"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (summary(); as s) {
          <nx-flip-card [card]="s.card" [index]="index()" [balance]="s.balance?.balance ?? null" />

          @if (s.card.account_type === 'debit_card') {
            <!-- Debit cards spend straight from the bank account: no limit or amount due. -->
            <section class="nx-card limit">
              <div class="lh"><span>Linked account</span>
                @if (s.card.account_last4) { <b>{{ s.card.bank_name }} A/c ••{{ s.card.account_last4 }}</b> }
                @else { <a [routerLink]="['/finance/cards', id(), 'edit']">Add account number</a> }</div>
              @if (balance(); as b) {
                <div class="lh"><span class="nx-muted">Balance per bank SMS ({{ date(b.at) }})</span><b class="nx-amount" [class.nx-out]="b.balance < 0">{{ b.balance | inr }}</b></div>
              }
              <p class="nx-muted small">Alerts for card ••{{ s.card.last4 }}{{ s.card.account_last4 ? ' and A/c ••' + s.card.account_last4 : '' }}, and {{ s.card.bank_name }} UPI alerts{{ s.card.holder_name ? ' for ' + s.card.holder_name : '' }}, are added here automatically.</p>
            </section>
          } @else if (s.usedPct !== null) {
            <section class="nx-card limit">
              <div class="lh"><span>Limit used</span><b>{{ s.usedPct }}% of {{ s.card.credit_limit! | inr }}</b></div>
              <div class="bar" role="progressbar" [attr.aria-valuenow]="s.usedPct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="s.usedPct + '% of limit used'"><i [style.width.%]="s.usedPct" [class.hi]="s.usedPct >= 80"></i></div>
              <div class="lh"><span class="nx-due">Payable {{ s.outstanding | inr }}</span><span class="nx-in">Available {{ s.available! | inr }}</span></div>
              <p class="nx-muted small how">{{ howText(s) }}</p>
            </section>
          } @else {
            <section class="nx-card limit"><div class="lh"><span>Payable</span><b [class.nx-due]="s.outstanding > 0">{{ s.outstanding | inr }}</b></div>
              <p class="nx-muted small how">{{ howText(s) }}</p>
              <a class="nx-muted small" [routerLink]="['/finance/cards', id(), 'edit']">Add the credit limit to see what's available</a></section>
          }

          @if (s.card.account_type === 'credit_card') {
            <section class="nx-card bill" [class.late]="cardBill()?.status === 'overdue'" aria-label="Card bill">
              <div class="bh"><h3><ion-icon name="receipt-outline"></ion-icon> Card bill</h3>
                @if (cardBill(); as v) { <span class="nx-pill" [class]="'nx-pill ' + pill(v.status)">{{ statusText(v) }}</span> }</div>
              @if (cardBill(); as v) {
                <div class="bgrid">
                  <div><span class="nx-muted">Statement total</span><b class="nx-amount">{{ v.bill.expected_amount | inr }}</b></div>
                  <div><span class="nx-muted">Minimum due</span><b class="nx-amount">{{ v.bill.min_due ? (v.bill.min_due | inr) : '—' }}</b></div>
                  <div><span class="nx-muted">Due date</span><b>{{ date(v.bill.due_date) }}</b></div>
                </div>
                @if (v.status !== 'paid') {
                  <div class="lh"><span [class.nx-due]="v.daysToDue < 0">{{ dueText(v.daysToDue) }}</span>
                    <span>@if (v.paidAmount) { Paid {{ v.paidAmount | inr }} · } <b>{{ v.bill.expected_amount - v.paidAmount | inr }} left</b></span></div>
                  @if (s.outstanding > v.bill.expected_amount - v.paidAmount) {
                    <p class="nx-muted small">This statement covers spends up to its bill date. Payable above ({{ s.outstanding | inr }}) also includes spends after it, which come in the next statement.</p>
                  }
                  @if (v.bill.min_due && v.paidAmount < v.bill.min_due) {
                    <p class="nx-muted small">Pay at least {{ v.bill.min_due - v.paidAmount | inr }} by {{ date(v.bill.due_date) }} to avoid a late fee. Paying only the minimum adds interest on the rest.</p>
                  }
                } @else {
                  <div class="lh"><span class="nx-in">Paid {{ v.paidAmount | inr }}</span><span class="nx-muted">Statement due {{ date(v.bill.due_date) }}</span></div>
                }
                <div class="btns">
                  <a class="nx-btn sm outline" [routerLink]="['/finance/bills', v.bill.id]">{{ v.status === 'paid' ? 'View bill' : 'Record a payment' }}</a>
                  <button class="nx-btn sm outline" type="button" (click)="openBillForm(v.status === 'paid' ? null : v)">{{ v.status === 'paid' ? '+ New statement' : 'Edit amounts' }}</button>
                </div>
                @if (pastBills().length) {
                  <div class="past">
                    <span class="nx-muted small">Earlier statements</span>
                    @for (p of pastBills(); track p.bill.id) {
                      <a class="nx-row slim" [routerLink]="['/finance/bills', p.bill.id]">
                        <span class="body"><span class="title">Due {{ date(p.bill.due_date) }}</span><span class="sub">{{ statusText(p) }}</span></span>
                        <span class="trail">{{ p.bill.expected_amount | inr }}</span>
                      </a>
                    }
                  </div>
                }
              } @else {
                <p class="nx-muted small">No statement yet. When {{ s.card.bank_name }} sends the statement SMS or email for card ••{{ s.card.last4 }} ("Total due… Min due… Due date…"), the amount and due date appear here, with reminders 3 days, 1 day and on the due date.</p>
                <button class="nx-btn sm outline" type="button" (click)="openBillForm(null)">Add the bill yourself</button>
              }
              @if (billForm()) {
                <form class="bform" (submit)="$event.preventDefault(); saveBill()">
                  <label>Total due (₹)<input inputmode="decimal" [value]="bfTotal()" (input)="bfTotal.set($any($event.target).value)" /></label>
                  <label>Minimum due (₹)<input inputmode="decimal" [value]="bfMin()" (input)="bfMin.set($any($event.target).value)" placeholder="optional" /></label>
                  <label>Due date<input type="date" [value]="bfDue()" (input)="bfDue.set($any($event.target).value)" /></label>
                  <div class="btns">
                    <button class="nx-btn sm" type="submit" [disabled]="!bfValid()">Save</button>
                    <button class="nx-btn sm outline" type="button" (click)="billForm.set(false)">Cancel</button>
                  </div>
                </form>
              }
            </section>
          }

          @if (s.card.account_type === 'credit_card') {
            <section class="nx-card emis" aria-label="Card EMIs">
              <div class="bh"><h3><ion-icon name="calendar-number-outline"></ion-icon> EMIs</h3>
                <a class="nx-btn sm outline" routerLink="/finance/emis/new" [queryParams]="{ card: id() }">+ Add EMI</a></div>
              @for (v of emis(); track v.emi.id) {
                <a class="nx-row slim" [routerLink]="['/finance/emis', v.emi.id]">
                  <span class="body"><span class="title">{{ v.emi.title }}</span>
                    <span class="sub">{{ v.st.done ? 'Completed' : v.st.billedCount + ' of ' + v.st.schedule.length + ' billed' }}@if (v.st.next; as n) { · next {{ date(n.date) }} }@if (!v.st.done) { · {{ v.st.remaining | inr }} left }</span></span>
                  <span class="trail">{{ v.emi.emi_amount | inr }}/mo</span>
                </a>
              } @empty {
                <p class="nx-muted small">Bought something on EMI with this card? Add it here, or open the purchase and tap "Convert to EMI". Only the monthly EMI then counts in the payable, and the amount left still blocks your limit.</p>
              }
            </section>
          }

          <div class="nx-section-head">
            <h2>{{ month() }}</h2>
            <div class="month">
              <button class="nx-icon-btn" type="button" (click)="shift(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
              <button class="nx-icon-btn" type="button" (click)="shift(1)" [disabled]="offset() === 0" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
            </div>
          </div>

          <!-- These tiles count exactly the transactions listed below for this month. -->
          <div class="stats" aria-label="Month summary">
            <button type="button" class="nx-card" [class.on]="tab() === 'spends'" (click)="tab.set('spends')"><span class="nx-muted">Spends ({{ ms().spendCount }})</span><b class="nx-amount nx-out">{{ ms().spend | inr }}</b></button>
            <button type="button" class="nx-card" [class.on]="tab() === 'payments'" (click)="tab.set('payments')"><span class="nx-muted">Payments &amp; refunds ({{ ms().creditCount }})</span><b class="nx-amount nx-in">{{ ms().credit | inr }}</b></button>
            <button type="button" class="nx-card" [class.on]="tab() === 'all'" (click)="tab.set('all')"><span class="nx-muted">Transactions</span><b class="nx-amount">{{ ms().count }}</b></button>
          </div>

          <div class="nx-list">
            @for (t of list(); track t.id) {
              <a class="nx-row" [routerLink]="['/finance/transactions', t.id]">
                <nx-txn-icon [photo]="photos.photoOf('transaction', t.id)" [bank]="svc.describe(t).bank" [icon]="t.direction === 'credit' ? 'return-down-back-outline' : 'cart-outline'" [color]="t.direction === 'credit' ? 'green' : 'violet'" [direction]="t.direction" />
                <span class="body"><span class="title">{{ svc.describe(t).label }}</span><span class="sub">{{ svc.categoryName(t.category_id) }} • {{ date(t.txn_at) }}@if (t.status === 'suggested') { • to review }</span></span>
                <span class="trail" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">{{ t.direction === 'credit' ? '+' : '−' }}{{ t.amount | inr }}</span>
              </a>
            } @empty {
              <nx-empty-state icon="card-outline" [title]="'No ' + (tab() === 'spends' ? 'spends' : tab() === 'payments' ? 'payments or refunds' : 'card transactions') + ' in ' + month()" [text]="'Alerts that mention card ••' + s.card.last4 + ' show up here.'" />
            }
          </div>
          <p class="nx-muted small">Due and available are estimated from the amount due you entered plus card alerts since then. Check your statement for the exact figure.</p>

          @if (confirmDelete()) {
            <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm remove">
              <p>Remove this card? Its transactions stay in your Finance list, without a card. The card number, CVV and PINs saved on this phone are deleted.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger" type="button" (click)="remove()">Remove</button>
                <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Remove card</button>
          }
        } @else {
          <nx-empty-state icon="card-outline" title="Card not found" text="It may have been removed." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .limit { display: flex; flex-direction: column; gap: 8px; }
    .lh { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
    .bar { height: 8px; border-radius: 4px; background: var(--nx-surface-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--nx-primary); border-radius: 4px; }
    .bar i.hi { background: var(--nx-danger); }
    .small { font-size: 11.5px; margin: 0; }
    .month { display: flex; gap: 2px; }
    .month .nx-icon-btn:disabled { opacity: .35; }
    .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .stats .nx-card { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; min-width: 0; border: 1.5px solid transparent; text-align: left; font: inherit; color: inherit; cursor: pointer; }
    .stats .nx-card.on { border-color: var(--nx-primary); }
    .stats .nx-muted { font-size: 11px; }
    .stats b { font-size: 15px; overflow-wrap: anywhere; }
    .warnbox p { margin: 0 0 12px; }
    .bill { display: flex; flex-direction: column; gap: 10px; }
    .bill.late { border-left: 3px solid var(--nx-danger); }
    .bh { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .bh h3 { display: flex; gap: 6px; align-items: center; margin: 0; font: 600 15px var(--nx-font-display); }
    .bgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .bgrid > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .bgrid .nx-muted { font-size: 11.5px; }
    .bgrid b { font-size: 15px; overflow-wrap: anywhere; }
    .bill .nx-btn { align-self: flex-start; }
    .btns { display: flex; gap: 8px; flex-wrap: wrap; }
    .bform { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; border-top: 1px solid var(--nx-line, rgba(0,0,0,.08)); padding-top: 10px; }
    .bform label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--nx-muted); min-width: 0; }
    .bform input { border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); min-width: 0; }
    .bform .btns { grid-column: 1 / -1; }
    .past { display: flex; flex-direction: column; gap: 4px; border-top: 1px solid var(--nx-line, rgba(0,0,0,.08)); padding-top: 8px; }
    .slim { padding: 6px 0; background: none; box-shadow: none; }
    .emis { display: flex; flex-direction: column; gap: 6px; }
  `,
})
export class CardDetailPage implements OnInit {
  /** How the payable adds up: spends, bill payments, EMIs; refunds are listed but not deducted. */
  howText(s: CardSummary): string {
    const b = s.breakdown;
    const parts = b.opening ? [`Due when added ${formatInr(b.opening)}`, `+ spends since then ${formatInr(b.spends)}`] : [`All card spends ${formatInr(b.spends)}`];
    if (b.credits) parts.push(`− bill payments on the card ${formatInr(b.credits)}`);
    if (b.billPayments) parts.push(`− bill payments ${formatInr(b.billPayments)}`);
    if (b.emiRemoved) parts.push(`− purchases on EMI ${formatInr(b.emiRemoved)}`);
    if (b.emiBilled) parts.push(`+ EMIs billed so far ${formatInr(b.emiBilled)}`);
    let text = `${parts.join(' ')}. It stays payable until the bill is paid.`;
    if (b.refunds) text += ` Refunds ${formatInr(b.refunds)} are not deducted: banks adjust them in a later statement.`;
    if (b.emiBlocked) text += ` EMI principal still to come (${formatInr(b.emiBlocked)}) blocks the limit.`;
    return text;
  }

  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(FinanceService);
  private readonly vault = inject(CardVaultService);
  private readonly bills = inject(BillsService);
  private readonly cardBills = inject(CardBillsService);
  private readonly calendar = inject(CalendarService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly tab = signal<CardTab>('all');
  readonly offset = signal(0);
  readonly confirmDelete = signal(false);

  readonly card = computed(() => this.svc.allCards().find((c) => c.id === this.id()));
  readonly index = computed(() => Math.max(0, this.svc.allCards().findIndex((c) => c.id === this.id())));
  private readonly monthStart = computed(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth() + this.offset(), 1);
  });
  readonly summary = computed(() => (this.card() ? this.svc.cardSummary(this.card()!, this.monthStart()) : null));
  /** The card's statement bill (oldest unpaid, else latest), from statement SMS / email. */
  readonly cardBill = computed(() => {
    const c = this.card();
    return c && c.account_type === 'credit_card' ? this.bills.cardBill(c) : null;
  });
  readonly pastBills = computed(() => {
    const c = this.card();
    const cur = this.cardBill();
    return c ? this.bills.cardBills(c).filter((v) => v.bill.id !== cur?.bill.id).slice(0, 3) : [];
  });

  // ---- add / edit this card's bill by hand
  readonly billForm = signal(false);
  readonly bfTotal = signal('');
  readonly bfMin = signal('');
  readonly bfDue = signal('');
  private editingBill: string | null = null;
  readonly bfValid = computed(() => !!parseRupees(this.bfTotal()) && /^\d{4}-\d{2}-\d{2}$/.test(this.bfDue()) && (!this.bfMin() || parseRupees(this.bfMin()) !== null));

  openBillForm(v: BillView | null) {
    this.editingBill = v?.bill.id ?? null;
    this.bfTotal.set(v ? String(v.bill.expected_amount / 100) : '');
    this.bfMin.set(v?.bill.min_due ? String(v.bill.min_due / 100) : '');
    this.bfDue.set(v?.bill.due_date ?? '');
    this.billForm.set(true);
  }

  async saveBill(): Promise<void> {
    const card = this.card();
    const total = parseRupees(this.bfTotal());
    if (!card || !total || !this.bfValid()) return;
    const min = this.bfMin() ? parseRupees(this.bfMin()) : null;
    try {
      if (this.editingBill) await this.bills.update(this.editingBill, { expected_amount: total, min_due: min !== null && min <= total ? min : null, due_date: this.bfDue() });
      else await this.cardBills.addManual(card, total, min, this.bfDue());
      await this.calendar.scheduleNotifications().catch(() => 0);
      this.billForm.set(false);
      await this.toast.show('Card bill saved. Reminders are set for 3 days, 1 day and the due date.', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  pill(status: BillStatus) {
    return status === 'paid' ? 'ok' : status === 'overdue' ? 'bad' : status === 'due_soon' || status === 'partially_paid' ? 'warn' : 'info';
  }

  statusText(v: BillView) {
    if (v.status === 'partially_paid' && v.bill.min_due && v.paidAmount >= v.bill.min_due) return 'Minimum paid';
    return BILL_STATUS_LABEL[v.status];
  }

  dueText(days: number) {
    return days < 0 ? `Overdue by ${-days} day${days === -1 ? '' : 's'}` : days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`;
  }

  /** Latest "Avl Bal" quoted in this card's bank alerts. */
  readonly balance = computed(() => this.summary()?.balance ?? null);
  readonly month = computed(() => (this.offset() === 0 ? 'This month' : monthLabel(this.monthStart())));

  /** One source for both the tiles and the list: the card's transactions in the selected month. */
  private readonly inMonth = computed<Transaction[]>(() =>
    this.svc.cardMonthTransactions(this.id(), this.monthStart()).sort((a, b) => b.txn_at.localeCompare(a.txn_at)),
  );
  readonly ms = computed(() => {
    const l = this.inMonth();
    const spends = l.filter((t) => t.direction === 'debit');
    const credits = l.filter((t) => t.direction === 'credit');
    return {
      spend: spends.reduce((s, t) => s + t.amount, 0),
      spendCount: spends.length,
      credit: credits.reduce((s, t) => s + t.amount, 0),
      creditCount: credits.length,
      count: l.length,
    };
  });
  readonly list = computed(() => this.inMonth().filter((t) => this.tab() === 'all' || (this.tab() === 'spends' ? t.direction === 'debit' : t.direction === 'credit')));

  /** This card's EMIs with their progress, running ones first. */
  readonly emis = computed(() => {
    const today = toIsoDate(new Date());
    return this.svc
      .cardEmis(this.id())
      .map((emi) => ({ emi, st: emiStatus(emi, today) }))
      .sort((a, b) => Number(a.st.done) - Number(b.st.done) || a.emi.first_emi_date.localeCompare(b.emi.first_emi_date));
  });

  ngOnInit(): void {
    void this.svc.load();
    void this.svc.loadEmis().catch(() => undefined);
    void this.bills.load();
  }

  shift(d: number) {
    this.offset.update((o) => Math.min(0, o + d));
  }

  date(iso: string) {
    return shortDate(iso);
  }

  async remove(): Promise<void> {
    try {
      for (const t of this.svc.cardTransactions(this.id())) await this.svc.setAccount(t.id, null);
      await this.svc.removeBankAccount(this.id());
      await this.vault.remove(this.id()).catch(() => undefined);
      await this.toast.show('Card removed', 'success');
      await this.nav.navigateBack('/finance/cards');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
