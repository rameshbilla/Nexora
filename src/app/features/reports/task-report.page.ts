import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { csvBlob, deliverFile } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { taskCsv, taskReport } from '../../shared/domain/reports';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { ColumnsComponent, HBarsComponent } from '../money/shared/fin-ui';
import { TasksService } from '../tasks/tasks.service';

type Range = 'week' | 'month' | 'last30' | 'year';
const RANGES: ReadonlyArray<{ key: Range; label: string }> = [
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'last30', label: 'Last 30 days' },
  { key: 'year', label: 'This year' },
];

/** Tasks done in a period: on time vs late, per day and category, and what is still open. */
@Component({
  selector: 'nx-task-report',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, ColumnsComponent, HBarsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Task report" fallback="/reports">
        <button class="nx-icon-btn" type="button" (click)="csv()" [disabled]="!r().done" aria-label="Download CSV"><ion-icon name="download-outline"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        <div class="seg" role="radiogroup" aria-label="Period">
          @for (x of ranges; track x.key) {
            <button type="button" role="radio" [class.on]="range() === x.key" [attr.aria-checked]="range() === x.key" (click)="range.set(x.key)">{{ x.label }}</button>
          }
        </div>

        @if (!svc.tasks().length && !svc.history().length) {
          <nx-empty-state icon="checkbox-outline" title="No tasks yet" text="Add tasks and tick them off; this report shows how you are doing.">
            <a class="nx-btn sm" routerLink="/tasks/new">Add a task</a>
          </nx-empty-state>
        } @else {
          <section class="nx-hero hero" aria-label="Tasks done">
            <span class="lbl">Done · {{ label() }}</span>
            <b class="big">{{ r().done }}</b>
            <span class="foot">@if (r().completionPct !== null) { {{ r().completionPct }}% of what was due · } {{ r().openInRange }} due and not done</span>
          </section>

          <div class="stats">
            <div class="nx-card"><span class="nx-muted">On time</span><b class="nx-in">{{ r().onTime }}</b></div>
            <div class="nx-card"><span class="nx-muted">Late</span><b [class.nx-out]="r().late > 0">{{ r().late }}</b></div>
            <div class="nx-card"><span class="nx-muted">No date</span><b>{{ r().undated }}</b></div>
            <a class="nx-card" routerLink="/tasks"><span class="nx-muted">Overdue now</span><b [class.nx-out]="r().overdueNow > 0">{{ r().overdueNow }}</b></a>
          </div>

          <div class="nx-section-head"><h2>Done per day</h2></div>
          <section class="nx-card"><nx-columns [data]="columns()" [currency]="false" legendA="Done" colorA="var(--nx-primary)" /></section>

          <div class="nx-section-head"><h2>By category</h2></div>
          <section class="nx-card"><nx-hbars [bars]="bars()" [currency]="false" empty="Nothing done in this period." /></section>
          <p class="nx-muted small">On time means done on or before the date it was due. Times you tick off a repeating task each count once.</p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .seg button { padding: 9px 2px; border-radius: 12px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .seg button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .hero .lbl { font-size: 13px; opacity: .85; }
    .hero .big { font: 700 34px var(--nx-font-display); }
    .hero .foot { font-size: 12.5px; opacity: .85; }
    .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    .stats > * { display: flex; flex-direction: column; gap: 2px; padding: 10px; text-decoration: none; color: inherit; }
    .stats span { font-size: 11.5px; }
    .stats b { font-size: 20px; }
    .small { font-size: 12px; }
  `,
})
export class TaskReportPage implements OnInit {
  readonly svc = inject(TasksService);
  private readonly toast = inject(ToastService);
  readonly ranges = RANGES;
  readonly range = signal<Range>('week');
  private readonly today = todayIso();

  readonly span = computed(() => {
    const t = this.today;
    switch (this.range()) {
      case 'week': {
        const dow = new Date(`${t}T00:00:00`).getDay();
        // Week starts on Monday.
        return { from: addDaysIso(t, -((dow + 6) % 7)), to: addDaysIso(t, 6 - ((dow + 6) % 7)) };
      }
      case 'month':
        return { from: `${t.slice(0, 7)}-01`, to: t };
      case 'last30':
        return { from: addDaysIso(t, -29), to: t };
      case 'year':
        return { from: `${t.slice(0, 4)}-01-01`, to: t };
    }
  });
  readonly label = computed(() => RANGES.find((x) => x.key === this.range())!.label.toLowerCase());
  readonly r = computed(() => taskReport(this.svc.history(), this.store(), this.span().from, this.span().to, this.today));
  /** Every task, deleted ones too, for categories of history rows. */
  private readonly store = computed(() => [...this.svc.byId().values()]);

  readonly columns = computed(() => {
    const days = this.r().byDay;
    if (this.range() !== 'year') return days.map((d) => ({ label: d.label, a: d.count }));
    // A year is shown by month.
    const months = new Map<string, number>();
    for (const d of days) months.set(d.date.slice(0, 7), (months.get(d.date.slice(0, 7)) ?? 0) + d.count);
    return [...months.entries()].map(([m, a]) => ({ label: new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' }), a }));
  });
  readonly bars = computed(() => this.r().byCategory.map((c) => ({ label: c.label, amount: c.count, color: 'violet' as const })));

  ngOnInit(): void {
    void this.svc.load();
  }

  async csv(): Promise<void> {
    try {
      const s = this.span();
      await deliverFile(csvBlob(taskCsv(this.svc.history(), this.store(), s.from, s.to)), `tasks-${s.from}-to-${s.to}.csv`, 'text/csv');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
