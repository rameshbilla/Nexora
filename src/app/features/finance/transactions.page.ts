import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonFab, IonFabButton, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { monthLabel, shortDate } from '../../shared/domain/dates';
import { Transaction } from '../../shared/models/domain';
import { BarChartComponent } from '../../shared/ui/bar-chart.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-transactions',
  imports: [IonContent, IonIcon, IonFab, IonFabButton, IonRefresher, IonRefresherContent, RouterLink, InrPipe, BarChartComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <header class="nx-header">
        <h1 class="nx-title">Transactions</h1>
        <div class="actions">
          <button class="nx-icon-btn" type="button" (click)="searching.set(!searching())" aria-label="Search transactions"><ion-icon name="search-outline"></ion-icon></button>
          <a class="nx-icon-btn" routerLink="/finance/accounts" aria-label="Bank accounts"><ion-icon name="calendar-outline"></ion-icon></a>
        </div>
      </header>

      <main class="nx-page">
        <section class="nx-hero">
          <div class="month">
            <button type="button" (click)="svc.shiftMonth(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
            <span class="pill">{{ isThisMonth() ? 'This Month' : label() }} <ion-icon name="chevron-down"></ion-icon></span>
            <button type="button" (click)="svc.shiftMonth(1)" [disabled]="isThisMonth()" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
          </div>
          <div class="totals">
            <div><span class="nx-amount v">{{ svc.summary().income | inr }}</span><span class="k">Income <ion-icon name="arrow-up" class="up"></ion-icon></span></div>
            <div><span class="nx-amount v">{{ svc.summary().expenses | inr }} <ion-icon name="arrow-down" class="down"></ion-icon></span><span class="k">Expenses</span></div>
          </div>
          <nx-bar-chart [bars]="svc.bars()" />
        </section>

        <nav class="hub" aria-label="Finance sections">
          <a routerLink="/finance/bills"><span class="nx-tile red"><ion-icon name="receipt-outline"></ion-icon></span>Bills</a>
          <a routerLink="/finance/policies"><span class="nx-tile violet"><ion-icon name="shield-checkmark-outline"></ion-icon></span>Policies</a>
          <a routerLink="/finance/budgets"><span class="nx-tile green"><ion-icon name="pie-chart-outline"></ion-icon></span>Budgets</a>
          <a routerLink="/finance/accounts"><span class="nx-tile blue"><ion-icon name="business-outline"></ion-icon></span>Banks</a>
        </nav>

        @if (searching()) {
          <div class="nx-field"><input type="search" placeholder="Search payee, bank or note" [value]="term()" (input)="term.set($any($event.target).value)" aria-label="Search transactions" /></div>
        }

        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load(true)">Retry</button></nx-error-state> }

        <div class="nx-section-head">
          <h2>Recent Transactions</h2>
          <button class="link" type="button" (click)="showAll.set(!showAll())">{{ showAll() ? 'Show less' : 'See All' }} <ion-icon name="arrow-forward"></ion-icon></button>
        </div>

        @if (svc.loading()) {
          <nx-skeleton-list [count]="5" />
        } @else {
          <div class="nx-list">
            @for (t of shown(); track t.id) {
              <a class="nx-row" [routerLink]="['/finance/transactions', t.id]">
                <span [class]="'nx-tile ' + tile(t).color"><ion-icon [name]="tile(t).icon"></ion-icon></span>
                <span class="body">
                  <span class="title">{{ t.counterparty }}</span>
                  <span class="sub">{{ svc.accountLabel(t.bank_account_id) }} • {{ date(t.txn_at) }}
                    @if (t.status === 'suggested') { <span class="nx-pill warn">Check</span> }
                    @if (t.is_self_transfer) { <span class="nx-pill info">Transfer</span> }
                  </span>
                </span>
                <span class="trail" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">
                  @if (t.direction === 'credit') { <ion-icon name="arrow-up"></ion-icon> } @else { − }{{ t.amount | inr }}
                </span>
              </a>
            } @empty {
              <nx-empty-state icon="wallet-outline" title="No transactions this month" text="Connect email, share a bank SMS, or add one yourself.">
                <a class="nx-btn sm" routerLink="/finance/transactions/new">Add transaction</a>
              </nx-empty-state>
            }
          </div>
        }
      </main>

      <ion-fab slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button routerLink="/finance/transactions/new" aria-label="Add transaction"><ion-icon name="add"></ion-icon></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
  styles: `
    .month { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
    .month button { background: rgba(255,255,255,.14); border: 0; color: #fff; width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center; cursor: pointer; }
    .month button:disabled { opacity: .35; }
    .pill { display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,.16); border-radius: 999px; padding: 5px 12px; font-weight: 500; font-size: 14px; }
    .totals { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 10px; }
    .totals > div { display: flex; flex-direction: column; }
    .totals > div + div { border-left: 1px solid rgba(255,255,255,.22); padding-left: 14px; }
    .v { font-size: 22px; display: inline-flex; align-items: center; gap: 4px; }
    .k { font-size: 13px; opacity: .9; display: inline-flex; align-items: center; gap: 4px; }
    .up { color: #3cf0a0; } .down { color: #ff7d93; font-size: 18px; }
    .hub { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    .hub a { display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--nx-ink); text-decoration: none; }
    .nx-section-head .link { display: inline-flex; align-items: center; gap: 4px; }
    .sub .nx-pill { margin-left: 4px; padding: 1px 7px; font-size: 10.5px; }
    .trail { display: inline-flex; align-items: center; gap: 2px; }
    ion-fab { margin-bottom: env(safe-area-inset-bottom, 0px); }
  `,
})
export class TransactionsPage implements OnInit {
  readonly svc = inject(FinanceService);
  readonly showAll = signal(false);
  readonly searching = signal(false);
  readonly term = signal('');
  readonly label = computed(() => monthLabel(this.svc.month()));
  readonly isThisMonth = computed(() => {
    const m = this.svc.month();
    const n = new Date();
    return m.getFullYear() === n.getFullYear() && m.getMonth() === n.getMonth();
  });
  readonly shown = computed(() => {
    const t = this.term().trim().toLowerCase();
    let list = this.svc.monthTransactions();
    if (t) list = list.filter((x) => `${x.counterparty} ${x.description} ${this.svc.accountLabel(x.bank_account_id)}`.toLowerCase().includes(t));
    return this.showAll() || t ? list : list.slice(0, 6);
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  tile(t: Transaction) {
    const c = this.svc.categories().find((x) => x.id === t.category_id);
    if (t.direction === 'credit' && !c) return { icon: 'cash-outline', color: 'green' };
    return c ? { icon: c.icon, color: c.color } : { icon: 'swap-horizontal-outline', color: 'violet' };
  }

  date(iso: string) {
    return shortDate(iso);
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
