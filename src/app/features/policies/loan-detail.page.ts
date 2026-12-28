import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { LOAN_TYPES } from '../../shared/domain/catalog';
import { relativeDue, shortDate } from '../../shared/domain/dates';
import { EmiRow, installmentsElapsed, loanBreakup, prepaymentEffect } from '../../shared/domain/loan-math';
import { parseRupees } from '../../shared/domain/money';
import { maskNumber } from '../../shared/domain/policy-schedule';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../shared/ui/pipes';
import { FinanceService } from '../finance/finance.service';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { LoanSplitComponent } from './loan-split.component';
import { PoliciesService } from './policies.service';

@Component({
  selector: 'nx-loan-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, LongDatePipe, TxnIconComponent, LoanSplitComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Loan" fallback="/finance/policies">
        @if (loan()) { <a class="nx-icon-btn" [routerLink]="['/finance/loans', id(), 'edit']" aria-label="Edit loan"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (loan(); as l) {
          <section class="nx-hero head">
            <span>{{ meta().label }} · {{ l.lender }} · {{ mask(l.account_last4) }}</span>
            <span class="nx-amount big">{{ l.outstanding | inr }}</span>
            <span class="small">Outstanding of {{ l.principal | inr }}</span>
            <div class="track" role="progressbar" [attr.aria-valuenow]="info().paidPct" aria-valuemin="0" aria-valuemax="100" aria-label="Loan repaid"><span [style.width.%]="info().paidPct"></span></div>
            <span class="small">{{ info().paidPct }}% repaid</span>
          </section>

          <section class="nx-card emi" aria-label="EMI status">
            <div class="grid">
              <div><span>EMIs due so far</span><b>{{ elapsed() }} of {{ l.tenure_months }}</b></div>
              <div><span>EMIs left</span><b>{{ info().remaining }}</b></div>
              <div><span>Recorded as paid</span><b>{{ payments().length ? payments().length : '—' }}</b></div>
              <div><span>Missed / not recorded</span><b [class.nx-out]="missed() > 0">{{ payments().length ? missed() : '—' }}</b></div>
              <div><span>Next EMI</span><b>{{ info().next ? (info().next | longDate) : 'Loan complete' }}</b>@if (info().next) { <small>{{ due(info().next!) }}</small> }</div>
              <div><span>EMI</span><b>{{ l.emi_amount | inr }}</b></div>
            </div>
          </section>

          <dl class="nx-card nx-kv">
            <dt>Account</dt><dd>{{ mask(l.account_last4) }}</dd>
            <dt>Interest</dt><dd>{{ l.interest_rate_bps / 100 }}% p.a.</dd>
            <dt>Started</dt><dd>{{ l.start_date | longDate }}</dd>
            <dt>EMI day</dt><dd>{{ l.emi_day }} of each month</dd>
          </dl>

          <nx-loan-split [loan]="l" />

          @if (siblings().length) {
            <section class="nx-card family" aria-label="Other loans from this lender">
              <h2>{{ l.lender }}: {{ siblings().length + 1 }} loans</h2>
              <p class="nx-muted small">Total EMIs {{ groupEmi() | inr }} per month.</p>
              @for (o of siblings(); track o.id) {
                <a class="sib" [routerLink]="['/finance/loans', o.id]"><span>{{ ltype(o.loan_type) }}</span><span class="nx-muted">EMI {{ o.emi_amount | inr }}</span><ion-icon name="chevron-forward"></ion-icon></a>
              }
            </section>
          }

          <section class="nx-card emis" aria-label="EMI deduction status">
            <h2><ion-icon name="calendar-outline"></ion-icon> EMI deduction status</h2>
            <div class="tally">
              <span class="t ok"><ion-icon name="checkmark-circle"></ion-icon><b>{{ tally().paid }}</b> Paid</span>
              <span class="t bad"><ion-icon name="alert-circle"></ion-icon><b>{{ tally().unpaid }}</b> Not paid</span>
              <span class="t up"><ion-icon name="time-outline"></ion-icon><b>{{ tally().upcoming }}</b> Upcoming</span>
            </div>
            <ul>
              @for (e of shownEmis(); track e.no) {
                <li [class]="e.state" [class.manual]="e.manual">
                  <span class="ic" aria-hidden="true"><ion-icon [name]="emiIcon(e)"></ion-icon></span>
                  <span class="body">
                    <b>EMI {{ e.no }} · {{ e.date | longDate }}</b>
                    <span class="s">{{ emiStatus(e) }}</span>
                  </span>
                  <span class="act">
                    <span class="amt">{{ (e.paidAmount ?? e.amount) | inr }}</span>
                    @if (e.state === 'deducted') {
                      <button type="button" class="tg off" (click)="mark(e, false)" [disabled]="busy()">Mark not paid</button>
                    } @else {
                      <button type="button" class="tg on" (click)="mark(e, true)" [disabled]="busy()">Mark paid</button>
                    }
                    @if (e.manual) { <button type="button" class="auto" (click)="mark(e, null)" [disabled]="busy()">Use bank SMS</button> }
                  </span>
                </li>
              }
            </ul>
            @if (allEmis().length > shownEmis().length) {
              <button type="button" class="more" (click)="showAll.set(true)">Show all {{ allEmis().length }} EMIs</button>
            } @else if (showAll() && allEmis().length > 12) {
              <button type="button" class="more" (click)="showAll.set(false)">Show recent only</button>
            }
            @if (hasOverdue()) {
              <p class="nx-muted small">Paid but shown as not paid? Tap "Mark paid". To catch it automatically next time, add the loan account number (Edit), or open the debit in Finance and choose this loan under "Paid for".</p>
            }
          </section>

          @if (breakup(); as b) {
            <section class="nx-card calc" aria-label="Principal and interest">
              <h2><ion-icon name="calculator-outline"></ion-icon> Principal &amp; interest</h2>
              <p class="nx-muted small">From the EMI schedule after {{ b.paidEmis }} of {{ l.tenure_months }} EMIs.</p>
              <div class="split" role="img" [attr.aria-label]="'Principal ' + pctP() + ' percent of paid amount'">
                <i class="p" [style.width.%]="pctP()"></i><i class="i" [style.width.%]="100 - pctP()"></i>
              </div>
              <div class="kv4">
                <div><span><i class="dot p"></i>Principal paid</span><b>{{ b.principalPaid | inr }}</b></div>
                <div><span><i class="dot i"></i>Interest paid</span><b>{{ b.interestPaid | inr }}</b></div>
                <div><span>Balance (est.)</span><b>{{ b.balance | inr }}</b></div>
                <div><span>Interest still to pay</span><b class="nx-out">{{ b.interestLeft | inr }}</b></div>
              </div>

              <h3>Prepayment calculator</h3>
              <div class="pre">
                <label for="ld-pre">Pay extra now (₹)</label>
                <input id="ld-pre" inputmode="decimal" placeholder="1,00,000" [value]="prepay()" (input)="prepay.set($any($event.target).value)" />
              </div>
              @if (prepayEffect(); as e) {
                @if (e.monthsSaved > 0) {
                  <p class="save">Saves <b>{{ e.interestSaved | inr }}</b> interest and finishes <b>{{ monthsText(e.monthsSaved) }}</b> earlier (same EMI).</p>
                } @else {
                  <p class="nx-muted small">That amount is too small to shorten the loan.</p>
                }
              }
            </section>
          }

          <div class="nx-section-head"><h2>{{ meta().label }} transactions</h2><span class="nx-muted total">{{ paidTotal() | inr }} paid</span></div>
          @if (l.account_last4 || l.account_number) {
            <p class="nx-muted byacct">Every debit and credit that mentions loan account {{ mask(l.account_last4 ?? l.account_number?.slice(-4) ?? null) }} is shown here automatically.</p>
          } @else {
            <p class="nx-muted byacct">Add the loan account number (Edit) to collect all its transactions here automatically.</p>
          }
          <div class="nx-list">
            @for (t of txns(); track t.id) {
              <div class="nx-row">
                <nx-txn-icon [photo]="photos.photoOf('transaction', t.id)" [bank]="fin.describe(t).bank" [icon]="t.direction === 'credit' ? 'arrow-down' : 'arrow-up'" [color]="t.direction === 'credit' ? 'green' : 'red'" [direction]="t.direction" />
                <a class="body" [routerLink]="['/finance/transactions', t.id]"><span class="title">{{ fin.describe(t).label }}</span><span class="sub">{{ date(t.txn_at) }}{{ t.direction === 'credit' ? ' · Credit' : '' }}</span></a>
                <span class="trail"><b class="nx-amount" [class.nx-out]="t.direction === 'debit'" [class.nx-in]="t.direction === 'credit'">{{ t.direction === 'credit' ? '+' : '−' }}{{ t.amount | inr }}</b><button class="unlink" type="button" (click)="unlink(t.id)">Remove</button></span>
              </div>
            } @empty {
              <nx-empty-state icon="receipt-outline" title="No transactions for this loan yet" text="EMIs and other debits or credits for this loan account appear here." />
            }
          </div>

          @if (suggestions().length) {
            <section class="nx-card sugg" aria-label="Possible EMI payments">
              <div class="sh"><h2>Possible EMI payments</h2>
                @if (suggestions().length > 1) { <button class="nx-btn sm" type="button" (click)="linkAll()" [disabled]="busy()">Add all {{ suggestions().length }}</button> }</div>
              @for (c of suggestions(); track c.transaction.id) {
                <div class="cand">
                  <span class="body"><b>{{ fin.describe(c.transaction).label }}</b><small class="nx-muted">{{ date(c.transaction.txn_at) }} · {{ c.reasons.join(', ') }}</small></span>
                  <b class="nx-amount">{{ c.transaction.amount | inr }}</b>
                  <button class="nx-btn sm outline" type="button" (click)="link(c.transaction.id)" [disabled]="busy()">Add</button>
                </div>
              }
            </section>
          }

          @if (confirmDelete()) {
            <div class="nx-card" role="alertdialog"><p>Delete this loan and its EMI reminders? Linked payments stay in your transactions.</p>
              <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()">Delete</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div></div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete loan</button>
          }
        } @else {
          <nx-empty-state icon="home-outline" title="Loan not found" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; gap: 4px; }
    .big { font-size: 30px; margin-top: 6px; }
    .small { font-size: 12.5px; opacity: .85; }
    .track { height: 8px; border-radius: 999px; background: rgba(255,255,255,.25); margin-top: 12px; overflow: hidden; }
    .track span { display: block; height: 100%; background: #3cf0a0; border-radius: inherit; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .grid div { background: var(--nx-surface-2); border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .grid span { font-size: 11px; color: var(--nx-muted); }
    .grid b { font-size: 14px; font-variant-numeric: tabular-nums; }
    .grid small { font-size: 11px; color: var(--nx-muted); }
    .total { font-size: 13px; }
    .nx-row .body { text-decoration: none; color: inherit; }
    .trail { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
    .family h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .family .small { font-size: 12px; margin: 2px 0 8px; }
    .sib { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 9px 0; border-top: 1px solid var(--nx-line); color: var(--nx-ink); text-decoration: none; font-size: 14px; }
    .sib span:first-child { flex: 1; font-weight: 500; }
    .emis h2 { font: 600 15px var(--nx-font-display); margin: 0 0 10px; display: flex; gap: 6px; align-items: center; }
    .tally { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 8px; }
    .tally .t { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 8px 4px; border-radius: 12px; font-size: 11.5px; }
    .tally .t ion-icon { font-size: 18px; } .tally .t b { font: 700 16px var(--nx-font-display); }
    .tally .ok { background: color-mix(in srgb, var(--nx-success) 12%, transparent); color: var(--nx-success); }
    .tally .bad { background: color-mix(in srgb, var(--nx-danger) 12%, transparent); color: var(--nx-danger); }
    .tally .up { background: color-mix(in srgb, var(--nx-warning) 14%, transparent); color: var(--nx-warning); }
    .emis ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .emis li { display: flex; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--nx-line); font-size: 13px; }
    .emis li:last-child { border-bottom: 0; }
    .emis .ic { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-size: 20px; flex: none; }
    .emis li.deducted .ic { background: color-mix(in srgb, var(--nx-success) 14%, transparent); color: var(--nx-success); }
    .emis li.deducted.manual .ic { background: var(--nx-primary-soft); color: var(--nx-primary); }
    .emis li.overdue .ic { background: color-mix(in srgb, var(--nx-danger) 14%, transparent); color: var(--nx-danger); }
    .emis li.due .ic, .emis li.upcoming .ic { background: color-mix(in srgb, var(--nx-warning) 16%, transparent); color: var(--nx-warning); }
    .emis .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .emis .s { font-size: 12px; font-weight: 600; }
    .emis li.deducted .s { color: var(--nx-success); } .emis li.deducted.manual .s { color: var(--nx-primary); }
    .emis li.overdue .s { color: var(--nx-danger); } .emis li.due .s, .emis li.upcoming .s { color: var(--nx-warning); }
    .emis .act { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; }
    .emis .amt { font-weight: 600; font-variant-numeric: tabular-nums; }
    .emis .tg { border-radius: 999px; padding: 4px 10px; font: 600 11.5px var(--nx-font-body); cursor: pointer; border: 1.5px solid; background: none; }
    .emis .tg.on { border-color: var(--nx-success); color: var(--nx-success); }
    .emis .tg.off { border-color: var(--nx-line); color: var(--nx-muted); }
    .emis .auto { background: none; border: 0; padding: 0; color: var(--nx-muted); font-size: 11px; text-decoration: underline; cursor: pointer; }
    .emis .more { display: block; margin: 10px auto 0; background: none; border: 0; color: var(--nx-primary); font: 600 13px var(--nx-font-body); cursor: pointer; }
    .emis .small { font-size: 12px; margin: 8px 0 0; }
    .calc h2 { font: 600 15px var(--nx-font-display); margin: 0; display: flex; gap: 6px; align-items: center; }
    .calc h3 { font: 600 14px var(--nx-font-display); margin: 14px 0 6px; }
    .calc .small { font-size: 12px; margin: 2px 0 8px; }
    .split { display: flex; height: 10px; border-radius: 999px; overflow: hidden; background: var(--nx-surface-2); }
    .split .p, .dot.p { background: var(--nx-primary); } .split .i, .dot.i { background: var(--nx-warning); }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; }
    .kv4 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
    .kv4 div { display: flex; flex-direction: column; gap: 2px; }
    .kv4 span { font-size: 12px; color: var(--nx-muted); }
    .pre { display: flex; gap: 8px; align-items: center; }
    .pre label { font-size: 13px; color: var(--nx-muted); flex: none; }
    .pre input { flex: 1; min-width: 0; border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); }
    .save { margin: 8px 0 0; font-size: 13.5px; color: var(--nx-success); }
    .byacct { font-size: 12px; margin: -4px 2px 8px; }
    .unlink { background: none; border: 0; padding: 0; color: var(--nx-muted); font: 12px var(--nx-font-body); cursor: pointer; text-decoration: underline; }
    .sugg { display: flex; flex-direction: column; gap: 10px; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 40%, transparent); }
    .sh { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .cand { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; }
    .cand .body { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 13.5px; }
    .cand small { font-size: 11.5px; }
  `,
})
export class LoanDetailPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(PoliciesService);
  readonly fin = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly loan = computed(() => this.svc.loans().find((l) => l.id === this.id()));
  readonly meta = computed(() => LOAN_TYPES[this.loan()?.loan_type ?? 'other']);
  readonly info = computed(() => (this.loan() ? this.svc.loanInfo(this.loan()!) : { next: null, remaining: 0, paidPct: 0 }));
  readonly elapsed = computed(() => (this.loan() ? installmentsElapsed(this.loan()!) : 0));
  /** All debits and credits for this loan (linked or matched by account number). */
  readonly txns = computed(() => this.svc.loanTransactions(this.id()));
  readonly payments = computed(() => this.txns().filter((t) => t.direction === 'debit'));
  readonly paidTotal = computed(() => this.payments().reduce((s, t) => s + t.amount, 0));
  readonly missed = computed(() => Math.max(0, this.elapsed() - this.payments().length));
  readonly suggestions = computed(() => (this.loan() ? this.svc.loanSuggestions(this.loan()!) : []));
  readonly confirmDelete = signal(false);
  readonly siblings = computed(() => (this.loan() ? this.svc.sameLender(this.loan()!) : []));
  readonly groupEmi = computed(() => (this.loan()?.emi_amount ?? 0) + this.siblings().reduce((s, o) => s + o.emi_amount, 0));
  ltype(t: keyof typeof LOAN_TYPES) {
    return LOAN_TYPES[t].label;
  }
  /** Every EMI from the first up to the next one (newest first). */
  readonly allEmis = computed(() => (this.loan() ? this.svc.emiRows(this.loan()!, Number.MAX_SAFE_INTEGER) : []));
  readonly showAll = signal(false);
  readonly shownEmis = computed(() => (this.showAll() ? this.allEmis() : this.allEmis().slice(0, 12)));
  readonly emiRows = this.allEmis;
  readonly hasOverdue = computed(() => this.allEmis().some((e) => e.state === 'overdue'));
  readonly tally = computed(() => {
    const r = this.allEmis();
    return {
      paid: r.filter((e) => e.state === 'deducted').length,
      unpaid: r.filter((e) => e.state === 'overdue' || e.state === 'due').length,
      upcoming: r.filter((e) => e.state === 'upcoming').length,
    };
  });

  emiIcon(e: EmiRow): string {
    if (e.state === 'deducted') return e.manual ? 'checkmark-done-circle' : 'checkmark-circle';
    if (e.state === 'overdue') return 'alert-circle';
    if (e.state === 'due') return 'time';
    return 'time-outline';
  }

  emiStatus(e: EmiRow): string {
    const d = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    if (e.state === 'deducted') return e.manual ? 'Paid (marked by you)' : `Deducted on ${d(e.paidOn!)}`;
    if (e.state === 'overdue') return e.manual ? 'Not paid (marked by you)' : 'Not paid';
    if (e.state === 'due') return 'Due today';
    return 'Upcoming';
  }

  async mark(e: EmiRow, paid: boolean | null): Promise<void> {
    const l = this.loan();
    if (!l) return;
    await this.run(() => this.svc.setEmiPaid(l, e, paid), paid === null ? `EMI ${e.no}: using bank SMS` : paid ? `EMI ${e.no} marked paid` : `EMI ${e.no} marked not paid`);
  }
  /** Principal / interest split by the EMI schedule. */
  readonly breakup = computed(() => {
    const l = this.loan();
    if (!l || l.principal <= 0 || l.emi_amount <= 0) return null;
    return loanBreakup(l.principal, l.interest_rate_bps, l.emi_amount, l.tenure_months, this.elapsed());
  });
  readonly pctP = computed(() => {
    const b = this.breakup();
    const paid = b ? b.principalPaid + b.interestPaid : 0;
    return paid > 0 ? Math.round((b!.principalPaid / paid) * 100) : 0;
  });
  readonly prepay = signal('');
  readonly prepayEffect = computed(() => {
    const l = this.loan();
    const b = this.breakup();
    const amt = parseRupees(this.prepay());
    if (!l || !b || !amt || amt <= 0) return null;
    return prepaymentEffect(b.balance, l.interest_rate_bps, l.emi_amount, Math.min(amt, b.balance));
  });

  monthsText(m: number) {
    const y = Math.floor(m / 12);
    const r = m % 12;
    return [y ? `${y} year${y === 1 ? '' : 's'}` : '', r ? `${r} month${r === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ');
  }
  readonly busy = signal(false);

  ngOnInit(): void {
    void this.svc.load();
  }

  mask(v: string | null) {
    return maskNumber(v);
  }

  due(iso: string) {
    return relativeDue(iso);
  }

  date(iso: string) {
    return `${shortDate(iso)} ${new Date(iso).getFullYear()}`;
  }

  private async run(fn: () => Promise<unknown>, done: string) {
    this.busy.set(true);
    try {
      await fn();
      await this.toast.show(done, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  link(txnId: string) {
    return this.run(() => this.svc.linkPayment(txnId, { loanId: this.id() }), 'Payment added to this loan');
  }

  linkAll() {
    const ids = this.suggestions().map((c) => c.transaction.id);
    return this.run(async () => {
      for (const id of ids) await this.svc.linkPayment(id, { loanId: this.id() });
    }, `${ids.length} payments added`);
  }

  unlink(txnId: string) {
    return this.run(() => this.svc.unlinkPayment(txnId), 'Removed from this loan');
  }

  async remove() {
    try {
      await this.svc.removeLoan(this.id());
      await this.toast.show('Loan deleted', 'success');
      await this.nav.navigateBack('/finance/policies');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
