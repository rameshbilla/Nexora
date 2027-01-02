import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { formatPhone } from '../../core/auth/identifier';
import { inviteStatus } from '../../shared/domain/customer-invite';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { CustomerFilter, customerTotals, filterCustomers, INVITE, rolesText, STATUS } from './customer-labels';
import { CustomerRow, CustomersService } from './customers.service';

/** Owner only: every tenant, borrower and chit member who has, or can get, a login. */
@Component({
  selector: 'nx-customers',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, AvatarComponent, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Customers" fallback="/tabs/profile">
        <a class="nx-icon-btn" routerLink="/customers/settings" aria-label="Reminder and receipt settings"><ion-icon name="settings-outline"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        <section class="totals" aria-label="Totals">
          @for (t of tiles(); track t.key) {
            <button type="button" class="nx-card" [class.on]="filter() === t.key" [attr.aria-pressed]="filter() === t.key" (click)="filter.set(t.key)"><b>{{ t.n }}</b><span>{{ t.label }}</span></button>
          }
        </section>
        <a class="nx-btn" routerLink="/customers/new"><ion-icon name="person-add-outline"></ion-icon> Add customer</a>
        @if (svc.customers().length) {
          <div class="rn-search"><label><ion-icon name="search-outline" aria-hidden="true"></ion-icon><input type="search" placeholder="Name, mobile, ID or username" aria-label="Search customers" [value]="q()" (input)="q.set($any($event.target).value)" /></label></div>
        }
        @if (svc.loading() && !svc.customers().length) { <nx-skeleton-list /> } @else {
          <div class="nx-list">
            @for (c of shown(); track c.id) {
              <a class="nx-row" [routerLink]="['/customers', c.id]">
                <nx-avatar [name]="c.full_name" [size]="42" />
                <span class="body"><span class="title">{{ c.full_name }}</span><span class="sub">{{ c.customer_code }} · {{ phone(c.mobile) }}</span><span class="sub">{{ roles(c.roles) }}</span></span>
                <span class="tags"><span [class]="'nx-pill ' + status[c.status].tone">{{ status[c.status].label }}</span>@if (c.status === 'invited') { <small>{{ invite(c) }}</small> }</span>
              </a>
            } @empty {
              @if (!svc.error()) {
                @if (svc.customers().length) { <nx-empty-state icon="search-outline" title="No match" text="Try another name or filter." /> }
                @else { <nx-empty-state icon="people-outline" title="No customers yet" text="Give your tenants and borrowers their own login. They see only their own rent, loan, chits, payments and receipts." /> }
              }
            }
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .totals { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .totals button { border: 1.5px solid transparent; padding: 12px 6px; text-align: center; color: inherit; font: inherit; cursor: pointer; }
    .totals button.on { border-color: var(--nx-primary); }
    .totals b { display: block; font: 700 20px var(--nx-font-display); }
    .totals span { font-size: 12px; color: var(--nx-muted); }
    .tags { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; }
    .tags small { font-size: 11px; color: var(--nx-muted); }
  `,
})
export class CustomersPage {
  readonly svc = inject(CustomersService);
  readonly q = signal('');
  readonly filter = signal<CustomerFilter>('all');
  readonly tiles = computed(() => {
    const t = customerTotals(this.svc.customers());
    return [
      { key: 'all', label: 'Total', n: t.total }, { key: 'active', label: 'Active', n: t.active }, { key: 'inactive', label: 'Inactive', n: t.inactive },
      { key: 'tenant', label: 'Tenants', n: t.tenants }, { key: 'borrower', label: 'Borrowers', n: t.borrowers }, ...(t.chit ? [{ key: 'chit', label: 'Chit', n: t.chit } as const] : []), { key: 'both', label: 'Combined', n: t.combined },
    ] satisfies { key: CustomerFilter; label: string; n: number }[];
  });
  readonly shown = computed(() => filterCustomers(this.svc.customers(), this.q(), this.filter()));
  readonly status = STATUS;
  readonly roles = rolesText;
  readonly phone = formatPhone;

  constructor() {
    void this.svc.load();
  }

  invite(c: CustomerRow): string {
    return INVITE[inviteStatus(c.invite)].label;
  }

  async refresh(ev: Event): Promise<void> {
    await this.svc.load();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
