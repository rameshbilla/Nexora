import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { paymentStatus, RecentPayment } from '../../shared/domain/portal';
import { DUE_STATE_LABEL } from '../../shared/domain/rentals';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { DUE_TONE, typeLabel } from '../rentals/rental-labels';
import { PaymentRowComponent } from './payment-row.component';
import { monthText } from './portal-text';
import { PortalService } from './portal.service';
import { ReceiptSheetComponent } from './receipt-sheet.component';

/** A tenant's rental: agreement, property, month-by-month rent and payments. Read only. */
@Component({
  selector: 'nx-portal-rent',
  imports: [IonContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe, PaymentRowComponent, ReceiptSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header title="My rent" fallback="/portal" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (view(); as v) {
          @if (svc.overview().rents.length > 1) {
            <div class="rn-chips" role="tablist" aria-label="Rentals">
              @for (r of svc.overview().rents; track r.ag.agreement.id) { <button type="button" role="tab" [class.on]="r === v" [attr.aria-selected]="r === v" (click)="picked.set(r.ag.agreement.id)">{{ r.place }}</button> }
            </div>
          }
          <section class="nx-hero pt-hero" aria-label="Balance">
            <div class="row"><span class="k">Rent to pay</span><span class="chip">{{ v.place }}</span></div>
            <div class="v">{{ v.pending | inr }}</div>
            <p class="s">{{ v.overdue > 0 ? (v.overdue | inr) + ' overdue' : v.pending > 0 ? 'Not overdue yet' : 'Nothing pending' }}@if (v.next) { · next {{ v.next.amount | inr }} on {{ v.next.date | shortDate }} }</p>
          </section>

          <section class="nx-card" aria-label="Agreement">
            <div class="nx-section-head"><h2>Agreement</h2><span [class]="'nx-pill ' + (v.ag.agreement.status === 'active' ? 'ok' : 'warn')">{{ v.ag.agreement.status === 'active' ? 'Active' : 'Ended' }}</span></div>
            <dl class="nx-kv wide">
              <dt>Property</dt><dd>{{ v.ag.property.name }} ({{ type(v.ag.property.type) }})</dd>
              <dt>Unit</dt><dd>{{ v.ag.unit.code }}@if (v.ag.unit.house_number) { · {{ v.ag.unit.house_number }} }@if (v.ag.unit.floor !== null) { · floor {{ v.ag.unit.floor }} }</dd>
              @if (v.ag.property.address) { <dt>Address</dt><dd>{{ v.ag.property.address }}</dd> }
              <dt>Rent</dt><dd>{{ v.rent | inr }} / {{ v.ag.agreement.billing_frequency === 'weekly' ? 'week' : 'month' }}</dd>
              @if (v.share !== null) { <dt>Your share</dt><dd>{{ v.share | inr }}</dd> }
              <dt>Started</dt><dd>{{ v.ag.agreement.start_date | shortDate }}</dd>
              <dt>Ends</dt><dd>{{ v.ag.agreement.ended_on ?? v.ag.agreement.end_date ? ((v.ag.agreement.ended_on ?? v.ag.agreement.end_date) | shortDate) : 'Open' }}</dd>
              <dt>Deposit</dt><dd>{{ v.ag.agreement.deposit_received | inr }} of {{ v.ag.agreement.deposit_amount | inr }}</dd>
              <dt>Grace days</dt><dd>{{ v.ag.agreement.grace_days }}</dd>
              <dt>Owner</dt><dd>{{ svc.customerOf(v.ag.agreement.id)?.owner?.name || '—' }}</dd>
            </dl>
            @if (v.ag.stay.tenants > 1) { <p class="nx-muted small">{{ v.ag.stay.tenants }} tenants share this agreement. Monthly amounts below are for the whole unit.</p> }
          </section>

          <div class="nx-section-head"><h2>Monthly rent</h2><a routerLink="/portal/statements">Statement</a></div>
          <div class="nx-list">
            @for (d of v.dues; track d.due.id) {
              <article class="nx-card month">
                <div class="r"><b>{{ month(d.due.period_start, d.due.period_end) }}</b><span [class]="'nx-pill ' + tone[d.state]">{{ label[d.state] }}</span></div>
                <dl class="nx-kv">
                  <dt>Due {{ d.due.due_date | shortDate }}</dt><dd>{{ d.total | inr }}</dd>
                  <dt>Paid</dt><dd class="nx-in">{{ d.paid | inr }}</dd>
                  @if (d.outstanding > 0) { <dt>Pending</dt><dd [class.nx-due]="d.state === 'overdue'">{{ d.outstanding | inr }}</dd> }
                  @if (d.due.late_fee) { <dt>Includes late fee</dt><dd>{{ d.due.late_fee | inr }}</dd> }
                </dl>
              </article>
            } @empty { <nx-empty-state icon="calendar-outline" title="No rent yet" text="Each month's rent appears here about 10 days before it is due." /> }
          </div>

          <div class="nx-section-head"><h2>Payments</h2></div>
          <div class="nx-list">
            @for (p of payments(); track p.row.id) { <nx-payment-row [payment]="p.row" [ref]="p.ref" (receipt)="sheet.set($event.id)" /> }
            @empty { <nx-empty-state icon="receipt-outline" title="No payments yet" /> }
          </div>
        } @else if (svc.loading()) { <nx-skeleton-list /> }
        @else if (!svc.error()) { <nx-empty-state icon="home-outline" title="No rental to show" /> }
      </main>
    </ion-content>
    @if (sheet(); as id) { <nx-receipt-sheet kind="rent" [paymentId]="id" (closed)="sheet.set(null)" /> }
  `,
  styles: `
    .small { font-size: 12.5px; margin: 10px 0 0; }
    .nx-card .nx-section-head { margin-bottom: 10px; }
    .month { display: flex; flex-direction: column; gap: 8px; padding: 13px 15px; }
    .r { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  `,
})
export class PortalRentPage {
  readonly svc = inject(PortalService);
  readonly id = input<string>();
  readonly picked = signal<string | null>(null);
  readonly sheet = signal<string | null>(null);
  readonly view = computed(() => {
    const id = this.picked() ?? this.id();
    const all = this.svc.overview().rents;
    return id ? all.find((r) => r.ag.agreement.id === id) : all[0];
  });
  readonly payments = computed(() => (this.view()?.ag.payments ?? []).map((p) => {
    const status = paymentStatus(p);
    return { ref: p.txn_reference, row: { kind: 'rent', id: p.id, title: 'Rent payment', date: p.payment_date, amount: p.amount, counts: status === 'paid', status } satisfies RecentPayment };
  }));
  readonly tone = DUE_TONE;
  readonly label = DUE_STATE_LABEL;
  readonly type = typeLabel;
  readonly month = monthText;
}
