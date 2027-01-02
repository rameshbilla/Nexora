import { ChangeDetectionStrategy, Component, computed, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { deliverFile } from '../../../core/native/file-export';
import { billAnalytics, filterBills, monthEnd, monthOf, monthStart, shiftMonth } from '../../../shared/domain/bills-manager';
import { longDate } from '../../../shared/domain/dates';
import { XLSX_MIME, xlsxBytes } from '../../../shared/domain/xlsx';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { DonutChartComponent } from '../../../shared/ui/donut-chart.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe } from '../../../shared/ui/pipes';
import { ColumnsComponent, HBarsComponent } from '../../money/shared/fin-ui';
import { financePdf, saveExport } from '../../money/shared/finance-export';
import { reportPdf, reportXlsx } from './bills-export';
import { BillsScreen } from './bills-ui';

type Range = '1' | '3' | '6' | '12' | 'year' | 'custom';

@Component({
  selector: 'nx-bills-analytics',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, DonutChartComponent, ColumnsComponent, HBarsComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <nx-back-header title="Bill analytics" fallback="/bills" />
      <main class="nx-page">
        <div class="nx-chips" role="group" aria-label="Period">@for (r of ranges; track r.key) { <button type="button" [class.on]="range() === r.key" [attr.aria-pressed]="range() === r.key" (click)="range.set(r.key)">{{ r.label }}</button> }</div>
        @if (range() === 'custom') {
          <div class="nx-grid-2">
            <div class="nx-field"><label for="ba-from">From</label><input id="ba-from" type="date" [value]="from()" (change)="customFrom.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="ba-to">To</label><input id="ba-to" type="date" [value]="to()" (change)="customTo.set($any($event.target).value)" /></div>
          </div>
        }
        <p class="nx-muted small">Bills due {{ text(from()) }} to {{ text(to()) }}</p>
        @if (!ready() && !svc.views().length) {
          <nx-skeleton-list />
        } @else if (!a().totals.count) {
          <nx-empty-state icon="bar-chart-outline" title="Nothing to show" text="There are no bills due in this period."><a class="nx-btn sm" routerLink="/bills/new">Add a bill</a></nx-empty-state>
        } @else {
          <section class="nx-hero stack">
            <span>{{ a().totals.count }} {{ a().totals.count === 1 ? 'bill' : 'bills' }}<b class="nx-amount big">{{ a().totals.total | inr }}</b></span>
            <span class="small">Average {{ a().averageMonth | inr }} a month{{ trend() }}</span>
          </section>
          <section class="nx-card stack"><h2>Billed and paid by month</h2><nx-columns [data]="months()" colorA="var(--nx-primary)" colorB="var(--nx-success)" legendA="Billed" legendB="Paid" /></section>
          <section class="nx-card stack"><h2>By year</h2>
            @for (y of a().years; track y.year) { <div class="line"><span>{{ y.year }}</span><b>{{ y.billed | inr }}</b><span class="nx-muted small">paid {{ y.paid | inr }}</span></div> }</section>
          <section class="nx-card stack"><h2>Paid and pending</h2>
            <div class="split">
              <nx-donut [slices]="paidSlices()"><b>{{ a().totals.pct }}%</b><small>paid</small></nx-donut>
              <dl class="nx-kv"><dt><i class="ok"></i>Paid</dt><dd>{{ a().totals.paid | inr }}</dd><dt><i class="warn"></i>Pending</dt><dd>{{ a().totals.pending - a().totals.overdue | inr }}</dd><dt><i class="bad"></i>Overdue</dt><dd>{{ a().totals.overdue | inr }}</dd></dl>
            </div></section>
          <section class="nx-card stack"><h2>Highest categories</h2><nx-hbars [bars]="cats()" /></section>
          <section class="nx-card stack"><h2>Recurring and one-time</h2><nx-hbars [bars]="kinds()" /></section>
          <div class="nx-grid-2">
            <button class="nx-btn outline" type="button" (click)="pdf()" [disabled]="busy()"><ion-icon name="document-text-outline"></ion-icon> PDF</button>
            <button class="nx-btn outline" type="button" (click)="excel()" [disabled]="busy()"><ion-icon name="grid-outline"></ion-icon> Excel</button>
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .big { display: block; font-size: 30px; }
    .split { display: flex; align-items: center; gap: 18px; }
    .split nx-donut { width: 130px; flex: none; }
    .split dl { flex: 1; min-width: 0; margin: 0; }
    .split i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; }
    i.ok { background: var(--nx-success); } i.warn { background: var(--nx-warning); } i.bad { background: var(--nx-danger); }
    .line { display: flex; align-items: baseline; gap: 10px; }
    .line b { margin-left: auto; }
  `,
})
export class BillsAnalyticsPage extends BillsScreen implements OnInit {
  readonly ranges: { key: Range; label: string }[] = [{ key: '1', label: 'This month' }, { key: '3', label: '3 months' }, { key: '6', label: '6 months' }, { key: '12', label: '12 months' }, { key: 'year', label: 'This year' }, { key: 'custom', label: 'Choose dates' }];
  readonly range = signal<Range>('6');
  readonly customFrom = signal(monthStart(monthOf(this.today)));
  readonly customTo = signal(monthEnd(monthOf(this.today)));
  readonly from = computed(() => {
    const r = this.range();
    const ym = monthOf(this.today);
    return r === 'custom' ? this.customFrom() : r === 'year' ? `${ym.slice(0, 4)}-01-01` : monthStart(shiftMonth(ym, 1 - Number(r)));
  });
  readonly to = computed(() => (this.range() === 'custom' ? this.customTo() : this.range() === 'year' ? `${this.today.slice(0, 4)}-12-31` : monthEnd(monthOf(this.today))));
  readonly a = computed(() => billAnalytics(this.svc.views(), this.svc.categories(), this.from(), this.to()));
  readonly months = computed(() => this.a().months.map((m) => ({ label: shortMonth(m.ym), a: m.billed, b: m.paid })));
  readonly cats = computed(() => this.a().categories.slice(0, 10).map((c) => ({ label: c.name, amount: c.amount, color: c.color, note: `${c.pct}%` })));
  readonly kinds = computed(() => [{ label: 'Recurring', amount: this.a().recurring, color: 'blue' as const }, { label: 'One-time', amount: this.a().oneTime, color: 'teal' as const }]);
  readonly paidSlices = computed(() => {
    const t = this.a().totals;
    return [{ name: 'Paid', amount: t.paid, color: 'var(--nx-success)' }, { name: 'Pending', amount: t.pending - t.overdue, color: 'var(--nx-warning)' }, { name: 'Overdue', amount: t.overdue, color: 'var(--nx-danger)' }]
      .filter((s) => s.amount > 0)
      .map((s) => ({ ...s, pct: Math.round((s.amount / Math.max(1, t.paid + t.pending)) * 100) }));
  });
  readonly trend = computed(() => {
    const t = this.a().trendPct;
    if (t === null) return '';
    const [prev, last] = this.a().months.filter((m) => m.billed > 0).slice(-2).map((m) => shortMonth(m.ym));
    return t === 0 ? `. ${last} is the same as ${prev}.` : `. ${last} is ${Math.abs(t)}% ${t > 0 ? 'higher' : 'lower'} than ${prev}.`;
  });

  ngOnInit(): void {
    void this.open();
  }
  text(d: string): string {
    return d ? longDate(d) : '';
  }
  private report() {
    const views = filterBills(this.svc.views(), { from: this.from(), to: this.to() }, this.svc.categories());
    const ids = new Set(views.map((v) => v.bill.id));
    return { views, payments: this.svc.payments().filter((p) => ids.has(p.view.bill.id)), cats: this.svc.categories(), a: this.a() };
  }
  private name(): string {
    return `Nexora bills ${this.from()} to ${this.to()}`;
  }
  async pdf(): Promise<void> {
    await this.act(async () => saveExport('pdf', this.name(), await financePdf('Bills report', `${this.text(this.from())} to ${this.text(this.to())}`, reportPdf(this.report()))));
  }
  async excel(): Promise<void> {
    await this.act(() => deliverFile(new Blob([xlsxBytes(reportXlsx(this.report()))], { type: XLSX_MIME }), `${this.name()}.xlsx`, XLSX_MIME));
  }
}

function shortMonth(ym: string): string {
  return new Date(`${ym}-15`).toLocaleString('en-IN', { month: 'short' });
}
