import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { IonContent, IonIcon } from '@ionic/angular';
import { BILL_PAY_METHODS, billTitle, pendingOf } from '../../../shared/domain/bills-manager';
import { formatInr, parseRupees } from '../../../shared/domain/money';
import { todayIso } from '../../../shared/domain/day-math';
import { BillPayMethod, Transaction } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../../shared/ui/pipes';
import { rupeesText } from '../../money/shared/fin-ui';
import { FinanceFilesComponent } from '../../money/shared/finance-files.component';
import { FinanceFilesService } from '../../money/shared/finance-files.service';
import { PaidFromComponent } from '../../money/shared/paid-from.component';
import { PAY_CASH, PAY_NONE, PaymentLinkService, PaySource } from '../../money/shared/payment-link.service';
import { BillsService } from '../bills.service';
import { BillsScreen, FilePickComponent } from './bills-ui';

/** Record a full or partial payment, or correct one (`?payment=`). `?entry=` pays one day of a daily item. */
@Component({
  selector: 'nx-bill-pay',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, PaidFromComponent, FilePickComponent, FinanceFilesComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <nx-back-header [title]="current() ? 'Edit payment' : 'Add payment'" [fallback]="'/bills/' + id()" />
      <main class="nx-page">
        @if (!ready()) {
          <nx-skeleton-list [count]="4" />
        } @else if (view(); as v) {
          <section class="nx-hero stack">
            <span>{{ title() }}</span>
            <span class="nx-amount big">{{ pending() | inr }}</span>
            <span class="small">{{ current() ? 'can be recorded with this payment' : 'pending of ' + money(total()) }} · due {{ v.bill.due_date | shortDate }}</span>
          </section>
          @if (!current() && candidates().length && !entryRow()) {
            <section class="nx-card stack">
              <h2>Already in Daily Money?</h2>
              <p class="nx-muted small">If one of these is this payment, choose it. It is linked, not added again.</p>
              @for (c of candidates(); track c.transaction.id) {
                <button type="button" class="nx-row cand" [class.on]="chosen()?.id === c.transaction.id" [attr.aria-pressed]="chosen()?.id === c.transaction.id" (click)="choose(c.transaction)">
                  <ion-icon [name]="chosen()?.id === c.transaction.id ? 'checkmark-circle' : 'ellipse-outline'"></ion-icon>
                  <span class="body"><span class="title">{{ c.transaction.counterparty }}</span><span class="sub">{{ c.transaction.txn_at | shortDate }} · {{ c.reasons.join(', ') }}</span></span>
                  <span class="trail">{{ c.transaction.amount | inr }}</span>
                </button>
              }
            </section>
          }
          <form class="nx-form" data-no-count [formGroup]="form" (ngSubmit)="save()" novalidate>
            @if (v.bill.amount_estimated && !current()) {
              <div class="nx-field"><label for="bp-bill">Actual bill amount (₹)</label><input id="bp-bill" formControlName="billAmount" inputmode="decimal" />
                <span class="hint">{{ v.bill.expected_amount | inr }} was only an estimate from your last bill. Enter the amount on the new bill.</span></div>
            }
            <div class="nx-field"><label for="bp-amt">Amount paid (₹)</label><input id="bp-amt" formControlName="amount" inputmode="decimal" [readOnly]="!!chosen() || !!entryRow()" />
              @if (error(); as m) { <span class="err" role="alert">{{ m }}</span> } @else if (after(); as a) { <span class="hint">{{ a }}</span> }</div>
            @if (!chosen()) {
              @if (!entryRow() && amount() !== pending()) { <div class="nx-chips"><button type="button" (click)="full()">Full amount {{ pending() | inr }}</button></div> }
              <div class="nx-field"><label for="bp-date">Payment date</label><input id="bp-date" type="date" formControlName="date" [max]="today" /></div>
              <div class="nx-field"><label>Payment method</label>
                <div class="nx-chips wrap" role="radiogroup" aria-label="Payment method">
                  @for (m of methods; track m.key) { <button type="button" role="radio" [class.on]="method() === m.key" [attr.aria-checked]="method() === m.key" (click)="setMethod(m.key)">{{ m.label }}</button> }
                </div></div>
              <nx-paid-from fieldId="bp-from" [value]="source()" (valueChange)="setSource($event)" note="Added to Daily Money as an expense, once." />
            }
            <div class="nx-field"><label for="bp-ref">Transaction reference (optional)</label><input id="bp-ref" formControlName="reference" maxlength="60" autocomplete="off" /></div>
            <div class="nx-field"><label for="bp-notes">Notes (optional)</label><textarea id="bp-notes" formControlName="notes" rows="2" maxlength="500"></textarea></div>
            @if (!current()) { <nx-file-pick label="Attach receipt" [(files)]="files" /> }
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : current() ? 'Save changes' : 'Save payment' }}</button>
          </form>
          @if (current(); as p) { <section class="nx-card"><nx-finance-files type="bill_payment" [entityId]="p.id" label="Receipts" [replaceable]="true" /></section> }
        } @else {
          <nx-empty-state icon="receipt-outline" title="Bill not found" text="It may have been deleted." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .nx-hero { gap: 4px; }
    .big { font-size: 30px; }
    .cand { box-shadow: none; border: 1.5px solid var(--nx-line); }
    .cand.on { border-color: var(--nx-primary); }
    .cand ion-icon { font-size: 22px; color: var(--nx-primary); flex: none; }
  `,
})
export class BillPayPage extends BillsScreen implements OnInit {
  private readonly bills = inject(BillsService);
  private readonly links = inject(PaymentLinkService);
  private readonly fileSvc = inject(FinanceFilesService);
  readonly id = input.required<string>();
  readonly payment = input<string>();
  readonly entry = input<string>();

  readonly methods = BILL_PAY_METHODS;
  readonly files = signal<File[]>([]);
  readonly chosen = signal<Transaction | null>(null);
  readonly method = signal<BillPayMethod>('upi');
  readonly source = signal<PaySource>(PAY_CASH);
  readonly error = signal<string | null>(null);
  readonly form = inject(NonNullableFormBuilder).group({ billAmount: '', amount: '', date: this.today, reference: '', notes: '' });
  private readonly v = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly view = computed(() => this.svc.view(this.id()));
  readonly title = computed(() => (this.view() ? billTitle(this.view()!.bill) : ''));
  readonly current = computed(() => (this.payment() ? this.svc.paymentsOf(this.id()).find((p) => p.id === this.payment()) : undefined));
  readonly entryRow = computed(() => {
    const t = this.view()?.bill.template_id;
    return this.entry() && t ? this.svc.entriesOf(t).find((e) => e.id === this.entry()) : undefined;
  });
  readonly candidates = computed(() => (this.view() ? this.bills.candidates(this.view()!.bill).slice(0, 3) : []));
  readonly total = computed(() => {
    const b = this.view()?.bill;
    return b?.amount_estimated && !this.current() ? (parseRupees(this.v().billAmount) ?? 0) : (b?.expected_amount ?? 0);
  });
  /** What this payment may be at most. */
  readonly pending = computed(() => {
    const v = this.view();
    return v ? Math.max(0, this.total() - v.paidAmount + (this.current()?.paid_amount ?? 0)) : 0;
  });
  readonly amount = computed(() => parseRupees(this.v().amount));
  readonly after = computed(() => {
    const a = this.amount();
    if (!a || a > this.pending()) return null;
    const left = this.pending() - a;
    return left ? `${formatInr(left)} will stay pending.` : 'The bill will be fully paid.';
  });

  constructor() {
    super();
    // A corrected amount clears the message about the old one.
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.error.set(null));
  }

  async ngOnInit(): Promise<void> {
    await this.open();
    const p = this.current();
    const v = this.view();
    if (!v) return;
    if (p) {
      this.form.patchValue({ amount: rupeesText(p.paid_amount), date: todayIso(new Date(p.paid_at)), reference: p.reference ?? '', notes: p.notes ?? '' });
      this.method.set(p.method ?? 'upi');
      this.source.set(this.links.sourceOf(p));
      return;
    }
    this.source.set(this.links.lastSource());
    this.method.set(v.bill.payment_method ?? (this.source() === PAY_CASH ? 'cash' : 'upi'));
    this.setMethod(this.method());
    this.form.patchValue({ billAmount: rupeesText(v.bill.expected_amount) });
    this.form.patchValue({ amount: rupeesText(this.entryRow()?.amount ?? pendingOf(v)) });
  }

  money(p: number): string {
    return formatInr(p);
  }
  full(): void {
    this.form.controls.amount.setValue(rupeesText(this.pending()));
  }
  choose(t: Transaction): void {
    this.chosen.set(this.chosen()?.id === t.id ? null : t);
    this.form.controls.amount.setValue(rupeesText(this.chosen()?.amount ?? this.pending()));
    if (this.chosen() && this.method() === 'cash') this.method.set(t.channel === 'upi' ? 'upi' : 'bank_transfer');
  }
  /** Cash and a bank account cannot both be right, so one follows the other. */
  setMethod(m: BillPayMethod): void {
    this.method.set(m);
    const account = this.source() !== PAY_CASH && this.source() !== PAY_NONE;
    if (m === 'cash' && account) this.source.set(PAY_CASH);
    else if (m !== 'cash' && this.source() === PAY_CASH) {
      const acc = this.links.options().find((o) => (m === 'credit_card' || m === 'debit_card' ? o.kind === 'card' : o.kind === 'bank'));
      if (acc) this.source.set(acc.id);
    }
  }
  setSource(s: PaySource): void {
    this.source.set(s);
    if (s === PAY_CASH) this.method.set('cash');
    else if (s !== PAY_NONE && this.method() === 'cash') this.method.set(this.links.isCard(s) ? 'credit_card' : 'upi');
  }

  async save(): Promise<void> {
    const v = this.view();
    const amount = this.amount();
    const p = this.current();
    const f = this.form.getRawValue();
    const estimate = !!v?.bill.amount_estimated && !p;
    this.error.set(
      estimate && !this.total() ? 'Enter the actual bill amount first.'
      : !amount ? 'Enter the amount paid.'
      : amount > this.pending() ? `Only ${formatInr(this.pending())} is pending on this bill.`
      : !f.date || f.date > this.today ? 'The payment date cannot be in the future.'
      : null,
    );
    if (this.error() || !v || !amount) return;
    let lost = false;
    const row = { amount, paidOn: f.date, method: this.method(), source: this.source(), reference: f.reference, notes: f.notes };
    const ok = await this.act(async () => {
      if (p) return this.svc.updatePayment(p, row);
      const saved = await this.svc.addPayment(v.bill.id, { ...row, transaction: this.chosen(), billAmount: estimate ? this.total() : null, dailyEntryId: this.entryRow()?.id ?? null });
      if (this.files().length) await this.fileSvc.attach('bill_payment', saved.id, this.files()).catch(() => (lost = true));
    });
    if (!ok) return;
    const now = this.view();
    await this.toast.show(lost ? 'Payment saved, but the receipt could not be uploaded. Open the payment to add it again.' : now?.status === 'paid' ? 'Bill fully paid' : `Payment saved. ${formatInr(now ? pendingOf(now) : 0)} pending.`, lost ? 'error' : 'success');
    await this.back(`/bills/${this.id()}`);
  }
}
