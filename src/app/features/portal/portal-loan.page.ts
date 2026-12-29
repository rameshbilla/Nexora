import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { todayIso } from '../../shared/domain/day-math';
import { emiSchedule, METHOD_LABEL, SCHEDULE_LABEL } from '../../shared/domain/lending';
import { RecentPayment } from '../../shared/domain/portal';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { PaymentRowComponent } from './payment-row.component';
import { rateText } from './portal-text';
import { PortalService } from './portal.service';
import { ReceiptSheetComponent } from './receipt-sheet.component';

/** A borrower's loan: balance, terms, schedule and repayments. Read only. */
@Component({
  selector: 'nx-portal-loan',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe, PaymentRowComponent, ReceiptSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header title="My loan" fallback="/portal" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (view(); as v) {
          @let s = v.sum.state;
          @let r = v.loan.record;
          @if (svc.overview().loans.length > 1) {
            <div class="rn-chips" role="tablist" aria-label="Loans">
              @for (l of svc.overview().loans; track l.loan.record.id) { <button type="button" role="tab" [class.on]="l === v" [attr.aria-selected]="l === v" (click)="picked.set(l.loan.record.id)">{{ l.loan.record.principal | inr }} · {{ l.loan.record.start_date | shortDate }}</button> }
            </div>
          }
          <section class="nx-hero pt-hero" aria-label="Balance">
            <div class="row"><span class="k">Total pending</span><span class="chip">{{ v.sum.status === 'settled' ? 'Settled' : v.sum.overdueAmount > 0 ? 'Overdue' : 'Active' }}</span></div>
            <div class="v">{{ s.totalDue | inr }}</div>
            <div class="bar" role="img" [attr.aria-label]="v.progress + '% repaid'"><i [style.width.%]="v.progress"></i></div>
            <p class="s">{{ v.progress }}% of the principal repaid</p>
            <div class="split">
              <div><small>Outstanding principal</small><b>{{ s.principalOutstanding | inr }}</b></div>
              <div><small>Pending interest</small><b>{{ s.interestPending | inr }}</b></div>
            </div>
          </section>
          @if (v.sum.overdueAmount > 0) { <div class="nx-banner err"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ v.sum.overdueAmount | inr }} is overdue.</span></div> }

          <section class="nx-card" aria-label="Loan details">
            <div class="nx-section-head"><h2>Loan details</h2></div>
            <dl class="nx-kv wide">
              <dt>Loan number</dt><dd>{{ r.id.slice(0, 8).toUpperCase() }}</dd>
              <dt>Original amount</dt><dd>{{ r.principal | inr }}</dd>
              @if (s.disbursed !== r.principal) { <dt>Total given</dt><dd>{{ s.disbursed | inr }}</dd> }
              <dt>Interest rate</dt><dd>{{ rate(r) }}</dd>
              <dt>Interest type</dt><dd>{{ method[r.method] }}</dd>
              <dt>Repayment</dt><dd>{{ schedule[r.schedule] }}</dd>
              <dt>Given on</dt><dd>{{ r.start_date | shortDate }}</dd>
              @if (r.due_date) { <dt>Final date</dt><dd>{{ r.due_date | shortDate }}</dd> }
              @if (r.closed_on) { <dt>Settled on</dt><dd>{{ r.closed_on | shortDate }}</dd> }
              <dt>Principal repaid</dt><dd>{{ s.principalReceived | inr }}</dd>
              <dt>Interest paid</dt><dd>{{ s.interestReceived | inr }}</dd>
              @if (v.last) { <dt>Last payment</dt><dd>{{ v.last.amount | inr }} on {{ v.last.paid_on | shortDate }}</dd> }
              <dt>Lender</dt><dd>{{ svc.customerOf(r.id)?.owner?.name || '—' }}</dd>
            </dl>
            @for (c of v.loan.rates; track c.effective_date) { <p class="nx-muted small">Rate {{ c.rate_bps / 100 }}% from {{ c.effective_date | shortDate }}</p> }
          </section>

          <div class="nx-section-head"><h2>Repayment schedule</h2><a routerLink="/portal/statements">Statement</a></div>
          @if (emi().length) {
            <div class="nx-card tbl" role="table" aria-label="Repayment schedule">
              <div class="tr th" role="row"><span role="columnheader">Due</span><span role="columnheader">Instalment</span><span role="columnheader">Balance</span></div>
              @for (e of emi(); track e.no) { <div class="tr" role="row" [class.past]="e.due < today"><span role="cell">{{ e.no }}. {{ e.due | shortDate }}</span><span role="cell">{{ e.emi | inr }}</span><span role="cell">{{ e.balance | inr }}</span></div> }
            </div>
          } @else if (v.sum.nextDue && v.sum.status !== 'settled') {
            <div class="nx-row"><span class="nx-tile orange"><ion-icon name="calendar-outline"></ion-icon></span><span class="body"><span class="title">Next: {{ v.sum.nextDue | shortDate }}</span><span class="sub">{{ schedule[r.schedule] }}</span></span><span class="trail">{{ v.sum.nextAmount | inr }}</span></div>
          } @else { <p class="nx-muted small">{{ v.sum.status === 'settled' ? 'This loan is settled.' : 'No fixed repayment date.' }}</p> }

          <div class="nx-section-head"><h2>Payments</h2></div>
          <div class="nx-list">
            @for (p of payments(); track p.row.id) { <nx-payment-row [payment]="p.row" [ref]="p.ref" (receipt)="sheet.set($event.id)" /> }
            @empty { <nx-empty-state icon="receipt-outline" title="No payments yet" /> }
          </div>
        } @else if (svc.loading()) { <nx-skeleton-list /> }
        @else if (!svc.error()) { <nx-empty-state icon="cash-outline" title="No loan to show" /> }
      </main>
    </ion-content>
    @if (sheet(); as id) { <nx-receipt-sheet kind="loan" [paymentId]="id" (closed)="sheet.set(null)" /> }
  `,
  styles: `
    .small { font-size: 12.5px; margin: 6px 0 0; }
    .nx-card .nx-section-head { margin-bottom: 10px; }
    .nx-row { cursor: default; }
    .tbl { padding: 8px 14px; }
    .tr { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 8px; padding: 8px 0; font-size: 13px; font-variant-numeric: tabular-nums; }
    .tr + .tr { border-top: 1px solid var(--nx-line); }
    .tr span:not(:first-child) { text-align: right; }
    .th { color: var(--nx-muted); font-weight: 600; font-size: 12px; }
    .past { color: var(--nx-muted); }
  `,
})
export class PortalLoanPage {
  readonly svc = inject(PortalService);
  readonly id = input<string>();
  readonly picked = signal<string | null>(null);
  readonly sheet = signal<string | null>(null);
  readonly today = todayIso();
  readonly view = computed(() => {
    const id = this.picked() ?? this.id();
    const all = this.svc.overview().loans;
    return id ? all.find((l) => l.loan.record.id === id) : all[0];
  });
  readonly emi = computed(() => (this.view() ? emiSchedule(this.view()!.loan.record) : []));
  readonly payments = computed(() => (this.view()?.loan.payments ?? []).filter((p) => p.kind === 'payment').map((p) => ({
    ref: p.reference ?? '', row: { kind: 'loan', id: p.id, title: 'Repayment', date: p.paid_on, amount: p.amount, counts: true, status: 'paid' } satisfies RecentPayment,
  })));
  readonly rate = rateText;
  readonly method = METHOD_LABEL;
  readonly schedule = SCHEDULE_LABEL;
}
