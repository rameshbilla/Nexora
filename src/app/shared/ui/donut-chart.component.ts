import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { donutArcs } from '../domain/analytics';

const R = 70;
const C = 2 * Math.PI * R;

/**
 * Animated donut: each slice draws itself in turn. The middle shows whatever is projected
 * (e.g. "Total spent ₹12,450").
 */
@Component({
  selector: 'nx-donut',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 180 180" role="img" [attr.aria-label]="label()">
      <circle class="bg" cx="90" cy="90" [attr.r]="r" />
      @for (a of arcs(); track $index) {
        <circle class="seg" cx="90" cy="90" [attr.r]="r"
          [attr.stroke]="slices()[$index].color"
          [attr.stroke-dasharray]="a.len + ' ' + c"
          [style.--len]="a.len"
          [style.animation-delay.ms]="120 + $index * 110"
          [attr.transform]="'rotate(' + a.rotate + ' 90 90)'" />
      }
    </svg>
    <div class="mid"><ng-content /></div>
  `,
  styles: `
    :host { position: relative; display: block; aspect-ratio: 1; }
    svg { width: 100%; height: 100%; display: block; }
    circle { fill: none; stroke-width: 24; }
    .bg { stroke: var(--nx-surface-2); }
    .seg { stroke-linecap: butt; animation: draw .8s cubic-bezier(.2,.8,.2,1) both; }
    @keyframes draw { from { stroke-dashoffset: calc(var(--len) * 1px); } to { stroke-dashoffset: 0; } }
    .mid { position: absolute; inset: 22%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; animation: nx-pop .5s .35s cubic-bezier(.34,1.56,.64,1) both; }
  `,
})
export class DonutChartComponent {
  readonly slices = input.required<ReadonlyArray<{ amount: number; color: string; name: string; pct: number }>>();
  readonly r = R;
  readonly c = C;
  readonly arcs = computed(() => donutArcs(this.slices(), C, 3));
  readonly label = computed(() => this.slices().map((s) => `${s.name} ${s.pct}%`).join(', ') || 'No data');
}
