import { ChangeDetectionStrategy, Component, computed, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { isOverdue, monthOf } from '../../../shared/domain/bills-manager';
import { diffDays, todayIso } from '../../../shared/domain/day-math';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe } from '../../../shared/ui/pipes';
import { BillRowComponent, BillsScreen, MonthPickComponent } from './bills-ui';

@Component({
  selector: 'nx-bills-dashboard',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, BillRowComponent, MonthPickComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Bills" fallback="/tabs/home">
        <a class="nx-icon-btn" routerLink="/bills/calendar" aria-label="Bill calendar"><ion-icon name="calendar-outline"></ion-icon></a>
        <a class="nx-icon-btn" routerLink="/bills/new" aria-label="Add bill"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="open(true)">Retry</button></nx-error-state> }
        <nx-month-pick [(value)]="ym" />
        @if (!ready() && !(svc.views().length && svc.categories().length)) {
          <nx-skeleton-list [count]="5" />
        } @else {
          @let t = totals();
          <section class="nx-hero stack">
            <div class="top"><span>Total bills<b class="nx-amount big">{{ t.total | inr }}</b></span><span class="pct" aria-hidden="true">{{ t.pct }}%</span></div>
            <div class="bar" role="img" [attr.aria-label]="t.pct + '% of this month is paid'"><i [style.width.%]="t.pct"></i></div>
            <div class="top small"><span>Paid {{ t.paid | inr }}</span><span>Pending {{ t.pending | inr }}</span></div>
          </section>

          <div class="tiles">
            <a class="nx-card tile" routerLink="/bills/all" [queryParams]="{ month: ym(), status: 'paid' }"><span class="k ok"><i></i>Paid</span><b class="nx-amount">{{ t.paid | inr }}</b><small>{{ t.paidCount }} {{ t.paidCount === 1 ? 'bill' : 'bills' }}</small></a>
            <a class="nx-card tile" routerLink="/bills/all" [queryParams]="{ month: ym() }"><span class="k warn"><i></i>Pending</span><b class="nx-amount">{{ t.pending | inr }}</b><small>{{ t.pendingCount + t.overdueCount }} {{ t.pendingCount + t.overdueCount === 1 ? 'bill' : 'bills' }}</small></a>
            <a class="nx-card tile" routerLink="/bills/all" [queryParams]="{ month: ym(), status: 'overdue' }"><span class="k bad"><i></i>Overdue</span><b class="nx-amount">{{ t.overdue | inr }}</b><small>{{ t.overdueCount }} {{ t.overdueCount === 1 ? 'bill' : 'bills' }}</small></a>
          </div>

          <nav class="menu" aria-label="Bills sections">
            @for (m of menu; track m.link) {
              <a [routerLink]="m.link"><span [class]="'nx-tile ' + m.color" aria-hidden="true"><ion-icon [name]="m.icon"></ion-icon></span>{{ m.label }}</a>
            }
          </nav>

          @if (late().length) {
            <div class="nx-section-head"><h2>Overdue from earlier months</h2></div>
            <div class="nx-list">@for (v of late(); track v.bill.id) { <nx-bill-row [view]="v" /> }</div>
          }
          @if (svc.dailyTemplates().length) {
            <div class="nx-section-head"><h2>Daily items</h2></div>
            <div class="nx-list">
              @for (d of dailyItems(); track d.t.id) {
                <a class="nx-row" [routerLink]="['/bills/daily', d.t.id]">
                  <span [class]="'nx-tile ' + (d.cat?.color ?? 'teal')" aria-hidden="true"><ion-icon [name]="d.cat?.icon ?? 'basket-outline'"></ion-icon></span>
                  <span class="body"><span class="title">{{ d.t.name }}</span><span class="sub">{{ d.days }} {{ d.days === 1 ? 'day' : 'days' }} · {{ d.qty }} {{ d.t.unit }}</span></span>
                  <span class="trail">{{ d.amount | inr }}</span>
                </a>
              }
            </div>
          }

          <div class="nx-section-head"><h2>{{ current() ? 'Upcoming' : 'Bills of this month' }}</h2><a routerLink="/bills/all" [queryParams]="{ month: ym() }">See all</a></div>
          <div class="nx-list">
            @for (v of list(); track v.bill.id) { <nx-bill-row [view]="v" /> } @empty {
              @if (svc.views().length) {
                <p class="nx-muted small center">{{ current() ? 'Nothing due in the next 30 days.' : 'No bills in this month.' }}</p>
              } @else {
                <nx-empty-state icon="receipt-outline" title="No bills yet" text="Add electricity, rent, milk or any other bill to track it here."><a class="nx-btn sm" routerLink="/bills/new">Add a bill</a></nx-empty-state>
              }
            }
          </div>

          @if (cards()) {
            <a class="nx-card cards" routerLink="/finance/cards"><ion-icon name="card-outline"></ion-icon><span class="grow">{{ cards() }} unpaid card {{ cards() === 1 ? 'statement' : 'statements' }}<br /><small class="nx-muted">Kept under Cards, not in these totals: your card purchases are already counted.</small></span><ion-icon name="chevron-forward"></ion-icon></a>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .big { display: block; font-size: 30px; }
    .pct { font: 600 20px var(--nx-font-display); background: rgba(255, 255, 255, .18); border-radius: 14px; padding: 8px 12px; }
    .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .tile { display: flex; flex-direction: column; gap: 4px; padding: 12px 10px; text-decoration: none; color: inherit; }
    .tile b { font-size: clamp(11px, 3.6vw, 15px); white-space: nowrap; }
    .tile small { color: var(--nx-muted); font-size: 12px; }
    .k { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; }
    .k i { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
    .k.ok { color: var(--nx-success); } .k.warn { color: var(--nx-warning); } .k.bad { color: var(--nx-danger); }
    .menu { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px 6px; }
    .menu a { display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 12px; text-align: center; text-decoration: none; color: var(--nx-ink); }
    .cards { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; font-size: 14px; }
    .cards ion-icon { font-size: 20px; color: var(--nx-primary); flex: none; }
  `,
})
export class BillsDashboardPage extends BillsScreen implements OnInit {
  readonly ym = signal(monthOf(todayIso()));
  readonly menu = [
    { link: '/bills/all', label: 'All bills', icon: 'list-outline', color: 'blue' },
    { link: '/bills/recurring', label: 'Recurring', icon: 'repeat-outline', color: 'teal' },
    { link: '/bills/payments', label: 'Payments', icon: 'cash-outline', color: 'green' },
    { link: '/bills/analytics', label: 'Analytics', icon: 'bar-chart-outline', color: 'violet' },
    { link: '/bills/calendar', label: 'Calendar', icon: 'calendar-outline', color: 'red' },
    { link: '/bills/categories', label: 'Categories', icon: 'pricetags-outline', color: 'orange' },
    { link: '/bills/attachments', label: 'Files', icon: 'attach-outline', color: 'blue' },
    { link: '/bills/new', label: 'Add bill', icon: 'add-circle-outline', color: 'green' },
  ];
  readonly current = computed(() => this.ym() === monthOf(this.today));
  readonly totals = computed(() => this.svc.totals(this.ym()));
  /** This month: what is still to pay in the next 30 days. Other months: their bills. */
  readonly list = computed(() => {
    if (!this.current()) return this.svc.month(this.ym());
    const late = this.svc.month(this.ym()).filter(isOverdue);
    return [...late, ...this.svc.upcoming().filter((v) => diffDays(this.today, v.bill.due_date) <= 30)].slice(0, 10);
  });
  readonly late = computed(() => (this.current() ? this.svc.overdue().filter((v) => monthOf(v.bill.due_date) < this.ym()) : []));
  readonly dailyItems = computed(() =>
    this.svc.dailyTemplates().filter((t) => t.status !== 'stopped').map((t) => {
      const m = this.svc.monthsOf(t.id).find((x) => x.ym === this.ym());
      return { t, cat: this.svc.category(t), days: m?.days ?? 0, qty: m?.quantity ?? 0, amount: m?.amount ?? 0 };
    }),
  );
  readonly cards = computed(() => this.svc.cardViews().filter((v) => v.status !== 'paid' && v.status !== 'cancelled').length);

  ngOnInit(): void {
    void this.open();
  }
  override open(force = false): Promise<void> {
    return super.open(force);
  }
}
