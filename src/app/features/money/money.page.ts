import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { isShareCancel } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { parseRupees } from '../../shared/domain/money';
import {
  categoryBreakdown,
  DateRange,
  defaultReportBy,
  filterEntries,
  MoneyEntry,
  MoneyFilters,
  NO_MONEY_FILTERS,
  PAY_MODES,
  periodRange,
  PeriodKey,
  PERIODS,
  ReportBy,
  reportRows,
  totals,
} from '../../shared/domain/money-manager';
import { PayMode } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from '../finance/finance.service';
import { MoneyService } from './money.service';
import { ColumnsComponent, FinSheetComponent, HBarsComponent } from './shared/fin-ui';
import { csvAmount, financePdf, pdfInr, saveExport } from './shared/finance-export';

const PERIOD_KEY = 'nx.money.period';

/** Daily Money Manager: period totals, reports, category split and the searchable transaction list. */
@Component({
  selector: 'nx-money',
  imports: [ThumbComponent, IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ColumnsComponent, HBarsComponent, FinSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content></ion-refresher-content></ion-refresher>
      <nx-back-header title="Daily Money" fallback="/tabs/home">
        <a class="nx-icon-btn" routerLink="/money/overview" aria-label="Finance overview"><ion-icon name="pie-chart-outline"></ion-icon></a>
        <a class="nx-icon-btn" routerLink="/finance/categories" aria-label="Manage categories"><ion-icon name="pricetags-outline"></ion-icon></a>
        <button class="nx-icon-btn" type="button" (click)="showExport.set(true)" aria-label="Export"><ion-icon name="download-outline"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        <div class="periods" role="radiogroup" aria-label="Period">
          @for (p of periods; track p.key) {
            <button type="button" role="radio" [class.on]="period() === p.key" [attr.aria-checked]="period() === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>
          }
        </div>
        @if (period() === 'custom') {
          <div class="nx-grid-2 custom">
            <div class="nx-field"><label for="m-from">From</label><input id="m-from" type="date" [value]="custom().from" [max]="today" (change)="setCustom('from', $any($event.target).value)" /></div>
            <div class="nx-field"><label for="m-to">To</label><input id="m-to" type="date" [value]="custom().to" [max]="today" (change)="setCustom('to', $any($event.target).value)" /></div>
          </div>
        }

        <section class="nx-hero hero" aria-label="Summary">
          <span class="lbl">Available balance</span>
          <b class="big">{{ svc.balance() | inr }}</b>
          <div class="trio">
            <div><span>Income</span><b>{{ sum().income | inr }}</b></div>
            <div><span>Expenses</span><b>{{ sum().expense | inr }}</b></div>
            <div><span>{{ sum().savings >= 0 ? 'Saved' : 'Overspent' }}</span><b>{{ abs(sum().savings) | inr }}</b></div>
          </div>
          <span class="rate">{{ rangeLabel() }}@if (sum().savingsRate !== null) { · savings rate {{ sum().savingsRate }}% }</span>
        </section>

        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state>
        }

        <section class="nx-card">
          <div class="cardhead">
            <h2>Income vs expenses</h2>
            <div class="mini" role="radiogroup" aria-label="Report by">
              @for (b of reportBys; track b.key) {
                <button type="button" role="radio" [class.on]="reportBy() === b.key" [attr.aria-checked]="reportBy() === b.key" (click)="reportByChoice.set(b.key)">{{ b.label }}</button>
              }
            </div>
          </div>
          <nx-columns [data]="chart()" legendA="Income" legendB="Expenses" />
        </section>

        <section class="nx-card">
          <div class="cardhead"><h2>Where it went</h2><span class="nx-muted small">{{ sum().expense | inr }}</span></div>
          <nx-hbars [bars]="catBars()" empty="No expenses in this period." />
        </section>

        <div class="nx-section-head"><h2>Transactions</h2><span class="nx-muted small" aria-live="polite">{{ list().length }}</span></div>
        <div class="searchrow">
          <div class="nx-field q">
            <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
            <input type="search" placeholder="Search payee, note, category or amount" [value]="filters().query" (input)="setFilter('query', $any($event.target).value)" aria-label="Search transactions" />
          </div>
          <button class="nx-icon-btn" type="button" [class.active]="showFilters() || activeFilters() > 0" (click)="showFilters.set(!showFilters())" [attr.aria-expanded]="showFilters()" aria-label="Filters">
            <ion-icon name="funnel-outline"></ion-icon>@if (activeFilters()) { <span class="dot">{{ activeFilters() }}</span> }
          </button>
        </div>
        @if (showFilters()) {
          <section class="nx-card filters" aria-label="Filters">
            <div class="mini wide" role="radiogroup" aria-label="Type">
              @for (t of types; track t.key) {
                <button type="button" role="radio" [class.on]="filters().type === t.key" [attr.aria-checked]="filters().type === t.key" (click)="setFilter('type', t.key)">{{ t.label }}</button>
              }
            </div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="f-cat">Category</label>
                <select id="f-cat" [value]="filters().categoryId ?? ''" (change)="setFilter('categoryId', $any($event.target).value || null)">
                  <option value="">All</option>
                  @for (c of svc.categories(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }
                </select></div>
              <div class="nx-field"><label for="f-method">Paid by</label>
                <select id="f-method" [value]="filters().method ?? ''" (change)="setFilter('method', $any($event.target).value || null)">
                  <option value="">All</option>
                  @for (m of modes; track m.key) { <option [value]="m.key">{{ m.label }}</option> }
                </select></div>
              <div class="nx-field"><label for="f-min">Min ₹</label><input id="f-min" inputmode="decimal" [value]="minText()" (input)="setAmount('min', $any($event.target).value)" /></div>
              <div class="nx-field"><label for="f-max">Max ₹</label><input id="f-max" inputmode="decimal" [value]="maxText()" (input)="setAmount('max', $any($event.target).value)" /></div>
            </div>
            @if (activeFilters()) { <button class="nx-btn ghost sm" type="button" (click)="clearFilters()">Clear filters</button> }
          </section>
        }

        @if (svc.loading()) {
          <nx-skeleton-list [count]="5" />
        } @else {
          @for (g of groups(); track g.date) {
            <div class="day"><span>{{ g.label }}</span><span class="nx-muted">@if (g.income) { <b class="nx-in">+{{ g.income | inr }}</b> } @if (g.expense) { <b class="nx-out">−{{ g.expense | inr }}</b> }</span></div>
            <div class="nx-list">
              @for (e of g.items; track e.id) {
                @if (e.source === 'txn') {
                  <a class="nx-row" [routerLink]="['/finance/transactions', e.id]" (click)="openTxn()">
                    <nx-thumb [src]="photos.photoOf('transaction', e.id)"><span [class]="'nx-tile ' + tileColor(e)"><ion-icon [name]="tileIcon(e)"></ion-icon></span></nx-thumb>
                    <span class="body"><span class="title">{{ e.title }}</span><span class="sub">{{ subline(e) }}</span></span>
                    <span class="trail" [class.nx-in]="e.type === 'income'" [class.nx-out]="e.type === 'expense'">{{ e.type === 'income' ? '+' : e.type === 'expense' ? '−' : '' }}{{ e.amount | inr }}</span>
                  </a>
                } @else {
                  <div class="nx-row static">
                    <span class="nx-tile orange"><ion-icon name="wallet-outline"></ion-icon></span>
                    <span class="body"><span class="title">{{ e.title }}</span><span class="sub">Cash expense · {{ svc.categoryName(e.categoryId) || 'Uncategorised' }}</span></span>
                    <span class="trail nx-out">−{{ e.amount | inr }}</span>
                  </div>
                }
              }
            </div>
          } @empty {
            <nx-empty-state icon="wallet-outline" [title]="activeFilters() || filters().query ? 'No matching transactions' : 'Nothing recorded yet'" [text]="activeFilters() || filters().query ? 'Try another word or clear the filters.' : 'Tap + to add income, an expense or a transfer.'" />
          }
        }
      </main>
      <a slot="fixed" class="fab" routerLink="/money/new" aria-label="Add transaction"><ion-icon name="add"></ion-icon></a>

      @if (showExport()) {
        <nx-fin-sheet title="Export transactions" (closed)="showExport.set(false)">
          <p class="nx-muted small">{{ list().length }} transactions · {{ rangeLabel() }}{{ activeFilters() || filters().query ? ' · filtered' : '' }}</p>
          <button class="nx-btn" type="button" (click)="export('pdf')" [disabled]="busy()"><ion-icon name="document-text-outline"></ion-icon> PDF report</button>
          <button class="nx-btn outline" type="button" (click)="export('csv')" [disabled]="busy()"><ion-icon name="grid-outline"></ion-icon> Excel (CSV)</button>
        </nx-fin-sheet>
      }
    </ion-content>
  `,
  styles: `
    main { padding-bottom: 96px; }
    .periods, .mini { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
    .periods button, .mini button { flex: none; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 7px 13px; font: 500 13px var(--nx-font-body); cursor: pointer; }
    .mini button { padding: 4px 10px; font-size: 12px; }
    .mini.wide button { flex: 1; }
    .periods button.on, .mini button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .custom { margin-top: -4px; }
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .hero .lbl { font-size: 13px; opacity: .85; }
    .hero .big { font: 700 28px var(--nx-font-display); }
    .trio { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 10px; }
    .trio div { display: flex; flex-direction: column; gap: 2px; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .trio span { font-size: 11.5px; opacity: .85; }
    .trio b { font: 600 14px var(--nx-font-display); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rate { font-size: 11.5px; opacity: .8; margin-top: 6px; }
    .cardhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .small { font-size: 12.5px; }
    .searchrow { display: flex; gap: 8px; align-items: center; }
    .q { flex: 1; position: relative; }
    .q ion-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); }
    .q input { padding-left: 36px; width: 100%; }
    .nx-icon-btn.active { color: var(--nx-primary); background: var(--nx-primary-soft); }
    .nx-icon-btn { position: relative; }
    .dot { position: absolute; top: 2px; right: 2px; min-width: 16px; height: 16px; border-radius: 8px; background: var(--nx-primary); color: #fff; font-size: 10px; display: grid; place-items: center; }
    .filters { display: flex; flex-direction: column; gap: 12px; }
    .day { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; font-weight: 600; color: var(--nx-muted); margin: 14px 2px 6px; }
    .day b { font-weight: 600; margin-left: 8px; }
    .static { cursor: default; }
    .fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 28px; box-shadow: var(--nx-shadow-hero); text-decoration: none; }
  `,
})
export class MoneyPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(MoneyService);
  private readonly finance = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  readonly today = todayIso();
  readonly periods = PERIODS;
  readonly modes = PAY_MODES;
  readonly types = [
    { key: 'all' as const, label: 'All' },
    { key: 'expense' as const, label: 'Expenses' },
    { key: 'income' as const, label: 'Income' },
    { key: 'transfer' as const, label: 'Transfers' },
  ];
  readonly reportBys: { key: ReportBy; label: string }[] = [
    { key: 'day', label: 'Daily' },
    { key: 'week', label: 'Weekly' },
    { key: 'month', label: 'Monthly' },
  ];

  readonly period = signal<PeriodKey>(this.storedPeriod());
  readonly custom = signal<DateRange>({ from: `${this.today.slice(0, 7)}-01`, to: this.today });
  readonly filters = signal<MoneyFilters>(NO_MONEY_FILTERS);
  readonly showFilters = signal(false);
  readonly showExport = signal(false);
  readonly busy = signal(false);
  readonly reportByChoice = signal<ReportBy | null>(null);

  readonly range = computed(() => periodRange(this.period(), this.today, this.custom()));
  readonly inRange = computed(() => filterEntries(this.svc.entries(), this.range(), NO_MONEY_FILTERS));
  readonly list = computed(() => filterEntries(this.svc.entries(), this.range(), this.filters(), this.svc.categoryName));
  readonly sum = computed(() => totals(this.inRange()));
  readonly reportBy = computed(() => this.reportByChoice() ?? defaultReportBy(this.range()));
  readonly chart = computed(() => reportRows(this.inRange(), this.range(), this.reportBy()).map((r) => ({ label: r.label, a: r.income, b: r.expense })));
  readonly catBars = computed(() =>
    categoryBreakdown(this.inRange(), this.svc.categories())
      .slice(0, 8)
      .map((c) => ({ label: c.name, amount: c.amount, color: c.color, note: `${c.pct}%` })),
  );
  readonly activeFilters = computed(() => {
    const f = this.filters();
    return (f.type !== 'all' ? 1 : 0) + (f.categoryId ? 1 : 0) + (f.method ? 1 : 0) + (f.min !== null ? 1 : 0) + (f.max !== null ? 1 : 0);
  });
  readonly minText = computed(() => (this.filters().min === null ? '' : String(this.filters().min! / 100)));
  readonly maxText = computed(() => (this.filters().max === null ? '' : String(this.filters().max! / 100)));
  readonly rangeLabel = computed(() => {
    const r = this.range();
    const f = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: r.from.slice(0, 4) !== r.to.slice(0, 4) ? 'numeric' : undefined });
    return r.from === r.to ? f(r.from) : `${f(r.from)} – ${f(r.to)}`;
  });
  /** Opens the same Transaction screen as Finance; swiping there moves through this list. */
  openTxn(): void {
    this.finance.setNav(this.groups().flatMap((g) => g.items.filter((e) => e.source === 'txn').map((e) => e.id)), 'Daily money');
  }

  readonly groups = computed(() => {
    const out: { date: string; label: string; items: MoneyEntry[]; income: number; expense: number }[] = [];
    for (const e of this.list().slice(0, 400)) {
      let g = out[out.length - 1];
      if (!g || g.date !== e.date) {
        g = { date: e.date, label: this.dayLabel(e.date), items: [], income: 0, expense: 0 };
        out.push(g);
      }
      g.items.push(e);
      if (e.type === 'income') g.income += e.amount;
      if (e.type === 'expense') g.expense += e.amount;
    }
    return out;
  });

  ngOnInit(): void {
    // Opened from a calendar date: show that day's transactions.
    const date = this.route.snapshot.queryParamMap.get('date');
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      this.custom.set({ from: date, to: date });
      this.period.set('custom');
    }
    void this.load();
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  load(force = false): Promise<unknown> {
    return this.svc.load(force).catch(() => undefined);
  }

  async refresh(ev: Event): Promise<void> {
    await this.load(true);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  private storedPeriod(): PeriodKey {
    const v = localStorage.getItem(PERIOD_KEY) as PeriodKey | null;
    return v && PERIODS.some((p) => p.key === v) && v !== 'custom' ? v : 'month';
  }

  setPeriod(p: PeriodKey): void {
    this.period.set(p);
    this.reportByChoice.set(null);
    if (p !== 'custom') localStorage.setItem(PERIOD_KEY, p);
  }

  setCustom(k: 'from' | 'to', v: string): void {
    if (!v) return;
    this.custom.update((c) => ({ ...c, [k]: v }));
  }

  setFilter<K extends keyof MoneyFilters>(k: K, v: MoneyFilters[K]): void {
    this.filters.update((f) => ({ ...f, [k]: v }));
  }

  setAmount(k: 'min' | 'max', v: string): void {
    this.setFilter(k, v.trim() ? parseRupees(v) : null);
  }

  clearFilters(): void {
    this.filters.update((f) => ({ ...NO_MONEY_FILTERS, query: f.query }));
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  dayLabel(d: string): string {
    if (d === this.today) return 'Today';
    const y = new Date(`${this.today}T00:00:00`);
    y.setDate(y.getDate() - 1);
    const yIso = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
    if (d === yIso) return 'Yesterday';
    return new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: d.slice(0, 4) !== this.today.slice(0, 4) ? 'numeric' : undefined });
  }

  tileColor(e: MoneyEntry): string {
    if (e.type === 'transfer') return 'violet';
    const c = this.svc.categories().find((x) => x.id === e.categoryId);
    return c?.color ?? (e.type === 'income' ? 'green' : 'orange');
  }

  tileIcon(e: MoneyEntry): string {
    if (e.type === 'transfer') return 'swap-horizontal-outline';
    const c = this.svc.categories().find((x) => x.id === e.categoryId);
    return c?.icon ?? (e.type === 'income' ? 'arrow-down-outline' : 'arrow-up-outline');
  }

  subline(e: MoneyEntry): string {
    const mode = PAY_MODES.find((m) => m.key === e.method)?.label ?? '';
    const time = new Date(e.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    const parts = [e.type === 'transfer' ? 'Transfer' : this.svc.categoryName(e.categoryId) || 'Uncategorised', mode, e.accountId ? this.svc.accountLabel(e.accountId) : '', time];
    if (e.suggested) parts.unshift('To review');
    return parts.filter(Boolean).join(' · ');
  }

  async export(kind: 'pdf' | 'csv'): Promise<void> {
    this.busy.set(true);
    const rows = [...this.list()].reverse();
    const name = `Nexora money ${this.range().from} to ${this.range().to}`;
    const mode = (m: PayMode) => PAY_MODES.find((x) => x.key === m)?.label ?? m;
    try {
      if (kind === 'csv') {
        await saveExport('csv', name, [
          ['Date', 'Time', 'Type', 'Description', 'Category', 'Payment method', 'Account', 'Amount (INR)', 'Notes'],
          ...rows.map((e) => [
            e.date,
            new Date(e.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            e.type === 'income' ? 'Income' : e.type === 'expense' ? 'Expense' : 'Transfer',
            e.title,
            this.svc.categoryName(e.categoryId),
            mode(e.method),
            this.svc.accountLabel(e.accountId),
            (e.type === 'expense' ? '-' : '') + csvAmount(e.amount),
            e.note,
          ]),
        ]);
      } else {
        const t = totals(this.list());
        const blob = await financePdf('Daily money report', this.rangeLabel(), [
          { title: 'Summary', pairs: [['Income', pdfInr(t.income)], ['Expenses', pdfInr(t.expense)], [t.savings >= 0 ? 'Saved' : 'Overspent', pdfInr(Math.abs(t.savings))]] },
          {
            title: 'Spending by category',
            columns: [{ label: 'Category', width: 0.6 }, { label: 'Share', width: 0.15, align: 'right' }, { label: 'Amount', width: 0.25, align: 'right' }],
            rows: categoryBreakdown(this.list(), this.svc.categories()).map((c) => [c.name, `${c.pct}%`, pdfInr(c.amount)]),
          },
          {
            title: 'Transactions',
            columns: [
              { label: 'Date', width: 0.13 },
              { label: 'Description', width: 0.32 },
              { label: 'Category', width: 0.2 },
              { label: 'Mode', width: 0.13 },
              { label: 'Amount', width: 0.22, align: 'right' },
            ],
            rows: rows.map((e) => [
              new Date(`${e.date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
              e.title,
              e.type === 'transfer' ? 'Transfer' : this.svc.categoryName(e.categoryId),
              mode(e.method),
              (e.type === 'expense' ? '-' : e.type === 'income' ? '+' : '') + pdfInr(e.amount),
            ]),
          },
        ]);
        await saveExport('pdf', name, blob);
      }
      this.showExport.set(false);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not create the export. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
