import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { fmt } from '../core/format';

export interface Bar {
  label: string;
  value: number;
  hint?: string;
}

/**
 * Horizontal bars for a ranked breakdown (versions, devices, features). One series: one color,
 * value at the tip, label on the row, hover title with the exact figure. Beyond `max` rows the
 * rest fold into "Other". The rows themselves are the table view.
 */
@Component({
  selector: 'ax-bar-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bars" role="table" [attr.aria-label]="title()">
      <div class="head" role="row"><span role="columnheader" class="ttl">{{ title() }}</span><span role="columnheader" class="nx-sr">{{ unit() }}</span></div>
      @for (b of rows(); track b.label) {
        <div class="row" role="row" [title]="b.label + ': ' + num(b.value) + ' ' + unit() + (b.hint ? ' · ' + b.hint : '')">
          <span class="lbl" role="cell">{{ b.label }}</span>
          <span class="track" role="cell"><i [style.width.%]="b.pct"></i><b>{{ num(b.value) }}</b></span>
        </div>
      } @empty {
        <p class="muted small">No data yet.</p>
      }
    </div>
  `,
  styles: `
    .head { display: flex; justify-content: space-between; margin-bottom: 8px; }
    .ttl { font: 600 14px var(--nx-font-display); }
    .row { display: grid; grid-template-columns: minmax(90px, 38%) 1fr; align-items: center; gap: 10px; padding: 3px 0; border-radius: 6px; }
    .row:hover { background: var(--nx-surface-2); }
    .lbl { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .track { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .track i { display: block; height: 12px; min-width: 2px; background: var(--ax-series); border-radius: 0 4px 4px 0; }
    .track b { font-size: 12.5px; font-weight: 600; }
  `,
})
export class BarListComponent {
  readonly title = input.required<string>();
  readonly unit = input('users');
  readonly bars = input.required<Bar[]>();
  readonly max = input(8);
  protected readonly num = fmt.num;

  protected readonly rows = computed(() => {
    const sorted = [...this.bars()].sort((a, b) => b.value - a.value);
    const shown = sorted.slice(0, this.max());
    const rest = sorted.slice(this.max()).reduce((s, b) => s + b.value, 0);
    if (rest) shown.push({ label: 'Other', value: rest });
    const top = Math.max(1, ...shown.map((b) => b.value));
    // Leave room for the tip label: the longest bar fills 85% of the track.
    return shown.map((b) => ({ ...b, pct: (b.value / top) * 85 }));
  });
}
