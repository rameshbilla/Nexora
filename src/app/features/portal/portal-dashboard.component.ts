import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { AmountComponent } from '../../shared/ui/amount.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { PaymentRowComponent } from './payment-row.component';
import { PortalService } from './portal.service';

/**
 * A customer's rent, loans and chits at a glance. Shown at the top of Home
 * and as the "My rent and loans" screen.
 */
@Component({
  selector: 'nx-portal-dashboard',
  imports: [RouterLink, IonIcon, AmountComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe, PaymentRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pt-stack' },
  template: `
    @let o = svc.overview();
    @if (svc.error(); as e) {
      <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state>
    }
    @if (!svc.loaded()) {
      @if (svc.loading()) { <nx-skeleton-list [count]="3" /> }
    } @else {
      @if (o.tenant && o.borrower) {
        <section class="pt-grid" aria-label="Summary">
          <a class="nx-card" routerLink="/portal/rent"><small>Pending rent</small><nx-amount [class.late]="o.overdueRent > 0" [class.due]="o.pendingRent > 0 && !o.overdueRent" [class.paid]="!o.pendingRent" [value]="o.pendingRent" /></a>
          <a class="nx-card" routerLink="/portal/loans"><small>Outstanding loan</small><nx-amount [value]="o.outstandingLoan" /></a>
          <a class="nx-card" routerLink="/portal/loans"><small>Pending interest</small><nx-amount [class.due]="o.pendingInterest > 0" [value]="o.pendingInterest" /></a>
          <a class="nx-card" routerLink="/portal/rent"><small>Next due</small><b>{{ o.upcoming[0]?.date | shortDate }}</b></a>
        </section>
      }

      @if (o.tenant) {
        @for (r of o.rents; track r.ag.agreement.id) {
          <a class="nx-hero pt-hero card" [routerLink]="['/portal/rent', r.ag.agreement.id]" [attr.aria-label]="'Rent for ' + r.place">
            <div class="row"><span class="k">{{ r.pending > 0 ? 'Rent to pay' : 'Rent' }} · {{ r.place }}</span>
              <span class="chip">{{ r.ag.agreement.status === 'ended' ? 'Ended' : r.overdue > 0 ? 'Overdue' : r.pending > 0 ? 'Due' : 'All paid' }}</span></div>
            <nx-amount class="v" [value]="r.pending" />
            @if (r.overdue > 0 && r.overdue !== r.pending) { <p class="s">{{ r.overdue | inr }} of it is overdue</p> }
            <div class="split">
              <div><small>Monthly rent</small><nx-amount [value]="r.rent" /></div>
              <div><small>Total paid</small><nx-amount [value]="r.paid" /></div>
              <div><small>Next due</small><b>{{ r.next ? (r.next.date | shortDate) : '—' }}</b></div>
              <div><small>Deposit paid</small><nx-amount [value]="r.ag.agreement.deposit_received" /></div>
            </div>
          </a>
        } @empty { <nx-empty-state icon="home-outline" title="No rental yet" text="Your rent appears here when your owner adds the agreement." /> }
      }

      @if (o.borrower) {
        @for (l of o.loans; track l.loan.record.id) {
          <a class="nx-hero pt-hero card" [routerLink]="['/portal/loans', l.loan.record.id]" aria-label="Loan">
            <div class="row"><span class="k">Outstanding principal</span><span class="chip">{{ l.sum.status === 'settled' ? 'Settled' : l.sum.overdueAmount > 0 ? 'Overdue' : 'Active' }}</span></div>
            <nx-amount class="v" [value]="l.sum.state.principalOutstanding" />
            <div class="bar" role="img" [attr.aria-label]="l.progress + '% repaid'"><i [style.width.%]="l.progress"></i></div>
            <p class="s">{{ l.progress }}% of {{ l.sum.state.disbursed | inr }} repaid</p>
            <div class="split">
              <div><small>Pending interest</small><nx-amount [value]="l.sum.state.interestPending" /></div>
              <div><small>Total pending</small><nx-amount [value]="l.sum.state.totalDue" /></div>
              <div><small>Next due</small><b>{{ l.sum.nextDue ? (l.sum.nextDue | shortDate) : '—' }}</b></div>
              <div><small>Last payment</small><nx-amount [value]="l.last?.amount" /></div>
            </div>
          </a>
        } @empty { <nx-empty-state icon="cash-outline" title="No loan yet" text="Your loan appears here when your lender links it." /> }
      }

      @if (o.chitMember) {
        @for (v of o.chits; track v.chit.member.id) {
          <a class="nx-hero pt-hero card" [routerLink]="['/portal/chits', v.chit.group.id]" [attr.aria-label]="'Chit group ' + v.chit.group.name">
            <div class="row"><span class="k">{{ v.pending > 0 ? 'Chit to pay' : 'Chit' }} · {{ v.chit.group.name }}</span><span class="chip">{{ v.chit.group.status === 'completed' ? 'Completed' : v.chit.group.status === 'cancelled' ? 'Cancelled' : v.overdue > 0 ? 'Overdue' : v.pending > 0 ? 'Due' : 'All paid' }}</span></div>
            <nx-amount class="v" [value]="v.pending" />
            <div class="bar" role="img" [attr.aria-label]="v.paidCount + ' of ' + v.chit.group.months + ' instalments paid'"><i [style.width.%]="(v.paidCount / v.chit.group.months) * 100"></i></div>
            <p class="s">{{ v.paidCount }} of {{ v.chit.group.months }} instalments paid</p>
            <div class="split">
              <div><small>Chit value</small><nx-amount [value]="v.chit.group.chit_value" /></div>
              <div><small>Total paid</small><nx-amount [value]="v.totalPaid" /></div>
              <div><small>Next due</small><b>{{ v.next ? (v.next.date | shortDate) : '—' }}</b></div>
              <div><small>Next lifting</small><b>{{ v.nextLifting ? (v.nextLifting.auction_date | shortDate) : '—' }}</b></div>
            </div>
          </a>
        } @empty { <nx-empty-state icon="people-outline" title="No chit group yet" text="Your chit group appears here when it starts." /> }
        <a class="nx-btn outline" routerLink="/portal/chits"><ion-icon name="people-outline" aria-hidden="true"></ion-icon> My chit groups and requests</a>
      }

      <nav class="pt-acts" aria-label="My account">
        <a routerLink="/portal/receipts"><ion-icon name="receipt-outline" aria-hidden="true"></ion-icon>Payments & receipts</a>
        @if (o.tenant || o.borrower) { <a routerLink="/portal/statements"><ion-icon name="document-text-outline" aria-hidden="true"></ion-icon>Download statement</a> }
        <a routerLink="/notifications"><ion-icon name="notifications-outline" aria-hidden="true"></ion-icon>Notifi&shy;cations</a>
        <a routerLink="/portal/settings"><ion-icon name="settings-outline" aria-hidden="true"></ion-icon>Reminders & contact</a>
      </nav>

      @if (o.upcoming.length) {
        <section class="pt-stack2" aria-label="Upcoming payments">
          <div class="nx-section-head"><h2>Upcoming payments</h2></div>
          <div class="nx-list">
            @for (u of o.upcoming.slice(0, 4); track u.link + u.date) {
              <a class="nx-row" [routerLink]="u.link">
                <span class="nx-tile orange"><ion-icon name="calendar-outline" aria-hidden="true"></ion-icon></span>
                <span class="body"><span class="title">{{ u.title }}</span><span class="sub">Due {{ u.date | shortDate }}</span></span>
                <span class="trail">{{ u.amount | inr }}</span>
              </a>
            }
          </div>
        </section>
      }

      <section class="pt-stack2" aria-label="Recent payments">
        <div class="nx-section-head"><h2>Recent payments</h2>@if (o.recent.length) { <a routerLink="/portal/receipts">See all</a> }</div>
        <div class="nx-list">
          @for (p of recent(); track p.id) { <nx-payment-row [payment]="p" (receipt)="open($event)" /> }
          @empty { <nx-empty-state icon="receipt-outline" title="No payments yet" text="Payments appear here once they are recorded." /> }
        </div>
      </section>
    }
  `,
  styles: `
    :host { min-width: 0; }
    .card { display: block; color: #fff; text-decoration: none; }
    .pt-stack2 { display: flex; flex-direction: column; gap: 10px; }
  `,
})
export class PortalDashboardComponent {
  readonly svc = inject(PortalService);
  private readonly router = inject(Router);
  /** With several roles, a few of each, so one kind does not hide the others. */
  readonly recent = computed(() => {
    const all = this.svc.overview().recent;
    const kinds = (['rent', 'loan', 'chit'] as const).map((k) => all.filter((p) => p.kind === k)).filter((l) => l.length);
    return kinds.length > 1 ? kinds.flatMap((l) => l.slice(0, 2)).sort((a, b) => b.date.localeCompare(a.date)) : all.slice(0, 4);
  });

  open(p: { kind: string; id: string }): void {
    void this.router.navigate(['/portal/receipts'], { queryParams: { kind: p.kind, open: p.id } });
  }
}
