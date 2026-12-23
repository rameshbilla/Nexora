import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { EMI_TENURES, emiError, emiSchedule, emiStatus, suggestedEmi } from '../../shared/domain/card-emi';
import { addMonths, fromIsoDate, shortDate, toIsoDate } from '../../shared/domain/dates';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { CardEmi } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from './finance.service';

/**
 * Add or edit a credit card EMI: a card purchase (or amount) paid back monthly on the card bill.
 * `/finance/emis/new?card=…&txn=…` (txn: the card spend being converted) or `/finance/emis/:id`.
 */
@Component({
  selector: 'nx-card-emi-form',
  imports: [IonContent, IonIcon, BackHeaderComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Card EMI' : 'Convert to EMI'" [fallback]="cardId() ? '/finance/cards/' + cardId() : '/finance/cards'">
        @if (existing()) {
          <button class="nx-icon-btn" type="button" (click)="confirmDelete.set(true)" aria-label="Delete EMI"><ion-icon name="trash-outline"></ion-icon></button>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (id() && !existing()) {
          <p class="nx-muted">This EMI was deleted.</p>
        } @else if (!svc.creditCards().length) {
          <p class="nx-muted">Add a credit card first (Finance → Cards).</p>
        } @else {
          @if (status(); as st) {
            <section class="nx-card stat" aria-label="EMI status">
              <div class="lh"><span>{{ st.done ? 'Completed' : st.billedCount + ' of ' + st.schedule.length + ' EMIs billed' }}</span><b>{{ existing()!.emi_amount | inr }}/month</b></div>
              <div class="bar" role="progressbar" [attr.aria-valuenow]="pct()" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="pct() + '% billed'"><i [style.width.%]="pct()"></i></div>
              <div class="lh"><span class="nx-muted">Principal left {{ st.remaining | inr }}</span>
                @if (st.next; as n) { <span class="nx-muted">Next {{ n.amount | inr }} on {{ date(n.date) }}</span> }</div>
            </section>
          }

          <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
            <div class="nx-field"><label for="ef-card">Credit card</label>
              <select id="ef-card" (change)="pickCard($any($event.target).value)">
                @for (c of svc.creditCards(); track c.id) { <option [value]="c.id" [selected]="c.id === cardId()">{{ c.bank_name }} ••{{ c.last4 }}</option> }
              </select></div>

            <div class="nx-field"><label for="ef-txn">Card purchase converted</label>
              <select id="ef-txn" (change)="pickTxn($any($event.target).value)">
                <option value="" [selected]="!txnId()">Not in Nexora (only count the EMIs)</option>
                @for (t of spends(); track t.id) { <option [value]="t.id" [selected]="t.id === txnId()">{{ svc.describe(t).label }} · {{ t.amount | inr }} · {{ date(t.txn_at) }}</option> }
              </select>
              <span class="nx-muted small">{{ txnId() ? 'This purchase stops counting in full on the card: only the EMIs count, month by month.' : 'Pick the purchase if it is in your card transactions, so it is not counted twice.' }}</span></div>

            <div class="nx-field"><label for="ef-title">EMI for</label>
              <input id="ef-title" maxlength="120" [value]="title()" (input)="title.set($any($event.target).value)" placeholder="e.g. iPhone from Croma" /></div>

            <div class="nx-grid-2">
              <div class="nx-field"><label for="ef-amt">Amount (₹)</label><input id="ef-amt" inputmode="decimal" [value]="amount()" (input)="amount.set($any($event.target).value)" /></div>
              <div class="nx-field"><label for="ef-rate">Interest (% a year)</label><input id="ef-rate" inputmode="decimal" [value]="rate()" (input)="rate.set($any($event.target).value)" />
                <span class="nx-muted small">0 for no-cost EMI</span></div>
            </div>

            <fieldset class="group">
              <legend>Months</legend>
              <div class="chips" role="radiogroup" aria-label="Months">
                @for (n of tenures; track n) {
                  <button type="button" role="radio" class="chip" [class.on]="+months() === n" [attr.aria-checked]="+months() === n" (click)="months.set(n + '')">{{ n }}</button>
                }
                <input class="chipin" inputmode="numeric" aria-label="Other number of months" [value]="months()" (input)="months.set($any($event.target).value)" />
              </div>
            </fieldset>

            <div class="nx-grid-2">
              <div class="nx-field"><label for="ef-emi">Monthly EMI (₹)</label><input id="ef-emi" inputmode="decimal" [value]="emi()" (input)="emi.set($any($event.target).value)" [placeholder]="calc() ? calcText() : ''" />
                @if (calc()) { <span class="nx-muted small">Calculated {{ calcText() }}. Change it to match your bank.</span> }</div>
              <div class="nx-field"><label for="ef-fee">Processing fee + GST (₹)</label><input id="ef-fee" inputmode="decimal" [value]="fee()" (input)="fee.set($any($event.target).value)" placeholder="optional" /></div>
            </div>

            <div class="nx-field"><label for="ef-first">First EMI on the bill dated</label>
              <input id="ef-first" type="date" [value]="firstDate()" (change)="firstDate.set($any($event.target).value)" />
              <span class="nx-muted small">The rest follow monthly on the same day.</span></div>

            @if (preview(); as p) {
              <section class="nx-card sum" aria-label="EMI summary">
                <div class="lh"><span>Total interest</span><b>{{ p.interest | inr }}</b></div>
                <div class="lh"><span>Total you pay{{ feeP() ? ' (with fee)' : '' }}</span><b>{{ p.total | inr }}</b></div>
                <details>
                  <summary>Monthly schedule ({{ p.rows.length }})</summary>
                  <table>
                    <thead><tr><th>#</th><th>Date</th><th>EMI</th><th>Interest</th><th>Left</th></tr></thead>
                    <tbody>
                      @for (r of p.rows; track r.no) {
                        <tr><td>{{ r.no }}</td><td>{{ date(r.date) }}</td><td>{{ r.amount | inr }}</td><td>{{ r.interest | inr }}</td><td>{{ r.balance | inr }}</td></tr>
                      }
                    </tbody>
                  </table>
                </details>
              </section>
            }

            @if (existing()) {
              <label class="check">
                <input type="checkbox" [checked]="!!closedOn()" (change)="closedOn.set($any($event.target).checked ? today : '')" />
                Closed early (foreclosed)
              </label>
              @if (closedOn()) {
                <div class="nx-field"><label for="ef-closed">Closed on</label><input id="ef-closed" type="date" [value]="closedOn()" [max]="today" (change)="closedOn.set($any($event.target).value)" />
                  <span class="nx-muted small">The principal left is added to the card's payable on this date.</span></div>
              }
            }

            <div class="nx-field"><label for="ef-notes">Notes</label><textarea id="ef-notes" rows="2" maxlength="500" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>

            @if (error(); as e) { <p class="err" role="alert">{{ e }}</p> }
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : existing() ? 'Save changes' : 'Save EMI' }}</button>
          </form>

          @if (confirmDelete()) {
            <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm delete">
              <p>Delete this EMI? {{ existing()?.transaction_id ? 'The purchase counts in full on the card again.' : 'Its instalments stop counting on the card.' }}</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger" type="button" (click)="remove()">Delete</button>
                <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .small { font-size: 11.5px; }
    .err { color: var(--nx-danger); font-size: 13px; margin: 0; }
    .stat, .sum { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
    .lh { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
    .bar { height: 8px; border-radius: 4px; background: var(--nx-surface-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--nx-primary); border-radius: 4px; }
    .group { border: 0; padding: 0; margin: 0; }
    .group legend { font-size: 13px; color: var(--nx-muted); margin-bottom: 6px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 13px var(--nx-font-body); }
    .chip.on { border-color: var(--nx-primary); background: var(--nx-primary); color: #fff; }
    .chipin { width: 64px; border: 1.5px solid var(--nx-line); border-radius: 999px; padding: 6px 10px; font: 13px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); }
    details summary { cursor: pointer; font-size: 13px; color: var(--nx-primary); }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    th, td { text-align: right; padding: 4px 2px; border-bottom: 1px solid var(--nx-line); }
    th:nth-child(-n+2), td:nth-child(-n+2) { text-align: left; }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .warnbox { margin-top: 12px; }
    .warnbox p { margin: 0 0 12px; }
  `,
})
export class CardEmiFormPage implements OnInit {
  readonly svc = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);

  /** EMI id when editing. */
  readonly id = input<string>();
  /** Query params when adding. */
  readonly card = input<string>();
  readonly txn = input<string>();

  readonly today = toIsoDate(new Date());
  readonly tenures = EMI_TENURES;
  readonly cardId = signal('');
  readonly txnId = signal('');
  readonly title = signal('');
  readonly amount = signal('');
  readonly rate = signal('0');
  readonly months = signal('6');
  readonly emi = signal('');
  readonly fee = signal('');
  readonly firstDate = signal('');
  readonly closedOn = signal('');
  readonly notes = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly confirmDelete = signal(false);

  readonly existing = computed(() => (this.id() ? this.svc.emi(this.id()!) : undefined));
  readonly status = computed(() => {
    const e = this.existing();
    return e ? emiStatus(e, this.today) : null;
  });
  readonly pct = computed(() => {
    const s = this.status();
    return s && s.schedule.length ? Math.round((s.billedCount / s.schedule.length) * 100) : 0;
  });

  /** Card spends that can be converted: last 6 months, not already on another EMI. */
  readonly spends = computed(() => {
    const from = Date.now() - 183 * 86_400_000;
    const own = this.existing()?.transaction_id;
    return this.svc
      .cardTransactions(this.cardId())
      .filter((t) => t.direction === 'debit' && (t.id === own || t.id === this.txnId() || (new Date(t.txn_at).getTime() >= from && !this.svc.emiForTransaction(t.id))))
      .sort((a, b) => b.txn_at.localeCompare(a.txn_at));
  });

  private readonly principalP = computed(() => parseRupees(this.amount()));
  private readonly rateBps = computed(() => {
    const v = Number(String(this.rate()).replace(',', '.'));
    return this.rate().trim() === '' || !Number.isFinite(v) ? null : Math.round(v * 100);
  });
  private readonly monthsN = computed(() => {
    const n = Number(this.months());
    return Number.isInteger(n) && n > 0 ? n : null;
  });
  readonly feeP = computed(() => (this.fee().trim() ? (parseRupees(this.fee()) ?? 0) : 0));
  readonly calc = computed(() => {
    const p = this.principalP();
    const r = this.rateBps();
    const n = this.monthsN();
    return p && r !== null && n && n <= 84 ? suggestedEmi(p, r, n) : null;
  });
  readonly calcText = computed(() => (this.calc() ? formatInr(this.calc()!) : ''));
  private readonly emiP = computed(() => (this.emi().trim() ? parseRupees(this.emi()) : this.calc()));

  readonly preview = computed(() => {
    const p = this.principalP();
    const r = this.rateBps();
    const n = this.monthsN();
    const emi = this.emiP();
    if (!p || r === null || !n || n > 84 || !emi || !/^\d{4}-\d{2}-\d{2}$/.test(this.firstDate())) return null;
    const rows = emiSchedule({ principal: p, interest_rate_bps: r, tenure_months: n, emi_amount: emi, first_emi_date: this.firstDate() });
    const interest = rows.reduce((s, x) => s + x.interest, 0);
    return { rows, interest, total: p + interest + this.feeP() };
  });

  ngOnInit(): void {
    void Promise.all([this.svc.load(), this.svc.loadEmis()]).then(() => this.fill(true));
    this.fill(false);
  }

  private filled = false;

  private fill(loaded: boolean): void {
    if (this.filled) return;
    const e = this.existing();
    if (this.id()) {
      if (!e) return;
      this.filled = true;
      this.cardId.set(e.card_id);
      this.txnId.set(e.transaction_id ?? '');
      this.title.set(e.title);
      this.amount.set(String(e.principal / 100));
      this.rate.set(String(e.interest_rate_bps / 100));
      this.months.set(String(e.tenure_months));
      this.emi.set(String(e.emi_amount / 100));
      this.fee.set(e.processing_fee ? String(e.processing_fee / 100) : '');
      this.firstDate.set(e.first_emi_date);
      this.closedOn.set(e.closed_on ?? '');
      this.notes.set(e.notes);
      return;
    }
    const cards = this.svc.creditCards();
    const t = this.txn() ? this.svc.transactions().find((x) => x.id === this.txn()) : undefined;
    if (this.txn() && !t && !loaded) return; // wait for the transactions
    const card = cards.find((c) => c.id === (t?.bank_account_id ?? this.card())) ?? cards[0];
    if (!card) return;
    this.filled = true;
    this.cardId.set(card.id);
    this.firstDate.set(toIsoDate(addMonths(new Date(), 1)));
    if (t && t.bank_account_id === card.id && t.direction === 'debit') this.useTxn(t.id);
  }

  pickCard(id: string): void {
    this.cardId.set(id);
    this.txnId.set('');
  }

  pickTxn(id: string): void {
    if (!id) {
      this.txnId.set('');
      return;
    }
    this.useTxn(id);
  }

  private useTxn(id: string): void {
    const t = this.svc.transactions().find((x) => x.id === id);
    if (!t) return;
    this.txnId.set(id);
    this.title.set(this.svc.describe(t).label.replace(/^(?:Debited to|Paid to|Spent at)\s+/i, ''));
    this.amount.set(String(t.amount / 100));
    this.firstDate.set(toIsoDate(addMonths(fromIsoDate(t.txn_at.slice(0, 10)), 1)));
  }

  async save(): Promise<void> {
    const principal = this.principalP();
    const rateBps = this.rateBps();
    const tenure = this.monthsN();
    const emi = this.emiP();
    const err =
      (this.cardId() ? null : 'Pick the credit card.') ??
      emiError({ title: this.title(), principal, rateBps, tenure, emi, firstDate: this.firstDate() }) ??
      (this.fee().trim() && parseRupees(this.fee()) === null ? 'Check the processing fee.' : null) ??
      (this.closedOn() && !/^\d{4}-\d{2}-\d{2}$/.test(this.closedOn()) ? 'Pick the date it was closed.' : null);
    this.error.set(err);
    if (err) return;
    this.busy.set(true);
    try {
      const row: Omit<CardEmi, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'> = {
        card_id: this.cardId(),
        transaction_id: this.txnId() || null,
        title: this.title().trim().slice(0, 120),
        principal: principal!,
        interest_rate_bps: rateBps!,
        tenure_months: tenure!,
        emi_amount: emi!,
        processing_fee: this.feeP(),
        first_emi_date: this.firstDate(),
        closed_on: this.existing() && this.closedOn() ? this.closedOn() : null,
        notes: this.notes().trim().slice(0, 500),
      };
      await this.svc.saveEmi(this.existing()?.id ?? null, row);
      await this.toast.show(this.existing() ? 'EMI saved' : `EMI added: ${formatInr(emi!)} a month for ${tenure} months`, 'success');
      await this.nav.navigateBack(`/finance/cards/${this.cardId()}`);
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    const e = this.existing();
    if (!e) return;
    try {
      await this.svc.removeEmi(e.id);
      await this.toast.show('EMI deleted', 'success');
      await this.nav.navigateBack(`/finance/cards/${e.card_id}`);
    } catch (err) {
      await this.toast.error(err);
    }
  }

  date(iso: string): string {
    return shortDate(iso);
  }
}
