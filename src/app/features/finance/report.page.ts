import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { deliverFile, shareText } from '../../core/native/file-export';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { monthLabel, shortDate } from '../../shared/domain/dates';
import { buildMonthReport } from '../../shared/domain/monthly-report';
import { countable } from '../../shared/domain/summary';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from './finance.service';
import { reportCsv, reportPdf, reportText } from './report-export';

@Component({
  selector: 'nx-report',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Monthly report" fallback="/tabs/finance" />
      <main class="nx-page">
        <div class="monthnav">
          <button class="nx-icon-btn" type="button" (click)="shift(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
          <h2>{{ label() }}</h2>
          <button class="nx-icon-btn" type="button" (click)="shift(1)" [disabled]="isCurrent()" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
        </div>

        @if (r(); as r) {
          <section class="nx-hero sum">
            <div><span class="k">Income</span><span class="nx-amount v">{{ r.income | inr }}</span></div>
            <div><span class="k">Spent</span><span class="nx-amount v">{{ r.expenses | inr }}</span></div>
            <div><span class="k">{{ r.saved >= 0 ? 'Saved' : 'Overspent' }}</span><span class="nx-amount v">{{ (r.saved < 0 ? -r.saved : r.saved) | inr }}</span></div>
            @if (r.savingsRate !== null) {
              <div class="rate"><span class="bar"><i [style.width.%]="r.savingsRate < 0 ? 0 : r.savingsRate > 100 ? 100 : r.savingsRate"></i></span><span>{{ r.savingsRate }}% of income kept</span></div>
            }
          </section>

          <div class="nx-grid-2">
            <div class="nx-card sm"><span class="nx-muted">vs last month</span>
              <b [class.nx-out]="(r.expenseChangePct ?? 0) > 0" [class.nx-in]="(r.expenseChangePct ?? 0) < 0">{{ r.expenseChangePct === null ? '—' : (r.expenseChangePct > 0 ? '+' : '') + r.expenseChangePct + '% spending' }}</b></div>
            <div class="nx-card sm"><span class="nx-muted">Daily average</span><b class="nx-amount">{{ r.dailyAverage | inr }}</b></div>
          </div>

          @if (r.highlights.length) {
            <section class="nx-card hl">
              <h3><ion-icon name="bulb-outline"></ion-icon> Highlights</h3>
              <ul>@for (h of r.highlights; track h) { <li>{{ h }}</li> }</ul>
            </section>
          }

          <div class="nx-section-head"><h2>By category</h2></div>
          <div class="nx-list">
            @for (c of r.categories; track c.name) {
              <div class="nx-card cat">
                <div class="top"><b>{{ c.name }}</b><span class="nx-amount">{{ c.amount | inr }}</span></div>
                <div class="track"><span [style.width.%]="c.sharePct"></span></div>
                <span class="nx-muted small">{{ c.sharePct }}% of spending
                  @if (c.changePct !== null) { · <span [class.nx-out]="c.changePct > 0" [class.nx-in]="c.changePct < 0">{{ c.changePct > 0 ? '+' : '' }}{{ c.changePct }}% vs last month</span> }</span>
              </div>
            } @empty {
              <nx-empty-state icon="pie-chart-outline" [title]="'No spending in ' + label()" />
            }
          </div>

          @if (r.budgets.length) {
            <div class="nx-section-head"><h2>Budgets</h2><a routerLink="/finance/budgets">Manage</a></div>
            <div class="nx-list">
              @for (b of r.budgets; track b.budget.id) {
                <div class="nx-row">
                  <span class="body"><span class="title">{{ b.name }}</span><span class="sub">{{ b.spent | inr }} of {{ b.limit | inr }}</span></span>
                  <span class="trail" [class.nx-out]="b.level === 'over'">{{ b.pct }}%</span>
                </div>
              }
            </div>
          }

          @if (r.payees.length) {
            <div class="nx-section-head"><h2>Top payees</h2></div>
            <div class="nx-list">
              @for (p of r.payees; track p.name) {
                <div class="nx-row"><span class="body"><span class="title">{{ p.name }}</span><span class="sub">{{ p.count }} payment{{ p.count === 1 ? '' : 's' }}</span></span><span class="trail">{{ p.amount | inr }}</span></div>
              }
            </div>
          }

          @if (r.biggest.length) {
            <div class="nx-section-head"><h2>Biggest spends</h2></div>
            <div class="nx-list">
              @for (t of r.biggest; track t.id) {
                <a class="nx-row" [routerLink]="['/finance/transactions', t.id]"><span class="body"><span class="title">{{ svc.describe(t).label }}</span><span class="sub">{{ date(t.txn_at) }}</span></span><span class="trail nx-out">−{{ t.amount | inr }}</span></a>
              }
            </div>
          }

          <section class="nx-card exp">
            <h3>Download or share</h3>
            <div class="nx-grid-3">
              <button class="nx-btn sm outline" type="button" (click)="pdf()" [disabled]="busy()"><ion-icon name="document-text-outline"></ion-icon> PDF</button>
              <button class="nx-btn sm outline" type="button" (click)="csv()" [disabled]="busy()"><ion-icon name="grid-outline"></ion-icon> Excel (CSV)</button>
              <button class="nx-btn sm outline" type="button" (click)="share()" [disabled]="busy()"><ion-icon name="share-social-outline"></ion-icon> Share</button>
            </div>
            <p class="nx-muted small">Files are made on this phone. The CSV lists all {{ r.transactionCount }} transactions of the month for your records, tax filing or CA.</p>
          </section>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .monthnav { display: flex; align-items: center; justify-content: space-between; }
    .monthnav h2 { font: 600 17px var(--nx-font-display); margin: 0; }
    .monthnav .nx-icon-btn:disabled { opacity: .35; }
    .sum { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding-bottom: 16px; }
    .sum > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .sum .k { font-size: 12px; opacity: .85; }
    .sum .v { font-size: 17px; overflow-wrap: anywhere; }
    .sum .rate { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
    .rate .bar { height: 8px; border-radius: 999px; background: rgba(255,255,255,.25); overflow: hidden; }
    .rate .bar i { display: block; height: 100%; background: #3cf0a0; border-radius: inherit; }
    .sm { display: flex; flex-direction: column; gap: 4px; padding: 12px; }
    .hl h3, .exp h3 { display: flex; gap: 6px; align-items: center; font: 600 14px var(--nx-font-display); margin: 0 0 8px; }
    .hl ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; }
    .cat { display: flex; flex-direction: column; gap: 6px; }
    .cat .top { display: flex; justify-content: space-between; gap: 8px; font-size: 14px; }
    .track { height: 8px; border-radius: 999px; background: var(--nx-surface-2); overflow: hidden; }
    .track span { display: block; height: 100%; border-radius: inherit; background: var(--nx-primary); }
    .small { font-size: 12px; margin: 8px 0 0; }
    .nx-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .nx-grid-3 .nx-btn { padding-inline: 6px; font-size: 12.5px; }
  `,
})
export class ReportPage implements OnInit {
  readonly svc = inject(FinanceService);
  private readonly store = inject(DataStore);
  private readonly toast = inject(ToastService);
  /** `?month=2026-11` (from the monthly notification); defaults to last month on the 1st–5th, else this month. */
  readonly monthQ = input<string | undefined>(undefined, { alias: 'month' });
  readonly offset = signal(0);
  readonly busy = signal(false);

  private readonly base = computed(() => {
    const q = /^(\d{4})-(\d{2})$/.exec(this.monthQ() ?? '');
    if (q) return new Date(+q[1], +q[2] - 1, 1);
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth() - (n.getDate() <= 5 ? 1 : 0), 1);
  });
  readonly month = computed(() => {
    const b = this.base();
    return new Date(b.getFullYear(), b.getMonth() + this.offset(), 1);
  });
  readonly label = computed(() => monthLabel(this.month()));
  readonly isCurrent = computed(() => {
    const n = new Date();
    return this.month().getFullYear() === n.getFullYear() && this.month().getMonth() === n.getMonth();
  });
  readonly r = computed(() =>
    buildMonthReport(this.month(), { transactions: this.svc.transactions(), expenses: this.store.expenses.items(), categories: this.svc.categories(), budgets: this.store.budgets.items() }),
  );

  ngOnInit(): void {
    void this.svc.load();
    void this.store.budgets.load();
  }

  shift(d: number) {
    if (d > 0 && this.isCurrent()) return;
    this.offset.update((o) => o + d);
  }

  date(iso: string) {
    return shortDate(iso);
  }

  private slug() {
    const m = this.month();
    return `nexora-${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
  }

  private async run(fn: () => Promise<unknown>) {
    this.busy.set(true);
    try {
      await fn();
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  pdf() {
    return this.run(async () => deliverFile(await reportPdf(this.r(), (t) => this.svc.describe(t).label), `${this.slug()}-report.pdf`, 'application/pdf'));
  }

  csv() {
    const m = this.month();
    const txns = this.svc.transactions().filter((t) => (countable(t) || t.status === 'suggested') && new Date(t.txn_at).getFullYear() === m.getFullYear() && new Date(t.txn_at).getMonth() === m.getMonth());
    return this.run(() =>
      deliverFile(
        reportCsv(txns, (t) => this.svc.describe(t).label, (id) => this.svc.categoryName(id), (id) => this.svc.accountFull(id) ?? 'Cash / other'),
        `${this.slug()}-transactions.csv`,
        'text/csv',
      ),
    );
  }

  share() {
    return this.run(async () => {
      if ((await shareText(`Money report ${this.label()}`, reportText(this.r()))) === 'copied') await this.toast.show('Summary copied', 'success');
    });
  }
}
