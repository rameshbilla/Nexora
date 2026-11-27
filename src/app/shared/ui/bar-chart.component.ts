import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DayBar } from '../domain/summary';
import { formatInr } from '../domain/money';

/** Paired income (green) / expense (red) bars, as on the Transactions hero card. */
@Component({
  selector: 'nx-bar-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chart" role="img" [attr.aria-label]="summary()">
      @for (b of scaled(); track b.day) {
        <div class="pair" [title]="'From day ' + b.day">
          <span class="bar in" [style.height.%]="b.income"></span>
          <span class="bar out" [style.height.%]="b.expense"></span>
        </div>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .chart { display: flex; align-items: flex-end; gap: 6px; height: 96px; padding-top: 6px; }
    .pair { flex: 1; display: flex; align-items: flex-end; gap: 2px; height: 100%; min-width: 0; }
    .bar { flex: 1; border-radius: 3px 3px 0 0; min-height: 3px; }
    .in { background: #2fe39a; }
    .out { background: #ff5f7a; }
  `,
})
export class BarChartComponent {
  readonly bars = input.required<DayBar[]>();

  readonly scaled = computed(() => {
    const bars = this.bars();
    const max = Math.max(1, ...bars.map((b) => Math.max(b.income, b.expense)));
    // Square-root scale keeps one large salary credit from flattening every other bar.
    const s = (v: number) => (v <= 0 ? 0 : Math.max(6, Math.round((Math.sqrt(v) / Math.sqrt(max)) * 100)));
    return bars.map((b) => ({ day: b.day, income: s(b.income), expense: s(b.expense) }));
  });

  readonly summary = computed(() => {
    const inc = this.bars().reduce((t, b) => t + b.income, 0);
    const exp = this.bars().reduce((t, b) => t + b.expense, 0);
    return `Income ${formatInr(inc)} and expenses ${formatInr(exp)} across the month`;
  });
}
