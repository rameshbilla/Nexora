import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** White area sparkline used inside the violet hero card (Home, Total Balance). */
@Component({
  selector: 'nx-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" preserveAspectRatio="none" role="img" [attr.aria-label]="label()">
      <defs>
        <linearGradient id="nxSparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.38" />
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path [attr.d]="area()" fill="url(#nxSparkFill)" />
      <path [attr.d]="line()" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `,
  styles: `
    :host { display: block; }
    svg { width: 100%; height: 100%; display: block; }
  `,
})
export class SparklineComponent {
  readonly points = input.required<number[]>();
  readonly label = input('Balance trend');
  readonly w = 300;
  readonly h = 70;

  private readonly coords = computed(() => {
    const pts = this.points();
    if (pts.length < 2) return [] as Array<[number, number]>;
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = max - min || 1;
    return pts.map((v, i) => [(i / (pts.length - 1)) * this.w, this.h - 6 - ((v - min) / span) * (this.h - 16)] as [number, number]);
  });

  /** Smooth path using midpoint quadratic curves. */
  readonly line = computed(() => {
    const c = this.coords();
    if (!c.length) return '';
    let d = `M${c[0][0]},${c[0][1]}`;
    for (let i = 1; i < c.length; i++) {
      const [px, py] = c[i - 1];
      const [x, y] = c[i];
      const mx = (px + x) / 2;
      d += ` Q${px},${py} ${mx},${(py + y) / 2} T${x},${y}`;
    }
    return d;
  });

  readonly area = computed(() => (this.line() ? `${this.line()} L${this.w},${this.h} L0,${this.h} Z` : ''));
}
