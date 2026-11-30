import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { budgetVsActual, byCategory, byMember, daily, filterExpenses } from '../../../../shared/domain/trip/reports';
import { TripActivity } from '../../../../shared/models/trips';
import { TripStore } from '../../state/trip.store';
import { BarListComponent, BarRow, ChartSlice, Column, ColumnChartComponent, DonutChartComponent, SERIES_COLORS } from '../../ui/charts';
import { activityText, category, dateTime } from '../../ui/format';

type Period = 'all' | 'today' | 'last3' | 'custom';

@Component({
  selector: 'nx-trip-overview',
  imports: [IonIcon, RouterLink, DonutChartComponent, BarListComponent, ColumnChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (s.me(); as me) {
      <section class="stats" aria-label="Your numbers">
        <div class="nx-card st"><span>You paid</span><b class="nx-amount">{{ s.money(mine().paid) }}</b></div>
        <div class="nx-card st"><span>Your share</span><b class="nx-amount">{{ s.money(mine().share) }}</b></div>
        <div class="nx-card st"><span>You'll receive</span><b class="nx-amount nx-in">{{ s.money(max0(mine().net)) }}</b></div>
        <div class="nx-card st"><span>You need to pay</span><b class="nx-amount nx-out">{{ s.money(max0(-mine().net)) }}</b></div>
      </section>
    }

    <section class="nx-card totals" aria-label="Trip totals">
      <div><span>Counted in balances</span><b>{{ s.money(s.sheet().totalCounted) }}</b></div>
      <div><span>Still owed between members</span><b>{{ s.money(outstanding()) }}</b></div>
      <div><span>People</span><b>{{ s.activeMembers().length }}</b></div>
      <div><span>Expenses</span><b>{{ s.liveExpenses().length }}</b></div>
      @if (s.sheet().totalUnpaid > 0) {
        <p class="unpaid"><ion-icon name="time-outline"></ion-icon> {{ s.money(s.sheet().totalUnpaid) }} recorded but not yet paid ({{ s.sheet().unpaidExpenseIds.length }}). It joins balances once marked paid.</p>
      }
    </section>

    @if (budget(); as b) {
      <section class="nx-card budget" aria-label="Budget">
        <div class="bh"><b>Budget</b><span [class.nx-out]="b.remaining < 0">{{ b.remaining >= 0 ? s.money(b.remaining) + ' left' : s.money(-b.remaining) + ' over' }}</span></div>
        <div class="meter" role="progressbar" [attr.aria-valuenow]="b.usedPct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="b.usedPct + '% of budget used'">
          <i [style.width.%]="min100(b.usedPct)" [class.over]="b.usedPct > 100"></i>
        </div>
        <span class="nx-muted small">{{ s.money(b.actual) }} of {{ s.money(b.budget) }} · {{ b.usedPct }}%</span>
      </section>
    }

    <section class="filters" aria-label="Chart filters">
      <div class="nx-segment chips" role="tablist" aria-label="Period">
        @for (p of periods; track p.value) {
          <button type="button" role="tab" [class.active]="period() === p.value" [attr.aria-selected]="period() === p.value" (click)="period.set(p.value)">{{ p.label }}</button>
        }
      </div>
      @if (period() === 'custom') {
        <div class="nx-grid-2">
          <div class="nx-field"><label for="ov-from">From</label><input id="ov-from" type="date" [value]="from()" (change)="from.set($any($event.target).value)" /></div>
          <div class="nx-field"><label for="ov-to">To</label><input id="ov-to" type="date" [value]="to()" (change)="to.set($any($event.target).value)" /></div>
        </div>
      }
      <div class="nx-field">
        <label for="ov-member">Member</label>
        <select id="ov-member" (change)="member.set($any($event.target).value || null)">
          <option value="">Everyone</option>
          @for (m of s.members(); track m.id) { <option [value]="m.id">{{ s.name(m.id) }}</option> }
        </select>
      </div>
    </section>

    @if (filtered().length) {
      <section class="nx-card" aria-label="Expenses by category">
        <h3>By category{{ member() ? ' · ' + s.name(member()) + "'s share" : '' }}</h3>
        <nx-donut [slices]="categorySlices()" [centerTop]="s.money(categoryTotal())" centerBottom="total" />
      </section>

      <section class="nx-card" aria-label="Expenses by member">
        <h3>By member</h3>
        <p class="nx-muted small">Bar: amount paid · line: their share</p>
        <nx-bar-list [rows]="memberRows()" />
      </section>

      <section class="nx-card" aria-label="Daily spending">
        <h3>Daily spending</h3>
        <nx-columns [cols]="dailyCols()" [refValue]="dailyBudget()" [refLabel]="dailyBudget() ? 'daily budget' : ''" />
      </section>

      @if (budgetRows().length) {
        <section class="nx-card" aria-label="Budget versus actual">
          <h3>Budget vs actual</h3>
          <p class="nx-muted small">Bar: spent · line: budget</p>
          <nx-bar-list [rows]="budgetRows()" />
        </section>
      }
    } @else {
      <div class="nx-card empty"><ion-icon name="receipt-outline"></ion-icon><span>No expenses {{ period() === 'all' && !member() ? 'yet' : 'for this filter' }}.
        @if (s.canEdit() && period() === 'all') { <a [routerLink]="['/trips', s.tripId(), 'expenses', 'new']">Add the first one</a> }</span></div>
    }

    <div class="nx-section-head"><h2>Recent activity</h2>
      @if (s.activity().length > 6) { <button class="link" type="button" (click)="allActivity.set(!allActivity())">{{ allActivity() ? 'Show less' : 'See all' }}</button> }
    </div>
    <ol class="timeline" aria-label="Trip activity">
      @for (a of activity(); track a.id) {
        <li><span class="dot" [class]="'dot ' + a.entity_type"></span><div><span>{{ text(a) }}</span><time class="nx-muted">{{ when(a.created_at) }}</time></div></li>
      } @empty {
        <li class="nx-muted">Nothing yet.</li>
      }
    </ol>
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 14px; }
    h3 { font: 600 15px var(--nx-font-display); margin: 0 0 12px; }
    .small { font-size: 12px; margin: -8px 0 10px; display: block; }
    .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .st { display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; }
    .st span { font-size: 12px; color: var(--nx-muted); }
    .st b { font-size: 17px; }
    .totals { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; }
    .totals div { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--nx-muted); }
    .totals b { font: 600 15px var(--nx-font-display); color: var(--nx-ink); font-variant-numeric: tabular-nums; }
    .unpaid { grid-column: 1 / -1; margin: 0; font-size: 12px; color: var(--nx-warning); display: flex; gap: 6px; align-items: flex-start; }
    .budget { display: flex; flex-direction: column; gap: 8px; }
    .bh { display: flex; justify-content: space-between; font-size: 14px; }
    .meter { height: 10px; border-radius: 5px; background: var(--nx-surface-2); overflow: hidden; }
    .meter i { display: block; height: 100%; background: var(--nx-primary); border-radius: 5px; }
    .meter i.over { background: var(--nx-danger); }
    .budget .small { margin: 0; }
    .filters { display: flex; flex-direction: column; gap: 10px; }
    .chips button { flex: 0 0 auto; padding: 6px 14px; font-size: 13px; }
    .empty { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .empty ion-icon { font-size: 22px; color: var(--nx-muted); }
    .timeline { list-style: none; margin: 0; padding: 0 0 0 4px; display: flex; flex-direction: column; gap: 12px; }
    .timeline li { display: flex; gap: 12px; font-size: 13.5px; }
    .timeline li > div { display: flex; flex-direction: column; gap: 2px; }
    .timeline time { font-size: 11.5px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; margin-top: 4px; flex: none; background: var(--nx-primary); }
    .dot.member { background: var(--nx-tile-teal); } .dot.settlement { background: var(--nx-tile-green); } .dot.trip { background: var(--nx-tile-amber); }
    .link { background: none; border: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    :host { padding-bottom: 72px; }
  `,
})
export class OverviewTabComponent {
  readonly s = inject(TripStore);
  readonly period = signal<Period>('all');
  readonly from = signal('');
  readonly to = signal('');
  readonly member = signal<string | null>(null);
  readonly allActivity = signal(false);
  readonly periods: { value: Period; label: string }[] = [
    { value: 'all', label: 'Whole trip' },
    { value: 'today', label: 'Today' },
    { value: 'last3', label: 'Last 3 days' },
    { value: 'custom', label: 'Dates…' },
  ];

  readonly mine = computed(() => this.s.myBalance() ?? { paid: 0, share: 0, net: 0 });
  readonly outstanding = computed(() => this.s.sheet().members.reduce((sum, m) => sum + Math.max(0, -m.net), 0));

  private readonly range = computed<{ from: Date | null; to: Date | null }>(() => {
    const now = new Date();
    const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    switch (this.period()) {
      case 'today':
        return { from: startOf(now), to: null };
      case 'last3':
        return { from: new Date(startOf(now).getTime() - 2 * 86_400_000), to: null };
      case 'custom':
        return { from: this.from() ? new Date(`${this.from()}T00:00:00`) : null, to: this.to() ? new Date(`${this.to()}T23:59:59.999`) : null };
      default:
        return { from: null, to: null };
    }
  });

  readonly filtered = computed(() => filterExpenses(this.s.liveExpenses(), { ...this.range(), memberId: this.member() }));

  readonly categorySlices = computed<ChartSlice[]>(() =>
    byCategory(this.filtered(), this.member()).map((c) => ({ label: category(c.key).label, value: c.amount, color: category(c.key).color, display: this.s.money(c.amount) })),
  );
  readonly categoryTotal = computed(() => this.categorySlices().reduce((s, c) => s + c.value, 0));

  readonly memberRows = computed<BarRow[]>(() =>
    byMember(this.filtered(), this.s.members().map((m) => m.id))
      .filter((r) => r.paid || r.share)
      .map((r, i) => ({ label: this.s.name(r.memberId), value: r.paid, marker: r.share, display: this.s.money(r.paid), sub: `Share ${this.s.money(r.share)}`, color: SERIES_COLORS[i % SERIES_COLORS.length] })),
  );

  readonly dailyCols = computed<Column[]>(() => {
    const t = this.s.trip();
    if (!t) return [];
    const r = this.range();
    const dates = this.filtered().map((e) => new Date(e.spent_at).getTime());
    const from = r.from ?? new Date(Math.min(new Date(`${t.start_date}T00:00:00`).getTime(), ...dates));
    const to = r.to ?? new Date(Math.max(Math.min(Date.now(), new Date(`${t.end_date}T23:59:59`).getTime()), ...dates));
    const fmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
    return daily(this.filtered(), from, to).map((d) => ({ key: d.day, label: fmt.format(new Date(`${d.day}T00:00:00`)), value: d.amount, display: this.s.money(d.amount) }));
  });

  readonly budget = computed(() => {
    const t = this.s.trip();
    return t?.budget ? budgetVsActual(this.s.liveExpenses(), [], t.budget)[0] : null;
  });

  readonly dailyBudget = computed(() => {
    const t = this.s.trip();
    if (!t?.budget || this.member()) return null;
    const days = Math.round((new Date(`${t.end_date}T00:00:00`).getTime() - new Date(`${t.start_date}T00:00:00`).getTime()) / 86_400_000) + 1;
    return Math.round(t.budget / Math.max(1, days));
  });

  readonly budgetRows = computed<BarRow[]>(() =>
    budgetVsActual(this.filtered(), this.s.budgets(), null)
      .filter((b) => b.category)
      .map((b) => ({ label: category(b.category!).label, value: b.actual, marker: b.budget, display: `${this.s.money(b.actual)} / ${this.s.money(b.budget)}`, color: b.actual > b.budget ? 'red' : category(b.category!).color })),
  );

  readonly activity = computed(() => (this.allActivity() ? this.s.activity() : this.s.activity().slice(0, 6)));

  text(a: TripActivity) {
    const amount = (a.after?.['amount_base'] ?? a.before?.['amount_base']) as number | undefined;
    return activityText(a.action, a.actor_name, a.summary, typeof amount === 'number' ? this.s.money(amount) : null);
  }

  when(iso: string) {
    return dateTime(iso);
  }

  max0(v: number) {
    return Math.max(0, v);
  }

  min100(v: number) {
    return Math.min(100, v);
  }
}
