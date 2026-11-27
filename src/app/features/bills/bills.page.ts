import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { BILL_STATUS_LABEL } from '../../shared/domain/bill-status';
import { BILL_TYPES } from '../../shared/domain/catalog';
import { relativeDue } from '../../shared/domain/dates';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { BillFilter, BillsService } from './bills.service';

@Component({
  selector: 'nx-bills',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, InrPipe, ShortDatePipe, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Bills & Reminders" fallback="/tabs/calendar">
        <button class="nx-icon-btn" type="button" (click)="searching.set(!searching())" aria-label="Search bills"><ion-icon name="search-outline"></ion-icon></button>
        <a class="nx-icon-btn" routerLink="/finance/bills/new" aria-label="Add bill"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>

      <main class="nx-page">
        <div class="nx-segment" role="tablist" aria-label="Bill status">
          <button type="button" role="tab" [class.active]="filter() === 'upcoming'" (click)="filter.set('upcoming')">Upcoming ({{ svc.upcoming().length }})</button>
          <button type="button" role="tab" [class.active]="filter() === 'paid'" (click)="filter.set('paid')">Paid</button>
          <button type="button" role="tab" [class.active]="filter() === 'all'" (click)="filter.set('all')">All</button>
        </div>

        @if (searching()) {
          <div class="nx-field"><input type="search" placeholder="Search provider" [value]="term()" (input)="term.set($any($event.target).value)" aria-label="Search bills" /></div>
        }
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load(true)">Retry</button></nx-error-state> }

        @if (svc.loading()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          <div class="nx-list">
            @for (v of shown(); track v.bill.id) {
              <a class="nx-card bill" [routerLink]="['/finance/bills', v.bill.id]">
                <span class="icon" [class]="'icon ' + type(v.bill.bill_type).color"><ion-icon [name]="type(v.bill.bill_type).icon"></ion-icon></span>
                <span class="body">
                  <b>{{ type(v.bill.bill_type).label }}{{ v.bill.bill_type === 'internet' || v.bill.bill_type === 'mobile_postpaid' ? '' : ' Bill' }}</b>
                  <span class="prov">{{ v.bill.provider }}</span>
                  @if (v.status === 'paid') {
                    <span class="nx-pill ok">Paid</span>
                  } @else {
                    <span class="due" [class.red]="v.daysToDue <= 3">{{ due(v.bill.due_date) }}</span>
                  }
                  <span class="nx-amount amt">{{ v.bill.expected_amount | inr }}</span>
                </span>
                @if (v.status !== 'paid') {
                  @if (v.status === 'unconfirmed' || v.status === 'partially_paid') {
                    <span class="nx-pill warn">{{ label(v.status) }}</span>
                  } @else {
                    <span class="nx-btn sm pay">Pay Now</span>
                  }
                } @else {
                  <span class="nx-muted small">{{ v.bill.due_date | shortDate }}</span>
                }
              </a>
            } @empty {
              <nx-empty-state icon="receipt-outline" [title]="filter() === 'paid' ? 'No paid bills yet' : 'No bills to show'" text="Add electricity, internet, rent or card bills to get reminders.">
                <a class="nx-btn sm" routerLink="/finance/bills/new">Add a bill</a>
              </nx-empty-state>
            }
          </div>

          @if (filter() === 'upcoming' && svc.upcoming().length > 0) {
            <div class="nx-banner ok"><ion-icon name="checkmark-circle"></ion-icon><span>All other bills are up to date!</span></div>
            <svg class="cal-art" viewBox="0 0 160 110" aria-hidden="true">
              <path d="M18 104 c10-30 20-34 30-36 c-6 12-6 24-2 36z" fill="#3CB371" /><path d="M142 104 c-10-30-20-34-30-36 c6 12 6 24 2 36z" fill="#3CB371" />
              <rect x="42" y="18" width="76" height="80" rx="12" fill="#5B3FE4" /><rect x="42" y="34" width="76" height="64" rx="10" fill="#EAE5FF" />
              <rect x="56" y="10" width="8" height="18" rx="4" fill="#4527C9" /><rect x="96" y="10" width="8" height="18" rx="4" fill="#4527C9" />
              @for (r of [0,1,2]; track r) { @for (c of [0,1,2,3]; track c) { <rect [attr.x]="52 + c * 16" [attr.y]="44 + r * 16" width="10" height="10" rx="2" fill="#B4A5FF" /> } }
            </svg>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .bill { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
    .icon { font-size: 28px; flex: none; align-self: flex-start; margin-top: 2px; }
    .icon.amber { color: var(--nx-tile-amber); } .icon.blue { color: var(--nx-tile-blue); } .icon.violet { color: var(--nx-tile-violet); }
    .icon.teal { color: var(--nx-tile-teal); } .icon.orange { color: var(--nx-tile-orange); } .icon.green { color: var(--nx-tile-green); } .icon.red { color: var(--nx-tile-red); }
    .body { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .prov { font-size: 12.5px; color: var(--nx-muted); }
    .due { font-size: 12.5px; margin-top: 6px; }
    .due.red { color: var(--nx-danger); }
    .amt { font-size: 17px; }
    .pay { pointer-events: none; }
    .small { font-size: 12px; }
    .cal-art { width: 160px; margin: 0 auto; display: block; }
  `,
})
export class BillsPage implements OnInit {
  readonly svc = inject(BillsService);
  readonly filter = signal<BillFilter>('upcoming');
  readonly searching = signal(false);
  readonly term = signal('');
  readonly shown = computed(() => {
    const t = this.term().trim().toLowerCase();
    const list = this.svc.list(this.filter());
    return t ? list.filter((v) => v.bill.provider.toLowerCase().includes(t)) : list;
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  type(t: keyof typeof BILL_TYPES) {
    return BILL_TYPES[t];
  }
  due(iso: string) {
    return relativeDue(iso);
  }
  label(s: keyof typeof BILL_STATUS_LABEL) {
    return BILL_STATUS_LABEL[s];
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
