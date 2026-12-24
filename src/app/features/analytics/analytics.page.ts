import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { allSpend, changeVsPrevious, Slice, incomeBreakdown, monthSeries, spendBreakdown, topPayees } from '../../shared/domain/analytics';
import { budgetDay } from '../../shared/domain/reports';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CountUpComponent } from '../../shared/ui/count-up.component';
import { DonutChartComponent } from '../../shared/ui/donut-chart.component';
import { MonthBarsComponent } from '../../shared/ui/month-bars.component';
import { InrPipe } from '../../shared/ui/pipes';
import { BudgetAlertService } from '../finance/budget-alert.service';
import { FinanceService } from '../finance/finance.service';
import { SliceSheetComponent } from './slice-sheet.component';

type View = 'overview' | 'expenses' | 'income' | 'budgets';
const VIEWS: ReadonlyArray<{ id: View; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'income', label: 'Income' },
  { id: 'budgets', label: 'Budgets' },
];
const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' });

/** Spending and income at a glance: donut by category, 12-month bars, top expenses, budgets. */
@Component({
  selector: 'nx-analytics',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, CountUpComponent, DonutChartComponent, MonthBarsComponent, InrPipe, SliceSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Analytics" fallback="/tabs/home">
        <div class="month" role="group" aria-label="Month">
          <button type="button" (click)="shift(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
          <span><ion-icon name="calendar-outline" aria-hidden="true"></ion-icon> {{ monthLabel() }}</span>
          <button type="button" (click)="shift(1)" [disabled]="offset() === 0" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
        </div>
      </nx-back-header>

      <main class="nx-page">
        <div class="seg" role="tablist" aria-label="Analytics views" [style.--i]="viewIndex()">
          <span class="ind" aria-hidden="true"></span>
          @for (v of views; track v.id) {
            <button type="button" role="tab" [class.on]="view() === v.id" [attr.aria-selected]="view() === v.id" (click)="view.set(v.id)">{{ v.label }}</button>
          }
        </div>

        @switch (view()) {
          @case ('overview') {
            <section class="nx-card" aria-label="Spending overview">
              <h2>Spending Overview</h2>
              @if (spend().total > 0) {
                <div class="donut-row">
                  <nx-donut [slices]="spend().slices">
                    <small class="nx-muted">Total spent</small>
                    <b class="big"><nx-count-up [value]="spend().total" /></b>
                    @if (expenseChange(); as c) {
                      <small [class.up]="c > 0" [class.down]="c < 0"><ion-icon [name]="c > 0 ? 'arrow-up' : 'arrow-down'"></ion-icon> {{ pct(c) }}%</small>
                      <small class="nx-muted">vs last month</small>
                    }
                  </nx-donut>
                  <ul class="legend">
                    @for (s of spend().slices; track s.key) {
                      <li [style.--c]="s.color"><button type="button" class="lg" (click)="openSlice(s, 'debit', spendKeys())" [attr.aria-label]="'Show ' + s.name + ' transactions'"><span class="ic"><ion-icon [name]="s.icon"></ion-icon></span><span class="nm">{{ s.name }}</span><b>{{ s.pct }}%</b></button></li>
                    }
                  </ul>
                </div>
              } @else {
                <p class="nx-muted empty">No spending recorded in {{ monthLabel() }}.</p>
              }
            </section>

            <section class="nx-card" aria-label="Monthly comparison">
              <div class="head"><h2>Monthly Comparison</h2>
                <div class="toggle" role="radiogroup" aria-label="Show">
                  <button type="button" role="radio" [class.on]="series() === 'expense'" [attr.aria-checked]="series() === 'expense'" (click)="series.set('expense')">Expense</button>
                  <button type="button" role="radio" [class.on]="series() === 'income'" [attr.aria-checked]="series() === 'income'" (click)="series.set('income')">Income</button>
                </div>
              </div>
              <nx-month-bars [points]="months()" [series]="series()" [selected]="months().length - 1 - offsetFromEnd()" (pick)="pickBar($event)" />
            </section>

            <section aria-label="Top expenses">
              <div class="nx-section-head"><h2>Top Expenses</h2><button class="link" type="button" (click)="view.set('expenses')">See all</button></div>
              <div class="nx-list">
                @for (s of topCats(); track s.key; let i = $index) {
                  <button type="button" class="nx-row cat" [style.--c]="s.color" (click)="openSlice(s, 'debit')" [attr.aria-label]="s.name + ': show transactions'">
                    <span class="ic big"><ion-icon [name]="s.icon"></ion-icon></span>
                    <span class="body"><span class="title">{{ s.name }}</span><span class="sub">{{ s.count }} transaction{{ s.count === 1 ? '' : 's' }}</span></span>
                    <span class="amt"><b>{{ s.amount | inr }}</b>
                      <span class="pbar" role="progressbar" [attr.aria-valuenow]="s.pct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="s.pct + '%'"><i [style.width.%]="s.pct"></i></span>
                      <small>{{ s.pct }}%</small></span>
                    <ion-icon class="chev" name="chevron-forward" aria-hidden="true"></ion-icon>
                  </button>
                } @empty {
                  <p class="nx-muted empty">Nothing spent yet this month.</p>
                }
              </div>
            </section>
          }

          @case ('expenses') {
            <section class="nx-hero tot" aria-label="Total spent">
              <small>Spent in {{ monthLabel() }}</small>
              <b class="huge"><nx-count-up [value]="all().total" /></b>
              <small>{{ all().count }} transactions @if (expenseChange(); as c) { · {{ c > 0 ? '↑' : '↓' }} {{ pct(c) }}% vs last month }</small>
            </section>
            <section aria-label="By category">
              <div class="nx-section-head"><h2>By category</h2></div>
              <div class="nx-list">
                @for (s of all().slices; track s.key) {
                  <button type="button" class="nx-row cat" [style.--c]="s.color" (click)="openSlice(s, 'debit')" [attr.aria-label]="s.name + ': show transactions'">
                    <span class="ic big"><ion-icon [name]="s.icon"></ion-icon></span>
                    <span class="body"><span class="title">{{ s.name }}</span><span class="sub">{{ s.count }} transaction{{ s.count === 1 ? '' : 's' }}</span></span>
                    <span class="amt"><b>{{ s.amount | inr }}</b><span class="pbar" role="progressbar" [attr.aria-valuenow]="s.pct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="s.pct + '%'"><i [style.width.%]="s.pct"></i></span><small>{{ s.pct }}%</small></span>
                    <ion-icon class="chev" name="chevron-forward" aria-hidden="true"></ion-icon>
                  </button>
                } @empty { <p class="nx-muted empty">No spending recorded in {{ monthLabel() }}.</p> }
              </div>
            </section>
            @if (outPayees().length) {
              <section aria-label="Where it went">
                <div class="nx-section-head"><h2>Where it went</h2><a routerLink="/tabs/finance">Transactions</a></div>
                <div class="nx-card payees">
                  @for (p of outPayees(); track p.name; let i = $index) {
                    <div class="py"><span class="rank">{{ i + 1 }}</span><span class="pn">{{ p.name }}<small class="nx-muted">{{ p.count }}×</small></span><b>{{ p.amount | inr }}</b></div>
                  }
                </div>
              </section>
            }
          }

          @case ('income') {
            <section class="nx-hero tot green" aria-label="Total income">
              <small>Received in {{ monthLabel() }}</small>
              <b class="huge"><nx-count-up [value]="income().total" /></b>
              <small>{{ income().count }} credits @if (incomeChange(); as c) { · {{ c > 0 ? '↑' : '↓' }} {{ pct(c) }}% vs last month }</small>
            </section>
            @if (income().total > 0) {
              <section class="nx-card" aria-label="Income sources">
                <h2>Income sources</h2>
                <div class="donut-row">
                  <nx-donut [slices]="income().slices"><small class="nx-muted">Income</small><b class="big">{{ income().total | inr }}</b></nx-donut>
                  <ul class="legend">
                    @for (s of income().slices; track s.key) {
                      <li [style.--c]="s.color"><button type="button" class="lg" (click)="openSlice(s, 'credit', incomeKeys())" [attr.aria-label]="'Show ' + s.name + ' transactions'"><span class="ic"><ion-icon [name]="s.icon"></ion-icon></span><span class="nm">{{ s.name }}</span><b>{{ s.pct }}%</b></button></li>
                    }
                  </ul>
                </div>
              </section>
            }
            <section class="nx-card" aria-label="Income by month">
              <h2>Income by month</h2>
              <nx-month-bars [points]="months()" series="income" [selected]="months().length - 1 - offsetFromEnd()" (pick)="pickBar($event)" />
            </section>
            @if (inPayees().length) {
              <section aria-label="Received from">
                <div class="nx-section-head"><h2>Received from</h2></div>
                <div class="nx-card payees">
                  @for (p of inPayees(); track p.name; let i = $index) {
                    <div class="py"><span class="rank in">{{ i + 1 }}</span><span class="pn">{{ p.name }}<small class="nx-muted">{{ p.count }}×</small></span><b class="nx-in">{{ p.amount | inr }}</b></div>
                  }
                </div>
              </section>
            }
          }

          @case ('budgets') {
            <section aria-label="Budgets">
              <div class="nx-section-head"><h2>Budgets · {{ monthLabel() }}</h2><a routerLink="/finance/budgets">Manage</a></div>
              <div class="rings">
                @for (b of budgets(); track b.budget.id) {
                  <div class="nx-card ring" [class.over]="b.pct >= 100" [class.warn]="b.pct >= 80 && b.pct < 100">
                    <svg viewBox="0 0 64 64" role="img" [attr.aria-label]="b.name + ': ' + b.pct + '% used'">
                      <circle cx="32" cy="32" r="26" class="rb" />
                      <circle cx="32" cy="32" r="26" class="rf" [style.--p]="min(b.pct, 100)" transform="rotate(-90 32 32)" />
                    </svg>
                    <b class="rp">{{ b.pct }}%</b>
                    <span class="rn">{{ b.name }}</span>
                    <small class="nx-muted">{{ b.spent | inr }} of {{ b.limit | inr }}</small>
                    <small [class.nx-due]="b.left < 0">{{ b.left < 0 ? 'Over by ' : '' }}{{ abs(b.left) | inr }}{{ b.left < 0 ? '' : ' left' }}</small>
                  </div>
                } @empty {
                  <div class="nx-card empty-b">
                    <p class="nx-muted">No budgets yet. Set a monthly limit for all spending or for a category and see how much is left.</p>
                    <a class="nx-btn sm" routerLink="/finance/budgets">Set a budget</a>
                  </div>
                }
              </div>
            </section>
          }
        }
      </main>
      @if (picked(); as p) {
        <nx-slice-sheet [slice]="p.slice" [direction]="p.direction" [shownKeys]="p.shownKeys" [month]="month()" [monthLabel]="monthLabel()" (closed)="picked.set(null)" />
      }
    </ion-content>
  `,
  styles: `
    h2 { font: 600 16px var(--nx-font-display); margin: 0 0 12px; }
    .month { display: inline-flex; align-items: center; gap: 2px; border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 2px; background: var(--nx-surface); }
    .month span { display: inline-flex; align-items: center; gap: 4px; font: 600 12.5px var(--nx-font-body); padding: 0 2px; white-space: nowrap; }
    .month button { border: 0; background: none; color: var(--nx-ink); width: 26px; height: 28px; display: grid; place-items: center; border-radius: 8px; }
    .month button:disabled { opacity: .3; }
    .seg { position: relative; display: grid; grid-template-columns: repeat(4, 1fr); background: var(--nx-surface); border-radius: 16px; padding: 4px; box-shadow: var(--nx-shadow-card); }
    .seg .ind { position: absolute; top: 4px; bottom: 4px; left: 4px; width: calc((100% - 8px) / 4); border-radius: 12px; background: var(--nx-hero-gradient); box-shadow: 0 6px 14px rgba(var(--nx-primary-rgb), .3); transform: translateX(calc(var(--i) * 100%)); transition: transform .4s cubic-bezier(.34,1.4,.64,1); }
    .seg button { position: relative; z-index: 1; border: 0; background: none; padding: 9px 0; font: 600 12.5px var(--nx-font-body); color: var(--nx-muted); transition: color .25s; }
    .seg button.on { color: #fff; }
    .donut-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; align-items: center; }
    .big { font: 700 17px var(--nx-font-display); }
    .up { color: var(--nx-danger); font-weight: 600; display: inline-flex; align-items: center; gap: 2px; }
    .down { color: var(--nx-success); font-weight: 600; display: inline-flex; align-items: center; gap: 2px; }
    .mid small { font-size: 10.5px; }
    .legend { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .legend li { display: flex; align-items: center; gap: 8px; font-size: 12.5px; animation: nx-rise .4s both; }
    .legend li:nth-child(2) { animation-delay: .06s; } .legend li:nth-child(3) { animation-delay: .12s; } .legend li:nth-child(4) { animation-delay: .18s; } .legend li:nth-child(5) { animation-delay: .24s; } .legend li:nth-child(6) { animation-delay: .3s; }
    .lg { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: none; padding: 2px 0; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: 8px; }
    .lg:active { background: var(--nx-surface-2); }
    .chev { flex: none; color: var(--nx-muted); font-size: 16px; margin-left: -4px; }
    .legend .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ic { flex: none; width: 24px; height: 24px; border-radius: 8px; display: grid; place-items: center; color: #fff; background: var(--c); font-size: 13px; }
    .ic.big { width: 40px; height: 40px; border-radius: 13px; font-size: 19px; box-shadow: 0 6px 14px color-mix(in srgb, var(--c) 35%, transparent); }
    .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
    .head h2 { margin: 0; }
    .toggle { display: flex; gap: 4px; }
    .toggle button { border: 0; border-radius: 999px; padding: 6px 12px; font: 600 12px var(--nx-font-body); background: var(--nx-surface-2); color: var(--nx-muted); transition: background .25s, color .25s; }
    .toggle button.on { background: var(--nx-primary); color: var(--nx-primary-contrast); }
    .cat .amt { display: grid; grid-template-columns: 70px auto; gap: 2px 8px; align-items: center; justify-items: end; }
    .cat .amt b { grid-column: 1 / -1; font-size: 14px; }
    .pbar { width: 70px; height: 6px; border-radius: 3px; background: var(--nx-surface-2); overflow: hidden; }
    .pbar i { display: block; height: 100%; border-radius: 3px; background: var(--c); }
    .cat small { font-size: 11px; color: var(--nx-muted); }
    .empty { margin: 0; font-size: 13px; }
    .link { border: 0; background: none; color: var(--nx-primary); font: 600 13px var(--nx-font-body); }
    .tot { display: flex; flex-direction: column; gap: 4px; }
    .tot small { opacity: .85; font-size: 12.5px; }
    .huge { font: 700 30px var(--nx-font-display); }
    .tot.green { background: linear-gradient(135deg, #047857, #10b981 60%, #34d399); box-shadow: 0 14px 30px rgba(4, 120, 87, .28); }
    .payees { display: flex; flex-direction: column; gap: 10px; }
    .py { display: flex; align-items: center; gap: 10px; font-size: 13.5px; }
    .rank { width: 24px; height: 24px; border-radius: 8px; display: grid; place-items: center; background: var(--nx-primary-soft); color: var(--nx-primary); font: 700 11.5px var(--nx-font-body); }
    .rank.in { background: var(--nx-success-soft); color: var(--nx-success); }
    .pn { flex: 1; min-width: 0; display: flex; gap: 6px; align-items: baseline; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .rings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .ring { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; text-align: center; padding: 14px 10px; }
    .ring svg { width: 78px; height: 78px; }
    .ring circle { fill: none; stroke-width: 8; }
    .rb { stroke: var(--nx-surface-2); }
    .rf { stroke: var(--nx-success); stroke-linecap: round; stroke-dasharray: 163.4; stroke-dashoffset: calc(163.4 - 163.4 * var(--p) / 100); animation: ringfill 1s cubic-bezier(.2,.8,.2,1) both; }
    .warn .rf { stroke: var(--nx-warning); }
    .over .rf { stroke: var(--nx-danger); }
    @keyframes ringfill { from { stroke-dashoffset: 163.4; } }
    .rp { position: absolute; top: 40px; font: 700 15px var(--nx-font-display); }
    .rn { font-weight: 600; font-size: 13.5px; margin-top: 4px; }
    .ring small { font-size: 11.5px; }
    .empty-b { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
    .empty-b p { margin: 0; font-size: 13px; }
  `,
})
export class AnalyticsPage implements OnInit {
  private readonly finance = inject(FinanceService);
  private readonly store = inject(DataStore);
  private readonly budgetSvc = inject(BudgetAlertService);

  /** ?tab=expenses | income | budgets */
  readonly tab = input<string>();
  readonly views = VIEWS;
  readonly view = signal<View>('overview');
  readonly viewIndex = computed(() => VIEWS.findIndex((v) => v.id === this.view()));
  readonly series = signal<'expense' | 'income'>('expense');
  /** Months back from this month (0 = this month). */
  readonly offset = signal(0);

  readonly month = computed(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth() + this.offset(), 1);
  });
  readonly monthLabel = computed(() => MONTH.format(this.month()));

  private readonly txns = computed(() => this.finance.transactions());
  private readonly expenses = computed(() => this.store.expenses.items());
  private readonly cats = computed(() => this.finance.categories());

  readonly spend = computed(() => spendBreakdown(this.month(), this.txns(), this.expenses(), this.cats()));
  readonly all = computed(() => allSpend(this.month(), this.txns(), this.expenses(), this.cats()));
  readonly topCats = computed(() => this.all().slices.slice(0, 5));
  readonly income = computed(() => incomeBreakdown(this.month(), this.txns(), this.cats()));
  /** The 12 months ending this month (bars); the chosen month is highlighted. */
  readonly months = computed(() => monthSeries(new Date(), 12, this.txns(), this.expenses()));
  readonly offsetFromEnd = computed(() => -this.offset());
  private readonly upToMonth = computed(() => monthSeries(this.month(), 2, this.txns(), this.expenses()));
  readonly expenseChange = computed(() => changeVsPrevious(this.upToMonth(), 'expense'));
  readonly incomeChange = computed(() => changeVsPrevious(this.upToMonth(), 'income'));
  readonly budgets = computed(() => {
    this.store.budgets.items();
    this.txns();
    this.expenses();
    return this.budgetSvc.statuses(budgetDay(this.month(), new Date()));
  });

  ngOnInit(): void {
    const t = this.tab();
    if (t && VIEWS.some((v) => v.id === t)) this.view.set(t as View);
    void this.finance.load();
    void this.store.expenses.load();
    void this.store.budgets.load();
  }

  /** The category whose transactions are open in the sheet. */
  readonly picked = signal<{ slice: Slice; direction: 'debit' | 'credit'; shownKeys: string[] } | null>(null);
  readonly spendKeys = computed(() => this.spend().slices.map((s) => s.key));
  readonly incomeKeys = computed(() => this.income().slices.map((s) => s.key));

  openSlice(slice: Slice, direction: 'debit' | 'credit', shownKeys: string[] = []): void {
    this.picked.set({ slice, direction, shownKeys });
  }

  readonly outPayees = computed(() => topPayees(this.month(), 'debit', this.txns()));
  readonly inPayees = computed(() => topPayees(this.month(), 'credit', this.txns()));

  shift(d: number): void {
    this.offset.update((o) => Math.max(-11, Math.min(0, o + d)));
  }

  pickBar(i: number): void {
    this.offset.set(i - (this.months().length - 1));
  }

  /** Whole-percent size of a change (the arrow shows its direction). */
  pct(n: number): number {
    return Math.round(Math.abs(n));
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  min(a: number, b: number): number {
    return Math.min(a, b);
  }
}
