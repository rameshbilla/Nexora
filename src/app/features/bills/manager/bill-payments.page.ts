import { ChangeDetectionStrategy, Component, computed, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { BILL_PAY_METHODS, billTitle, monthOf, payMethodLabel } from '../../../shared/domain/bills-manager';
import { todayIso } from '../../../shared/domain/day-math';
import { BillPayMethod } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../../shared/ui/pipes';
import { BillsScreen, MonthPickComponent } from './bills-ui';
import { PaymentRow } from './bills-manager.service';

/** Payment history of every bill, by the month it was paid in. */
@Component({
  selector: 'nx-bill-payments',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, MonthPickComponent, InrPipe, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Payments" fallback="/bills" />
      <main class="nx-page">
        <div class="nx-chips"><button type="button" [class.on]="!all()" (click)="all.set(false)">Month</button><button type="button" [class.on]="all()" (click)="all.set(true)">All time</button></div>
        @if (!all()) { <nx-month-pick [(value)]="ym" /> }
        <div class="nx-chips" role="group" aria-label="Payment method">
          <button type="button" [class.on]="!method()" (click)="method.set(null)">All methods</button>
          @for (m of methods; track m.key) { <button type="button" [class.on]="method() === m.key" (click)="method.set(m.key)">{{ m.label }}</button> }
        </div>
        @if (!ready() && !svc.payments().length) {
          <nx-skeleton-list />
        } @else {
          @if (rows().length) { <section class="nx-hero"><span>{{ rows().length }} {{ rows().length === 1 ? 'payment' : 'payments' }}</span><b class="nx-amount big">{{ total() | inr }}</b></section> }
          <div class="nx-list">
            @for (r of rows().slice(0, limit()); track r.payment.id) {
              <a class="nx-row" [routerLink]="['/bills', r.view.bill.id]">
                <span [class]="'nx-tile ' + (cat(r)?.color ?? 'orange')" aria-hidden="true"><ion-icon [name]="cat(r)?.icon ?? 'receipt-outline'"></ion-icon></span>
                <span class="body"><span class="title">{{ title(r) }}</span><span class="sub">{{ r.payment.paid_at | longDate }}{{ r.payment.method ? ' · ' + label(r.payment.method) : '' }}</span>
                  @if (r.payment.reference) { <span class="sub">Ref {{ r.payment.reference }}</span> }</span>
                <span class="trail">{{ r.payment.paid_amount | inr }}</span>
              </a>
            } @empty { <nx-empty-state icon="cash-outline" title="No payments here" text="Payments you record on a bill appear here." /> }
          </div>
          @if (rows().length > limit()) { <button class="nx-btn outline" type="button" (click)="limit.set(limit() + 60)">Show more</button> }
        }
      </main>
    </ion-content>
  `,
  styles: `.big { display: block; font-size: 28px; }`,
})
export class BillPaymentsPage extends BillsScreen implements OnInit {
  readonly methods = BILL_PAY_METHODS;
  readonly ym = signal(monthOf(todayIso()));
  readonly all = signal(false);
  readonly method = signal<BillPayMethod | null>(null);
  readonly limit = signal(60);
  readonly rows = computed(() => this.svc.payments().filter((r) => (this.all() || monthOf(todayIso(new Date(r.payment.paid_at))) === this.ym()) && (!this.method() || r.payment.method === this.method())));
  readonly total = computed(() => this.rows().reduce((s, r) => s + r.payment.paid_amount, 0));
  readonly label = payMethodLabel;

  ngOnInit(): void {
    void this.open();
  }
  title(r: PaymentRow): string {
    return billTitle(r.view.bill);
  }
  cat(r: PaymentRow) {
    return this.svc.category(r.view.bill);
  }
}
