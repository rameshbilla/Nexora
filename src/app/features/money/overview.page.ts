import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { todayIso } from '../../shared/domain/day-math';
import { DateRange, defaultReportBy, filterEntries, NO_MONEY_FILTERS, periodRange, PeriodKey, PERIODS, reportRows, totals } from '../../shared/domain/money-manager';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { InrPipe } from '../../shared/ui/pipes';
import { BankInterestService } from '../bank-interest/bank-interest.service';
import { ChitsService } from '../chits/chits.service';
import { LendingService } from '../lending/lending.service';
import { MoneyService } from './money.service';
import { ColumnsComponent, HBar, HBarsComponent } from './shared/fin-ui';

const PERIOD_KEY = 'nx.finance.overview.period';

/** Combined finance dashboard: daily money, chits, lending and bank interest for one period. */
@Component({
  selector: 'nx-finance-overview',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, InrPipe, ColumnsComponent, HBarsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content></ion-refresher-content></ion-refresher>
      <nx-back-header title="Finance overview" fallback="/tabs/home" />
      <main class="nx-page">
        <div class="periods" role="radiogroup" aria-label="Period">
          @for (p of periods; track p.key) {
            <button type="button" role="radio" [class.on]="period() === p.key" [attr.aria-checked]="period() === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>
          }
        </div>
        @if (period() === 'custom') {
          <div class="nx-grid-2">
            <div class="nx-field"><label for="o-from">From</label><input id="o-from" type="date" [value]="custom().from" [max]="today" (change)="setCustom('from', $any($event.target).value)" /></div>
            <div class="nx-field"><label for="o-to">To</label><input id="o-to" type="date" [value]="custom().to" [max]="today" (change)="setCustom('to', $any($event.target).value)" /></div>
          </div>
        }

        <section class="nx-hero hero">
          <span class="lbl">Net position now</span>
          <b class="big">{{ net() | inr }}</b>
          <span class="foot">Bank &amp; cash {{ money.balance() | inr }} + to collect {{ lending.lentTotals().pending | inr }} − you owe {{ lending.borrowedTotals().pending | inr }}@if (unlinkedInterest()) { + deposits {{ unlinkedInterest() | inr }} }</span>
          <div class="grid">
            <div><span>Income</span><b>{{ cash().income | inr }}</b></div>
            <div><span>Expenses</span><b>{{ cash().expense | inr }}</b></div>
            <div><span>Saved</span><b>{{ cash().savings | inr }}</b></div>
            <div><span>Interest earned</span><b>{{ interestIn() | inr }}</b></div>
          </div>
        </section>

        <div class="nx-section-head"><h2>Income vs expenses</h2><span class="muted">{{ rangeLabel() }}</span></div>
        <section class="nx-card"><nx-columns [data]="chart()" legendA="Income" legendB="Expenses" /></section>

        <div class="nx-section-head"><h2>Money in</h2></div>
        <section class="nx-card"><nx-hbars [bars]="inBars()" empty="Nothing came in during this period." /></section>
        <div class="nx-section-head"><h2>Money out</h2></div>
        <section class="nx-card"><nx-hbars [bars]="outBars()" empty="Nothing went out during this period." /></section>

        <div class="cards">
          <a class="nx-card mod" routerLink="/money">
            <span class="nx-tile blue"><ion-icon name="wallet-outline"></ion-icon></span>
            <b>Daily Money</b>
            <span>{{ cash().count }} entries · saved {{ cash().savings | inr }}</span>
          </a>
          <a class="nx-card mod" routerLink="/chits">
            <span class="nx-tile violet"><ion-icon name="people-outline"></ion-icon></span>
            <b>Chit Funds</b>
            <span>{{ chits.dashboard().active }} active · {{ chits.dashboard().monthlyCommitment | inr }}/month@if (chits.dashboard().overdue) { · <em class="nx-out">{{ chits.dashboard().overdue }} overdue</em> }</span>
          </a>
          <a class="nx-card mod" routerLink="/lending">
            <span class="nx-tile green"><ion-icon name="cash-outline"></ion-icon></span>
            <b>Lending</b>
            <span>Collect {{ lending.lentTotals().pending | inr }} · owe {{ lending.borrowedTotals().pending | inr }}@if (lending.lentTotals().overdueCount + lending.borrowedTotals().overdueCount) { · <em class="nx-out">{{ lending.lentTotals().overdueCount + lending.borrowedTotals().overdueCount }} overdue</em> }</span>
          </a>
          <a class="nx-card mod" routerLink="/bank-interest">
            <span class="nx-tile teal"><ion-icon name="business-outline"></ion-icon></span>
            <b>Bank Interest</b>
            <span>{{ bank.combined().today | inr }}/day · credited {{ bankInPeriod().credited | inr }} this period</span>
          </a>
        </div>

        <div class="nx-section-head"><h2>This period in detail</h2></div>
        <section class="nx-card facts">
          <div><span>Chit instalments paid</span><b>{{ chitPeriod().paid | inr }}</b></div>
          <div><span>Chit dividends</span><b>{{ chitPeriod().dividend | inr }}</b></div>
          <div><span>Collected from people (principal + interest)</span><b>{{ lendPeriod().collected | inr }}</b></div>
          <div><span>Interest received on lending</span><b class="nx-in">{{ lendPeriod().interestIn | inr }}</b></div>
          <div><span>Repaid on borrowings</span><b>{{ lendPeriod().repaid | inr }}</b></div>
          <div><span>Interest paid on borrowings</span><b class="nx-out">{{ lendPeriod().interestOut | inr }}</b></div>
          <div><span>Bank interest estimated</span><b>{{ bankInPeriod().estimated | inr }}</b></div>
          <div><span>Bank interest credited</span><b class="nx-in">{{ bankInPeriod().credited | inr }}</b></div>
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    .periods { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
    .periods button { flex: none; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 7px 13px; font: 500 13px var(--nx-font-body); cursor: pointer; }
    .periods button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .lbl { font-size: 13px; opacity: .85; }
    .big { font: 700 28px var(--nx-font-display); }
    .foot { font-size: 11.5px; opacity: .85; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .grid div { display: flex; flex-direction: column; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .grid span { font-size: 11.5px; opacity: .85; }
    .grid b { font: 600 14px var(--nx-font-display); }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .muted { font-size: 12px; color: var(--nx-muted); }
    .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .mod { display: flex; flex-direction: column; gap: 6px; text-decoration: none; color: var(--nx-ink); }
    .mod b { font: 600 14px var(--nx-font-display); }
    .mod span:last-child { font-size: 12px; color: var(--nx-muted); }
    .mod em { font-style: normal; }
    .facts { display: flex; flex-direction: column; gap: 8px; }
    .facts div { display: flex; justify-content: space-between; gap: 12px; font-size: 13.5px; }
    .facts span { color: var(--nx-muted); }
    .facts b { text-align: right; font-weight: 600; }
  `,
})
export class FinanceOverviewPage implements OnInit {
  readonly money = inject(MoneyService);
  readonly chits = inject(ChitsService);
  readonly lending = inject(LendingService);
  readonly bank = inject(BankInterestService);

  readonly today = todayIso();
  readonly periods = PERIODS;
  readonly period = signal<PeriodKey>(this.stored());
  /** ?period=today|week|month|last_month|year (from Reports); not remembered. */
  readonly periodParam = input<string | undefined>(undefined, { alias: 'period' });
  readonly custom = signal<DateRange>({ from: `${this.today.slice(0, 7)}-01`, to: this.today });
  readonly range = computed(() => periodRange(this.period(), this.today, this.custom()));
  private readonly inside = (d: string | null | undefined) => !!d && d >= this.range().from && d <= this.range().to;

  readonly inRange = computed(() => filterEntries(this.money.entries(), this.range(), NO_MONEY_FILTERS));
  readonly cash = computed(() => totals(this.inRange()));
  readonly chart = computed(() => reportRows(this.inRange(), this.range(), defaultReportBy(this.range())).map((r) => ({ label: r.label, a: r.income, b: r.expense })));

  readonly chitPeriod = computed(() => {
    let paid = 0;
    let dividend = 0;
    for (const r of this.chits.installments()) {
      if (this.inside(r.paid_on)) paid += r.paid_amount;
      if (this.inside(r.due_date)) dividend += r.dividend;
    }
    return { paid, dividend };
  });

  readonly lendPeriod = computed(() => {
    const kindOf = new Map(this.lending.records().map((r) => [r.id, r.kind]));
    const t = { collected: 0, interestIn: 0, repaid: 0, interestOut: 0 };
    for (const p of this.lending.payments()) {
      if (p.kind !== 'payment' || !this.inside(p.paid_on)) continue;
      if (kindOf.get(p.record_id) === 'lent') {
        t.collected += p.amount;
        t.interestIn += p.interest_part;
      } else if (kindOf.get(p.record_id) === 'borrowed') {
        t.repaid += p.amount;
        t.interestOut += p.interest_part;
      }
    }
    return t;
  });

  readonly bankInPeriod = computed(() => {
    const t = { estimated: 0, credited: 0 };
    for (const { acc } of this.bank.items()) {
      for (const d of this.bank.history(acc, this.range().to)) {
        if (d.date < this.range().from) continue;
        t.estimated += d.estimated;
        t.credited += d.credited;
      }
    }
    return t;
  });

  readonly interestIn = computed(() => this.lendPeriod().interestIn + this.bankInPeriod().credited);

  /** Interest-account balances not tied to a bank account already counted in "Bank & cash". */
  readonly unlinkedInterest = computed(() =>
    this.bank
      .items()
      .filter((i) => !i.acc.bank_account_id)
      .reduce((s, i) => s + i.totals.balance, 0),
  );
  readonly net = computed(() => this.money.balance() + this.lending.lentTotals().pending - this.lending.borrowedTotals().pending + this.unlinkedInterest());

  readonly inBars = computed<HBar[]>(() =>
    [
      { label: 'Income', amount: this.cash().income, color: 'green' as const },
      { label: 'Collected from people', amount: this.lendPeriod().collected, color: 'teal' as const, note: `${this.fmt(this.lendPeriod().interestIn)} interest` },
      { label: 'Bank interest credited', amount: this.bankInPeriod().credited, color: 'blue' as const },
      { label: 'Chit dividends', amount: this.chitPeriod().dividend, color: 'violet' as const },
    ].filter((b) => b.amount > 0),
  );

  readonly outBars = computed<HBar[]>(() =>
    [
      { label: 'Expenses', amount: this.cash().expense, color: 'orange' as const, note: 'includes chit payments added to Daily Money' },
      { label: 'Chit instalments', amount: this.chitPeriod().paid, color: 'violet' as const },
      { label: 'Repaid on borrowings', amount: this.lendPeriod().repaid, color: 'red' as const, note: `${this.fmt(this.lendPeriod().interestOut)} interest` },
    ].filter((b) => b.amount > 0),
  );

  readonly rangeLabel = computed(() => {
    const r = this.range();
    const f = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return r.from === r.to ? f(r.from) : `${f(r.from)} – ${f(r.to)}`;
  });

  ngOnInit(): void {
    const p = this.periodParam();
    if (p && p !== 'custom' && PERIODS.some((x) => x.key === p)) this.period.set(p as PeriodKey);
    void this.load();
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  load(force = false): Promise<unknown> {
    return Promise.all([this.money.load(force), this.chits.load(force), this.lending.load(force), this.bank.load(force)]).catch(() => undefined);
  }

  async refresh(ev: Event): Promise<void> {
    await this.load(true);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  setPeriod(p: PeriodKey): void {
    this.period.set(p);
    if (p !== 'custom') localStorage.setItem(PERIOD_KEY, p);
  }

  setCustom(k: 'from' | 'to', v: string): void {
    if (!v) return;
    this.custom.update((c) => {
      const n = { ...c, [k]: v };
      return n.from > n.to ? { from: n.to, to: n.from } : n;
    });
  }

  private fmt(p: number): string {
    return `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  }

  private stored(): PeriodKey {
    const v = localStorage.getItem(PERIOD_KEY) as PeriodKey | null;
    return v && PERIODS.some((p) => p.key === v) && v !== 'custom' ? v : 'month';
  }
}
