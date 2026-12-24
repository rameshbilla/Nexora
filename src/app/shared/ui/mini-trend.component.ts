import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

let seq = 0;

/** Small coloured trend line with a soft fill and an end dot, for summary cards (Home income / expenses). */
@Component({
  selector: 'nx-mini-trend',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" preserveAspectRatio="none" role="img" [attr.aria-label]="label()">
      <defs>
        <linearGradient [attr.id]="gid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" [attr.stop-color]="color()" stop-opacity="0.28" />
          <stop offset="100%" [attr.stop-color]="color()" stop-opacity="0" />
        </linearGradient>
      </defs>
      @if (path(); as p) {
        <path [attr.d]="p.area" [attr.fill]="'url(#' + gid + ')'" />
        <path class="ln" [attr.d]="p.line" fill="none" [attr.stroke]="color()" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" pathLength="1" />
      }
    </svg>
    @if (path(); as p) { <i class="dot" [style.left.%]="100" [style.top.%]="p.endY" [style.background]="color()"></i> }
  `,
  styles: `
    :host { display: block; position: relative; }
    svg { width: 100%; height: 100%; display: block; overflow: visible; }
    .ln { stroke-dasharray: 1; stroke-dashoffset: 1; animation: draw 1.1s .2s cubic-bezier(.3,.7,.2,1) forwards; }
    @keyframes draw { to { stroke-dashoffset: 0; } }
    .dot { position: absolute; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 50%; box-shadow: 0 0 0 3px var(--nx-surface); animation: nx-pop .4s 1.1s both; }
    @media (prefers-reduced-motion: reduce) { .ln { animation: none; stroke-dashoffset: 0; } .dot { animation: none; } }
  `,
})
export class MiniTrendComponent {
  readonly points = input.required<readonly number[]>();
  readonly color = input('#2f6bff');
  readonly label = input('Trend');
  readonly w = 120;
  readonly h = 40;
  readonly gid = `nxTrend${++seq}`;

  readonly path = computed(() => {
    const pts = this.points();
    if (pts.length < 2) return null;
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = max - min || 1;
    const pad = 4;
    const xy = pts.map((v, i) => [(i / (pts.length - 1)) * this.w, pad + (1 - (v - min) / span) * (this.h - pad * 2)] as const);
    // Smooth curve through the points: each segment bends at its horizontal midpoint.
    let line = `M${xy[0][0]},${xy[0][1]}`;
    for (let i = 1; i < xy.length; i++) {
      const [px, py] = xy[i - 1];
      const [x, y] = xy[i];
      const mx = (px + x) / 2;
      line += ` C${mx},${py} ${mx},${y} ${x},${y}`;
    }
    const area = `${line} L${this.w},${this.h} L0,${this.h} Z`;
    return { line, area, endY: (xy[xy.length - 1][1] / this.h) * 100 };
  });
}
