import { ChangeDetectionStrategy, Component, computed, effect, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { BillFilters, billTotals, filterBills, monthEnd, monthOf, monthStart } from '../../../shared/domain/bills-manager';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe } from '../../../shared/ui/pipes';
import { BillRowComponent, BillsScreen, MonthPickComponent } from './bills-ui';

type Status = NonNullable<BillFilters['status']>;

@Component({
  selector: 'nx-bills-all',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, BillRowComponent, MonthPickComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="All bills" fallback="/bills">
        <a class="nx-icon-btn" routerLink="/bills/new" aria-label="Add bill"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e" /> }
        <div class="nx-field"><input type="search" placeholder="Search bills" aria-label="Search bills" [value]="text()" (input)="text.set($any($event.target).value)" /></div>
        <div class="nx-chips" role="group" aria-label="Period">
          <button type="button" [class.on]="period() === 'month'" (click)="period.set('month')">Month</button>
          <button type="button" [class.on]="period() === 'year'" (click)="period.set('year')">Year {{ ym().slice(0, 4) }}</button>
          <button type="button" [class.on]="period() === 'all'" (click)="period.set('all')">All time</button>
        </div>
        @if (period() !== 'all') { <nx-month-pick [(value)]="ym" /> }
        <div class="nx-chips" role="group" aria-label="Status">
          @for (s of statuses; track s.key) { <button type="button" [class.on]="state() === s.key" [attr.aria-pressed]="state() === s.key" (click)="state.set(s.key)">{{ s.label }}</button> }
        </div>
        <div class="nx-grid-2">
          <div class="nx-field"><select aria-label="Category" (change)="categoryId.set($any($event.target).value || null)"><option value="">All categories</option>
            @for (c of svc.categories(); track c.id) { <option [value]="c.id" [selected]="c.id === categoryId()">{{ c.name }}</option> }</select></div>
          <div class="nx-field"><select aria-label="Provider" (change)="provider.set($any($event.target).value || null)"><option value="">All providers</option>
            @for (p of svc.providers(); track p) { <option [value]="p" [selected]="p === provider()">{{ p }}</option> }</select></div>
        </div>
        @if (series()) { <div class="nx-banner info"><ion-icon name="repeat-outline"></ion-icon><span>Showing one recurring bill.</span><a class="link" routerLink="/bills/all" replaceUrl>Show all</a></div> }

        @if (!ready() && !svc.views().length) {
          <nx-skeleton-list [count]="5" />
        } @else {
          @if (shown().length) {
            <p class="nx-muted small">{{ shown().length }} {{ shown().length === 1 ? 'bill' : 'bills' }} · {{ totals().total | inr }} · paid {{ totals().paid | inr }} · pending {{ totals().pending | inr }}</p>
          }
          <div class="nx-list">
            @for (v of shown().slice(0, limit()); track v.bill.id) { <nx-bill-row [view]="v" /> } @empty {
              <nx-empty-state icon="receipt-outline" [title]="svc.views().length ? 'No bills match' : 'No bills yet'" [text]="svc.views().length ? 'Change the month or the filters above.' : 'Add your first bill to start.'">
                @if (svc.views().length) { <button class="nx-btn sm" type="button" (click)="clear()">Clear filters</button> } @else { <a class="nx-btn sm" routerLink="/bills/new">Add a bill</a> }
              </nx-empty-state>
            }
          </div>
          @if (shown().length > limit()) { <button class="nx-btn outline" type="button" (click)="limit.set(limit() + 60)">Show more</button> }
        }
      </main>
    </ion-content>
  `,
})
export class BillsAllPage extends BillsScreen implements OnInit {
  // From the address, e.g. a tile on the dashboard.
  readonly month = input<string>();
  readonly status = input<string>();
  readonly series = input<string>();

  readonly statuses: { key: Status | null; label: string }[] = [
    { key: null, label: 'All' }, { key: 'unpaid', label: 'Unpaid' }, { key: 'partially_paid', label: 'Partly paid' }, { key: 'paid', label: 'Paid' }, { key: 'overdue', label: 'Overdue' }, { key: 'cancelled', label: 'Cancelled' },
  ];
  readonly text = signal('');
  readonly period = signal<'month' | 'year' | 'all'>('month');
  readonly ym = signal(monthOf(this.today));
  readonly state = signal<Status | null>(null);
  readonly categoryId = signal<string | null>(null);
  readonly provider = signal<string | null>(null);
  readonly limit = signal(60);

  readonly shown = computed(() => {
    const p = this.period();
    const y = this.ym().slice(0, 4);
    const list = filterBills(this.svc.views(), {
      from: p === 'month' ? monthStart(this.ym()) : p === 'year' ? `${y}-01-01` : null,
      to: p === 'month' ? monthEnd(this.ym()) : p === 'year' ? `${y}-12-31` : null,
      categoryId: this.categoryId(), provider: this.provider(), status: this.state(), text: this.text(),
    }, this.svc.categories());
    const mine = this.series() ? list.filter((v) => v.bill.template_id === this.series()) : list;
    return p === 'month' ? mine : [...mine].reverse();
  });
  readonly totals = computed(() => billTotals(this.shown()));

  constructor() {
    super();
    effect(() => {
      if (this.month()) this.ym.set(this.month()!);
      if (this.series()) this.period.set('all');
      const s = this.statuses.find((x) => x.key === this.status());
      if (s) this.state.set(s.key);
    });
  }
  ngOnInit(): void {
    void this.open();
  }
  clear(): void {
    this.text.set('');
    this.period.set('all');
    this.state.set(null);
    this.categoryId.set(null);
    this.provider.set(null);
  }
}
