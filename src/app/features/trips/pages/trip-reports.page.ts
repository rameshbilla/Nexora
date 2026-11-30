import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { budgetVsActual, byCategory, byMember, daily, filterExpenses } from '../../../shared/domain/trip/reports';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { TripExportService } from '../data/trip-export';
import { TripStore } from '../state/trip.store';
import { BarListComponent, BarRow, ChartSlice, Column, ColumnChartComponent, DonutChartComponent, SERIES_COLORS } from '../ui/charts';
import { tripErrorMessage } from '../ui/errors';
import { category } from '../ui/format';

@Component({
  selector: 'nx-trip-reports',
  imports: [IonContent, IonIcon, BackHeaderComponent, DonutChartComponent, BarListComponent, ColumnChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Reports" [fallback]="'/trips/' + id()" />
      <main class="nx-page">
        <section class="nx-card exports" aria-label="Export">
          <h2>Export &amp; share</h2>
          <div class="grid">
            <button class="nx-btn sm outline" type="button" (click)="run('pdf')" [disabled]="!!busy()"><ion-icon name="document-text-outline"></ion-icon> {{ busy() === 'pdf' ? 'Making PDF…' : 'PDF report' }}</button>
            <button class="nx-btn sm outline" type="button" (click)="run('csv')" [disabled]="!!busy()"><ion-icon name="grid-outline"></ion-icon> Expenses CSV</button>
            <button class="nx-btn sm outline" type="button" (click)="run('csv2')" [disabled]="!!busy()"><ion-icon name="swap-horizontal-outline"></ion-icon> Settlements CSV</button>
            <button class="nx-btn sm outline" type="button" (click)="run('share')" [disabled]="!!busy()"><ion-icon name="share-social-outline"></ion-icon> Share summary</button>
          </div>
        </section>

        <section class="filters">
          <div class="nx-grid-2">
            <div class="nx-field"><label for="rp-from">From</label><input id="rp-from" type="date" [value]="from()" (change)="from.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="rp-to">To</label><input id="rp-to" type="date" [value]="to()" (change)="to.set($any($event.target).value)" /></div>
          </div>
          <div class="nx-field"><label for="rp-member">Report for</label>
            <select id="rp-member" (change)="member.set($any($event.target).value || null)">
              <option value="">Whole group</option>
              @for (m of s.members(); track m.id) { <option [value]="m.id">{{ s.name(m.id) }}</option> }
            </select></div>
          <label class="chk"><input type="checkbox" [checked]="includeUnpaid()" (change)="includeUnpaid.set($any($event.target).checked)" /> Include expenses not yet paid</label>
        </section>

        <section class="nx-card">
          <h2>{{ member() ? s.name(member()) + ': share by category' : 'By category' }}</h2>
          @if (cats().length) {
            <nx-donut [slices]="cats()" [centerTop]="s.money(catTotal())" [centerBottom]="list().length + ' expenses'" />
            <table class="t">
              <thead><tr><th scope="col">Category</th><th scope="col">Count</th><th scope="col">Amount</th></tr></thead>
              <tbody>@for (c of catRows(); track c.key) { <tr><th scope="row">{{ c.label }}</th><td>{{ c.count }}</td><td>{{ s.money(c.amount) }}</td></tr> }</tbody>
            </table>
          } @else { <p class="nx-muted">No expenses in this range.</p> }
        </section>

        @if (member(); as mid) {
          <section class="nx-card">
            <h2>{{ s.name(mid) }}: summary</h2>
            <dl class="nx-kv">
              <dt>Expenses shared</dt><dd>{{ memberSummary().count }}</dd>
              <dt>Paid in this range</dt><dd>{{ s.money(memberSummary().paid) }}</dd>
              <dt>Share in this range</dt><dd>{{ s.money(memberSummary().share) }}</dd>
              <dt>Overall balance</dt><dd [class.nx-in]="(s.balanceOf(mid)?.net ?? 0) > 0" [class.nx-out]="(s.balanceOf(mid)?.net ?? 0) < 0">{{ s.money(s.balanceOf(mid)?.net ?? 0) }}</dd>
            </dl>
          </section>
        } @else {
          <section class="nx-card">
            <h2>By member</h2>
            <nx-bar-list [rows]="memberRows()" />
          </section>
        }

        <section class="nx-card">
          <h2>Daily spending</h2>
          @if (days().length) { <nx-columns [cols]="days()" /> } @else { <p class="nx-muted">No dates in range.</p> }
          @if (topDay(); as d) { <p class="nx-muted small">Highest: {{ d.label }}, {{ d.display }}. Daily average {{ s.money(avgDay()) }}.</p> }
        </section>

        @if (budgets().length) {
          <section class="nx-card">
            <h2>Budget vs actual</h2>
            <nx-bar-list [rows]="budgets()" />
          </section>
        }
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font: 600 15px var(--nx-font-display); margin: 0 0 12px; }
    .exports .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .exports .nx-btn { width: 100%; }
    .filters { display: flex; flex-direction: column; gap: 10px; }
    .chk { display: flex; gap: 8px; align-items: center; font-size: 13.5px; }
    .chk input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .t { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; font-variant-numeric: tabular-nums; }
    .t th, .t td { padding: 7px 4px; border-bottom: 1px solid var(--nx-line); text-align: right; }
    .t th:first-child { text-align: left; font-weight: 500; }
    .t thead th { font-size: 11.5px; color: var(--nx-muted); font-weight: 500; }
    .small { font-size: 12px; margin: 10px 0 0; }
  `,
})
export class TripReportsPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly exp = inject(TripExportService);
  private readonly toast = inject(ToastService);
  readonly id = input.required<string>();
  readonly from = signal('');
  readonly to = signal('');
  readonly member = signal<string | null>(null);
  readonly includeUnpaid = signal(true);
  readonly busy = signal<string | null>(null);

  readonly list = computed(() =>
    filterExpenses(this.s.liveExpenses(), {
      from: this.from() ? new Date(`${this.from()}T00:00:00`) : null,
      to: this.to() ? new Date(`${this.to()}T23:59:59.999`) : null,
      memberId: this.member(),
      includeUnpaid: this.includeUnpaid(),
    }),
  );

  readonly catRows = computed(() => byCategory(this.list(), this.member()).map((c) => ({ ...c, label: category(c.key).label })));
  readonly cats = computed<ChartSlice[]>(() => this.catRows().map((c) => ({ label: c.label, value: c.amount, color: category(c.key).color, display: this.s.money(c.amount) })));
  readonly catTotal = computed(() => this.catRows().reduce((s, c) => s + c.amount, 0));

  readonly memberRows = computed<BarRow[]>(() =>
    byMember(this.list(), this.s.members().map((m) => m.id))
      .filter((r) => r.paid || r.share)
      .map((r, i) => ({ label: this.s.name(r.memberId), value: r.paid, marker: r.share, display: this.s.money(r.paid), sub: `Share ${this.s.money(r.share)} · ${r.paid - r.share >= 0 ? 'ahead' : 'behind'} ${this.s.money(Math.abs(r.paid - r.share))}`, color: SERIES_COLORS[i % SERIES_COLORS.length] })),
  );

  readonly memberSummary = computed(() => {
    const id = this.member();
    const r = byMember(this.list(), id ? [id] : []).find((x) => x.memberId === id) ?? { paid: 0, share: 0 };
    return { ...r, count: this.list().filter((e) => e.splits.some((x) => x.member_id === id)).length };
  });

  readonly days = computed<Column[]>(() => {
    const t = this.s.trip();
    const l = this.list();
    if (!t) return [];
    const times = l.map((e) => new Date(e.spent_at).getTime());
    const from = this.from() ? new Date(`${this.from()}T00:00:00`) : new Date(Math.min(new Date(`${t.start_date}T00:00:00`).getTime(), ...times));
    const to = this.to() ? new Date(`${this.to()}T00:00:00`) : new Date(Math.max(Math.min(Date.now(), new Date(`${t.end_date}T00:00:00`).getTime()), ...times));
    const fmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
    const scope = this.member();
    const rows = scope ? l.map((e) => ({ ...e, amount_base: e.splits.find((x) => x.member_id === scope)?.share_base ?? 0 })) : l;
    return daily(rows, from, to).map((d) => ({ key: d.day, label: fmt.format(new Date(`${d.day}T00:00:00`)), value: d.amount, display: this.s.money(d.amount) }));
  });
  readonly topDay = computed(() => [...this.days()].sort((a, b) => b.value - a.value)[0] ?? null);
  readonly avgDay = computed(() => (this.days().length ? Math.round(this.days().reduce((s, d) => s + d.value, 0) / this.days().length) : 0));

  readonly budgets = computed<BarRow[]>(() =>
    budgetVsActual(this.list(), this.s.budgets(), this.s.trip()?.budget ?? null).map((b) => ({
      label: b.category ? category(b.category).label : 'Whole trip',
      value: b.actual,
      marker: b.budget,
      display: `${this.s.money(b.actual)} / ${this.s.money(b.budget)}`,
      sub: b.remaining >= 0 ? `${this.s.money(b.remaining)} left` : `${this.s.money(-b.remaining)} over budget`,
      color: b.actual > b.budget ? 'red' : 'violet',
    })),
  );

  ngOnInit(): void {
    void this.s.open(this.id());
  }

  async run(kind: 'pdf' | 'csv' | 'csv2' | 'share') {
    this.busy.set(kind);
    try {
      if (kind === 'pdf') await this.exp.savePdf();
      if (kind === 'csv') await this.exp.saveCsv('expenses');
      if (kind === 'csv2') await this.exp.saveCsv('settlements');
      if (kind === 'share' && (await this.exp.shareSummary()) === 'copied') await this.toast.show('Summary copied to clipboard', 'success');
    } catch (e) {
      // Closing the share sheet rejects with "Share canceled": not an error for the user.
      if (!/cancel/i.test(String((e as Error)?.message ?? ''))) await this.toast.show(tripErrorMessage(e, 'Could not export.'), 'error');
    } finally {
      this.busy.set(null);
    }
  }
}
