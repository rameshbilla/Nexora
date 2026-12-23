import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { csvBlob, deliverFile } from '../../core/native/file-export';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { budgetDay, budgetHistory } from '../../shared/domain/reports';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { BudgetAlertService } from '../finance/budget-alert.service';
import { ColumnsComponent } from '../money/shared/fin-ui';

/** Budgets month by month: limit vs spent per budget, and six months of total spending. */
@Component({
  selector: 'nx-budget-report',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ColumnsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Budget report" fallback="/reports">
        <a class="nx-icon-btn" routerLink="/finance/budgets" aria-label="Edit budgets"><ion-icon name="create-outline"></ion-icon></a>
        <button class="nx-icon-btn" type="button" (click)="csv()" [disabled]="!rows().length" aria-label="Download CSV"><ion-icon name="download-outline"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        <div class="monthnav">
          <button class="nx-icon-btn" type="button" (click)="shift(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
          <h2>{{ monthLabel() }}</h2>
          <button class="nx-icon-btn" type="button" (click)="shift(1)" [disabled]="isCurrent()" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
        </div>

        @if (!store.budgets.items().length) {
          <nx-empty-state icon="pie-chart-outline" title="No budgets yet" text="Set a monthly limit for all spending or a category, and get an alert before you cross it.">
            <a class="nx-btn sm" routerLink="/finance/budgets">Set a budget</a>
          </nx-empty-state>
        } @else {
          @if (summary(); as s) {
            <section class="nx-hero hero" aria-label="Budget summary">
              <span class="lbl">{{ isCurrent() ? 'Spent so far' : 'Spent' }} · {{ s.count }} budget{{ s.count === 1 ? '' : 's' }}</span>
              <b class="big">{{ s.spent | inr }} <small>of {{ s.limit | inr }}</small></b>
              <span class="foot">{{ s.over }} over · {{ s.warn }} near the limit · {{ s.ok }} on track</span>
            </section>
          }

          <div class="list" aria-label="Budgets this month">
            @for (b of rows(); track b.budget.id) {
              <div class="nx-card row">
                <div class="top"><b>{{ b.name }}</b><span [class.nx-out]="b.level === 'over'" [class.warn]="b.level === 'warn'">{{ b.pct }}%</span></div>
                <div class="track" role="progressbar" [attr.aria-valuenow]="b.pct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="b.name + ' ' + b.pct + '% used'">
                  <i [style.width.%]="b.pct > 100 ? 100 : b.pct" [class]="b.level"></i>
                </div>
                <div class="sub">
                  <span>{{ b.spent | inr }} of {{ b.limit | inr }}</span>
                  <span [class.nx-out]="b.left < 0">{{ b.left < 0 ? 'Over by ' : 'Left ' }}{{ (b.left < 0 ? -b.left : b.left) | inr }}</span>
                </div>
                @if (isCurrent() && b.left > 0) { <small class="nx-muted">About {{ b.perDayLeft | inr }} a day for the rest of the month</small> }
              </div>
            } @empty {
              <p class="nx-muted">No budget was set for this month.</p>
            }
          </div>

          <div class="nx-section-head"><h2>Last 6 months</h2></div>
          <section class="nx-card"><nx-columns [data]="history()" legendA="Spent" legendB="All-spending budget" colorA="var(--nx-primary)" colorB="var(--nx-line)" /></section>
          @if (!hasOverall()) { <p class="nx-muted small">Add an "All spending" budget to see the limit next to each month.</p> }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .monthnav { display: flex; align-items: center; justify-content: space-between; }
    .monthnav h2 { font: 600 17px var(--nx-font-display); margin: 0; }
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .hero .lbl { font-size: 13px; opacity: .85; }
    .hero .big { font: 700 28px var(--nx-font-display); }
    .hero .big small { font-size: 14px; font-weight: 500; opacity: .85; }
    .hero .foot { font-size: 12.5px; opacity: .85; }
    .list { display: flex; flex-direction: column; gap: 8px; }
    .row { display: flex; flex-direction: column; gap: 6px; }
    .top, .sub { display: flex; justify-content: space-between; gap: 8px; }
    .top b { font-size: 14.5px; }
    .sub { font-size: 12.5px; color: var(--nx-muted); }
    .warn { color: var(--nx-warning); font-weight: 600; }
    .track { height: 8px; border-radius: 4px; background: var(--nx-surface-2); overflow: hidden; }
    .track i { display: block; height: 100%; border-radius: 4px; background: var(--nx-success); }
    .track i.warn { background: var(--nx-warning); }
    .track i.over { background: var(--nx-danger); }
    .small { font-size: 12px; }
  `,
})
export class BudgetReportPage implements OnInit {
  readonly store = inject(DataStore);
  private readonly alerts = inject(BudgetAlertService);
  private readonly toast = inject(ToastService);

  private readonly now = new Date();
  readonly month = signal(new Date(this.now.getFullYear(), this.now.getMonth(), 1));
  readonly isCurrent = computed(() => this.month().getFullYear() === this.now.getFullYear() && this.month().getMonth() === this.now.getMonth());
  readonly monthLabel = computed(() => this.month().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }));

  readonly rows = computed(() => {
    // Read the collections so the page updates when they load.
    this.store.budgets.items();
    this.store.transactions.items();
    this.store.expenses.items();
    return this.alerts.statuses(budgetDay(this.month(), this.now));
  });
  readonly summary = computed(() => {
    const r = this.rows();
    if (!r.length) return null;
    // The "All spending" budget is the total when there is one; else category budgets add up.
    const overall = r.find((b) => !b.budget.category_id);
    const spent = overall ? overall.spent : r.reduce((s, b) => s + b.spent, 0);
    const limit = overall ? overall.limit : r.reduce((s, b) => s + b.limit, 0);
    return { count: r.length, spent, limit, over: r.filter((b) => b.level === 'over').length, warn: r.filter((b) => b.level === 'warn').length, ok: r.filter((b) => b.level === 'ok').length };
  });
  readonly history = computed(() =>
    budgetHistory(this.store.budgets.items(), this.store.transactions.items(), this.store.expenses.items(), this.month()).map((m) => ({
      label: m.label,
      a: m.spent,
      ...(m.limit !== null ? { b: m.limit } : {}),
    })),
  );
  readonly hasOverall = computed(() => this.history().some((h) => 'b' in h));

  ngOnInit(): void {
    void Promise.all([this.store.budgets.load(), this.store.transactions.load(), this.store.expenses.load(), this.store.categories.load()]).catch(() => undefined);
  }

  shift(delta: number): void {
    const m = this.month();
    const next = new Date(m.getFullYear(), m.getMonth() + delta, 1);
    if (next > this.now) return;
    this.month.set(next);
  }

  async csv(): Promise<void> {
    const m = this.month();
    const ym = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    const rows = [['Month', 'Budget', 'Limit (INR)', 'Spent (INR)', 'Used %', 'Status', 'Left (INR)']];
    for (const b of this.rows()) rows.push([ym, b.name, (b.limit / 100).toFixed(2), (b.spent / 100).toFixed(2), String(b.pct), b.level === 'over' ? 'Over' : b.level === 'warn' ? 'Near limit' : 'On track', (b.left / 100).toFixed(2)]);
    try {
      await deliverFile(csvBlob(rows), `budgets-${ym}.csv`, 'text/csv');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
