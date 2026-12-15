import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { searchAmount } from '../../shared/domain/amount-search';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonFab, IonFabButton, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { monthLabel, shortDate } from '../../shared/domain/dates';
import { Transaction, TxnChannel } from '../../shared/models/domain';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { BarChartComponent } from '../../shared/ui/bar-chart.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { BudgetAlertService } from './budget-alert.service';
import { DataStore } from '../../core/state/data-store';
import { FinanceService, TxnTypeFilter } from './finance.service';

@Component({
  selector: 'nx-transactions',
  imports: [IonContent, IonIcon, IonFab, IonFabButton, IonRefresher, IonRefresherContent, RouterLink, InrPipe, BarChartComponent, TxnIconComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <header class="nx-header">
        <h1 class="nx-title">Transactions</h1>
        <div class="actions">
          <button class="nx-icon-btn" type="button" (click)="searching.set(!searching())" aria-label="Search transactions"><ion-icon name="search-outline"></ion-icon></button>
          <button class="nx-icon-btn" type="button" (click)="filtering.set(!filtering())" [attr.aria-expanded]="filtering()" aria-label="Filter transactions">
            <ion-icon name="filter-outline"></ion-icon>
            @if (svc.filtersActive()) { <span class="dot"></span> }
          </button>
        </div>
      </header>

      <main class="nx-page">
        <section class="nx-hero">
          <div class="month">
            <button type="button" (click)="svc.shiftMonth(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
            <button type="button" class="pill" (click)="picking.set(!picking())" [attr.aria-expanded]="picking()" aria-label="Choose month">{{ isThisMonth() ? 'This Month' : label() }} <ion-icon [name]="picking() ? 'chevron-up' : 'chevron-down'"></ion-icon></button>
            <button type="button" (click)="svc.shiftMonth(1)" [disabled]="isThisMonth()" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
          </div>
          @if (picking()) {
            <div class="picker" role="listbox" aria-label="Months">
              @for (m of months(); track m.getTime()) {
                <button type="button" role="option" [class.on]="sameMonth(m, svc.month())" [attr.aria-selected]="sameMonth(m, svc.month())" (click)="pickMonth(m)">{{ $index === 0 ? 'This Month' : monthName(m) }}</button>
              }
            </div>
          }
          <div class="totals">
            <div><span class="nx-amount v">{{ svc.summary().income | inr }}</span><span class="k">Income <ion-icon name="arrow-down" class="up"></ion-icon></span></div>
            <div><span class="nx-amount v">{{ svc.summary().expenses | inr }} <ion-icon name="arrow-up" class="down"></ion-icon></span><span class="k">Expenses</span></div>
          </div>
          <nx-bar-chart [bars]="svc.bars()" />
        </section>

        <nav class="hub" aria-label="Finance sections">
          <a routerLink="/finance/bills"><span class="nx-tile red"><ion-icon name="receipt-outline"></ion-icon></span>Bills</a>
          <a routerLink="/finance/policies"><span class="nx-tile violet"><ion-icon name="shield-checkmark-outline"></ion-icon></span>Policies</a>
          <a routerLink="/finance/budgets"><span class="nx-tile green"><ion-icon name="pie-chart-outline"></ion-icon></span>Budgets</a>
          <a routerLink="/trips"><span class="nx-tile teal"><ion-icon name="airplane-outline"></ion-icon></span>Trips</a>
          <a routerLink="/finance/cards"><span class="nx-tile amber"><ion-icon name="card-outline"></ion-icon></span>Cards</a>
          <a routerLink="/finance/accounts"><span class="nx-tile blue"><ion-icon name="business-outline"></ion-icon></span>Banks</a>
          <a routerLink="/finance/report"><span class="nx-tile orange"><ion-icon name="document-text-outline"></ion-icon></span>Report</a>
          <a routerLink="/finance/net-worth"><span class="nx-tile violet"><ion-icon name="trending-up-outline"></ion-icon></span>Net worth</a>
        </nav>

        <a class="nx-card care" routerLink="/finance/money-care">
          <span class="nx-tile green"><ion-icon name="shield-half-outline"></ion-icon></span>
          <span class="body"><b>Money care</b><span class="nx-muted">Bank fees · Refunds · AutoPay</span></span>
          <ion-icon name="chevron-forward" class="nx-muted"></ion-icon>
        </a>

        @if (budgetWarnings().length) {
          <a class="nx-card budgets" routerLink="/finance/budgets" aria-label="Budgets needing attention">
            @for (b of budgetWarnings(); track b.budget.id) {
              <div class="brow">
                <span class="bn">{{ b.name }}</span>
                <span class="bt"><i [style.width.%]="b.pct > 100 ? 100 : b.pct" [class.over]="b.level === 'over'"></i></span>
                <span class="bp" [class.nx-out]="b.level === 'over'">{{ b.pct }}%</span>
              </div>
            }
          </a>
        }

        @if (svc.revalidation(); as r) {
          <div class="nx-banner info recheck" role="status">
            <ion-icon name="checkmark-done-circle-outline"></ion-icon>
            <span>
              @if (r.rejected.length) { Removed {{ r.rejected.length }} message{{ r.rejected.length === 1 ? '' : 's' }} that {{ r.rejected.length === 1 ? 'was' : 'were' }} not a real credit or debit (for example IPO or mandate requests, blocked amounts, collect requests) from your totals. }
              @if (r.fixed) { Corrected {{ r.fixed }} alert{{ r.fixed === 1 ? '' : 's' }} recorded as the wrong type. }
              @if (r.added) { Added {{ r.added }} missed transaction{{ r.added === 1 ? '' : 's' }} from your SMS. }
              @if (r.redated) { Corrected the date of {{ r.redated }} transaction{{ r.redated === 1 ? '' : 's' }} to when the SMS actually arrived. }
              <span class="acts">
                @if (r.rejected.length) { <button type="button" (click)="svc.undoRevalidation()">Undo</button> }
                <button type="button" (click)="svc.revalidation.set(null)">Dismiss</button>
              </span>
            </span>
          </div>
        }

        <div class="nx-segment types" role="tablist" aria-label="Transaction type">
          @for (o of typeOptions; track o.value) {
            <button type="button" role="tab" [class.active]="svc.filters().type === o.value" [attr.aria-selected]="svc.filters().type === o.value" (click)="svc.setFilter('type', o.value)">{{ o.label }}</button>
          }
        </div>

        @if (filtering()) {
          <section class="nx-card filters" aria-label="More filters">
            <div class="nx-field">
              <label for="f-mode">Payment mode</label>
              <select id="f-mode" (change)="svc.setFilter('channel', $any($event.target).value)">
                @for (o of channelOptions; track o.value) { <option [value]="o.value" [selected]="svc.filters().channel === o.value">{{ o.label }}</option> }
              </select>
            </div>
            <div class="nx-field">
              <label for="f-cat">Category</label>
              <select id="f-cat" (change)="svc.setFilter('categoryId', $any($event.target).value)">
                <option value="all" [selected]="svc.filters().categoryId === 'all'">All categories</option>
                <option value="none" [selected]="svc.filters().categoryId === 'none'">Uncategorized</option>
                @for (c of svc.categories(); track c.id) { <option [value]="c.id" [selected]="svc.filters().categoryId === c.id">{{ c.name }}</option> }
              </select>
            </div>
            <div class="nx-field">
              <label for="f-acc">Account or card</label>
              <select id="f-acc" (change)="svc.setFilter('accountId', $any($event.target).value)">
                <option value="all" [selected]="svc.filters().accountId === 'all'">All accounts</option>
                @for (a of svc.accounts(); track a.id) { <option [value]="a.id" [selected]="svc.filters().accountId === a.id">{{ a.bank_name }} ••{{ a.last4 }}</option> }
                <option value="none" [selected]="svc.filters().accountId === 'none'">Cash / not linked</option>
              </select>
            </div>
            @if (svc.filtersActive()) { <button class="nx-btn sm outline" type="button" (click)="svc.clearFilters()">Clear filters</button> }
          </section>
        }

        @if (searching()) {
          <div class="nx-field"><input type="search" placeholder="Search payee, bank, reference, note or amount" [value]="term()" (input)="term.set($any($event.target).value)" aria-label="Search transactions" /></div>
        }

        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load(true)">Retry</button></nx-error-state> }

        <div class="nx-section-head">
          <h2>{{ narrowed() ? matched().length + ' matching' : 'Recent Transactions' }}</h2>
          @if (narrowed()) {
            <span class="nx-muted sum">In {{ matchedTotals().in | inr }} · Out {{ matchedTotals().out | inr }}</span>
          } @else {
            <button class="link" type="button" (click)="showAll.set(!showAll())">{{ showAll() ? 'Show less' : 'See All' }} <ion-icon name="arrow-forward"></ion-icon></button>
          }
        </div>

        @if (svc.loading()) {
          <nx-skeleton-list [count]="5" />
        } @else {
          <div class="nx-list">
            @for (t of shown(); track t.id) {
              <a class="nx-row" [routerLink]="['/finance/transactions', t.id]" (click)="openTxn()">
                <nx-txn-icon [photo]="photos.photoOf('transaction', t.id)" [bank]="svc.describe(t).bank" [icon]="tile(t).icon" [color]="tile(t).color" [direction]="t.direction" />
                <span class="body">
                  <span class="title">{{ svc.describe(t).label }}</span>
                  <span class="sub">{{ svc.accountLabel(t.bank_account_id) }} • {{ t.channel.toUpperCase() }} • {{ date(t.txn_at) }}
                    @if (t.status === 'suggested') { <span class="nx-pill warn">Check</span> }
                    @if (t.is_self_transfer) { <span class="nx-pill info">Transfer</span> }
                  </span>
                </span>
                <span class="trail" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">
                  @if (t.direction === 'credit') { <ion-icon name="arrow-down"></ion-icon> } @else { <ion-icon name="arrow-up"></ion-icon> }{{ t.amount | inr }}
                </span>
              </a>
            } @empty {
              @if (narrowed()) {
                <nx-empty-state icon="filter-outline" title="Nothing matches" text="Try another type, filter or month.">
                  <button class="nx-btn sm" type="button" (click)="svc.clearFilters(); term.set('')">Clear filters</button>
                </nx-empty-state>
              } @else {
                <nx-empty-state icon="wallet-outline" title="No transactions this month" text="Connect email, share a bank SMS, or add one yourself.">
                  <a class="nx-btn sm" routerLink="/finance/transactions/new">Add transaction</a>
                </nx-empty-state>
              }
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
    .pill { border: 0; font: inherit; color: inherit; cursor: pointer; }
    .picker { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 4px 0 12px; max-height: 210px; overflow-y: auto; position: relative; }
    .picker button { border: 1px solid rgba(255,255,255,.35); background: rgba(255,255,255,.12); color: inherit; border-radius: 10px; padding: 7px 4px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .picker button.on { background: #fff; color: var(--nx-primary); font-weight: 700; }
    .care { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
    .care .body { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .care .nx-muted { font-size: 12px; }
    .budgets { display: flex; flex-direction: column; gap: 8px; text-decoration: none; color: inherit; }
    .brow { display: grid; grid-template-columns: minmax(0, 7rem) 1fr 3rem; align-items: center; gap: 10px; font-size: 13px; }
    .bn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bt { height: 8px; border-radius: 999px; background: var(--nx-surface-2); overflow: hidden; }
    .bt i { display: block; height: 100%; border-radius: inherit; background: var(--nx-warning); }
    .bt i.over { background: var(--nx-danger); }
    .bp { text-align: right; font-weight: 600; }
    .month { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
    .month button { background: rgba(255,255,255,.14); border: 0; color: #fff; width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center; cursor: pointer; }
    .month button:disabled { opacity: .35; }
    .pill { display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,.16); border-radius: 999px; padding: 5px 12px; font-weight: 500; font-size: 14px; }
    .month button.pill { width: auto; height: auto; display: inline-flex; padding: 5px 12px; border-radius: 999px; background: rgba(255,255,255,.16); font: 500 14px var(--nx-font-body); }
    .totals { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 10px; }
    .totals > div { display: flex; flex-direction: column; }
    .totals > div + div { border-left: 1px solid rgba(255,255,255,.22); padding-left: 14px; }
    .v { font-size: 22px; display: inline-flex; align-items: center; gap: 4px; }
    .k { font-size: 13px; opacity: .9; display: inline-flex; align-items: center; gap: 4px; }
    .up { color: #3cf0a0; } .down { color: #ff7d93; font-size: 18px; }
    .hub { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; row-gap: 12px; }

    .hub a { display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 500; color: var(--nx-ink); text-decoration: none; }
    .types button { flex: 0 0 auto; padding: 7px 14px; font-size: 13px; }
    .recheck span { font-size: 13px; }
    .recheck .acts { display: flex; gap: 14px; margin-top: 6px; }
    .recheck .acts button { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 600 13px var(--nx-font-body); cursor: pointer; }
    .filters { display: flex; flex-direction: column; gap: 12px; align-items: stretch; }
    .filters .nx-btn { align-self: flex-start; }
    .sum { font-size: 12.5px; }
    .nx-section-head .link { display: inline-flex; align-items: center; gap: 4px; }
    .sub .nx-pill { margin-left: 4px; padding: 1px 7px; font-size: 10.5px; }
    .trail { display: inline-flex; align-items: center; gap: 2px; }
    ion-fab { margin-bottom: env(safe-area-inset-bottom, 0px); }
  `,
})
export class TransactionsPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(FinanceService);
  private readonly budgetAlerts = inject(BudgetAlertService);
  private readonly dataStore = inject(DataStore);
  /** Budgets at their alert % or over, this month. */
  readonly budgetWarnings = computed(() => {
    this.dataStore.budgets.items();
    this.svc.transactions();
    return this.budgetAlerts.statuses().filter((b) => b.level !== 'ok').slice(0, 3);
  });
  readonly showAll = signal(false);
  readonly searching = signal(false);
  readonly filtering = signal(false);
  readonly term = signal('');
  readonly typeOptions: { value: TxnTypeFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'income', label: 'Income' },
    { value: 'expense', label: 'Expenses' },
    { value: 'transfer', label: 'Transfers' },
    { value: 'review', label: 'To review' },
  ];
  readonly channelOptions: { value: TxnChannel | 'all'; label: string }[] = [
    { value: 'all', label: 'All modes' },
    { value: 'upi', label: 'UPI' },
    { value: 'card', label: 'Card' },
    { value: 'netbanking', label: 'Net banking' },
    { value: 'neft', label: 'NEFT' },
    { value: 'imps', label: 'IMPS' },
    { value: 'rtgs', label: 'RTGS' },
    { value: 'atm', label: 'ATM' },
    { value: 'cheque', label: 'Cheque' },
    { value: 'cash', label: 'Cash' },
    { value: 'other', label: 'Other' },
  ];
  readonly label = computed(() => monthLabel(this.svc.month()));
  readonly isThisMonth = computed(() => {
    const m = this.svc.month();
    const n = new Date();
    return m.getFullYear() === n.getFullYear() && m.getMonth() === n.getMonth();
  });
  readonly narrowed = computed(() => this.svc.filtersActive() || this.term().trim().length > 0);
  readonly matched = computed(() => {
    const t = this.term().trim().toLowerCase();
    const list = this.svc.filteredMonthTransactions();
    // "500" or "₹1,250" finds that exact amount.
    const amt = searchAmount(t);
    if (amt !== null) return list.filter((x) => x.amount === amt);
    return t ? list.filter((x) => `${this.svc.describe(x).label} ${x.counterparty} ${x.description} ${x.reference ?? ''} ${this.svc.noteFor(x)} ${this.svc.accountLabel(x.bank_account_id)}`.toLowerCase().includes(t)) : list;
  });
  readonly matchedTotals = computed(() =>
    this.matched().reduce((s, x) => (x.direction === 'credit' ? { ...s, in: s.in + x.amount } : { ...s, out: s.out + x.amount }), { in: 0, out: 0 }),
  );
  readonly shown = computed(() => (this.showAll() || this.narrowed() ? this.matched() : this.matched().slice(0, 6)));

  readonly picking = signal(false);
  /** Last 24 months for the month picker, newest first. */
  readonly months = computed(() => {
    const now = new Date();
    return Array.from({ length: 24 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1));
  });

  pickMonth(m: Date): void {
    this.svc.setMonth(m);
    this.picking.set(false);
  }

  monthName(m: Date): string {
    return m.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  }

  sameMonth(a: Date, b: Date): boolean {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
  }

  /** Swiping on the transaction screen moves through this (filtered) list. */
  openTxn(): void {
    this.svc.setNav(this.matched().map((x) => x.id), this.isThisMonth() ? 'This month' : this.label());
  }

  ngOnInit(): void {
    void this.svc.load();
    void this.svc.loadNotes();
    void this.dataStore.budgets.load();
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
