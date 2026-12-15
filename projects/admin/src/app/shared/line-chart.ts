import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { fmt } from '../core/format';

export interface Point {
  day: string;
  value: number;
}

const W = 640;
const H = 200;
const PAD = { l: 40, r: 44, t: 12, b: 24 };

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const mag = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / mag / (v / mag > 5 ? 2 : 1)) * mag * (v / mag > 5 ? 2 : 1);
}

/**
 * Single-series time chart: 2px line, 10% area wash, end dot with a surface ring and its value,
 * hairline grid, crosshair + tooltip on hover, and a table view for screen readers and exact
 * numbers. One series only, so its title names it and no legend is needed.
 */
@Component({
  selector: 'ax-line-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="chart">
      <figcaption>
        <span class="ttl">{{ title() }}</span>
        <button type="button" class="link" (click)="table.set(!table())" [attr.aria-pressed]="table()">{{ table() ? 'Chart' : 'Table' }}</button>
      </figcaption>
      @if (table()) {
        <div class="tbl-wrap">
          <table class="data compact">
            <thead><tr><th>Day</th><th class="num">{{ unit() }}</th></tr></thead>
            <tbody>@for (p of points(); track p.day) { <tr><td>{{ day(p.day) }}</td><td class="num">{{ num(p.value) }}</td></tr> }</tbody>
          </table>
        </div>
      } @else {
        <div class="plot" (pointerleave)="hover.set(null)">
          <svg [attr.viewBox]="'0 0 ' + W + ' ' + H" role="img" [attr.aria-label]="summary()" (pointermove)="move($event)">
            @for (t of geo().ticks; track t.v) {
              <line class="grid" [attr.x1]="PAD.l" [attr.x2]="W - PAD.r" [attr.y1]="t.y" [attr.y2]="t.y" />
              <text class="tick" [attr.x]="PAD.l - 8" [attr.y]="t.y + 4" text-anchor="end">{{ num(t.v) }}</text>
            }
            <path class="area" [attr.d]="geo().area" />
            <path class="line" [attr.d]="geo().line" />
            @if (geo().last; as e) {
              <circle class="dot" [attr.cx]="e.x" [attr.cy]="e.y" r="4" />
              <text class="end" [attr.x]="e.x + 8" [attr.y]="e.y + 4">{{ num(e.v) }}</text>
            }
            <text class="tick" [attr.x]="PAD.l" [attr.y]="H - 6">{{ day(points()[0]?.day) }}</text>
            <text class="tick" [attr.x]="W - PAD.r" [attr.y]="H - 6" text-anchor="end">{{ day(points().at(-1)?.day) }}</text>
            @if (hoverPt(); as h) {
              <line class="cross" [attr.x1]="h.x" [attr.x2]="h.x" [attr.y1]="PAD.t" [attr.y2]="H - PAD.b" />
              <circle class="dot" [attr.cx]="h.x" [attr.cy]="h.y" r="4" />
            }
          </svg>
          @if (hoverPt(); as h) {
            <div class="tip" [style.left.%]="(h.x / W) * 100" role="status"><b>{{ num(h.v) }}</b> {{ unit() }}<span>{{ day(h.day) }}</span></div>
          }
        </div>
      }
    </figure>
  `,
  styles: `
    .chart { margin: 0; }
    figcaption { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px; }
    .ttl { font: 600 14px var(--nx-font-display); }
    .plot { position: relative; }
    svg { width: 100%; height: auto; display: block; overflow: visible; touch-action: pan-y; }
    .grid { stroke: var(--nx-line); stroke-width: 1; }
    .tick { fill: var(--nx-muted); font-size: 11px; }
    .end { fill: var(--nx-ink); font-size: 12px; font-weight: 600; }
    .line { fill: none; stroke: var(--ax-series); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
    .area { fill: var(--ax-series); opacity: .1; }
    .dot { fill: var(--ax-series); stroke: var(--nx-surface); stroke-width: 2; }
    .cross { stroke: var(--nx-muted); stroke-width: 1; }
    .tip { position: absolute; top: 0; transform: translateX(-50%); background: var(--nx-ink); color: var(--nx-surface); padding: 4px 8px; border-radius: 8px; font-size: 12px; pointer-events: none; white-space: nowrap; }
    .tip span { display: block; opacity: .75; font-size: 11px; }
    .tbl-wrap { max-height: 220px; overflow: auto; }
  `,
})
export class LineChartComponent {
  readonly title = input.required<string>();
  readonly unit = input('users');
  readonly points = input.required<Point[]>();
  protected readonly W = W;
  protected readonly H = H;
  protected readonly PAD = PAD;
  protected readonly table = signal(false);
  protected readonly hover = signal<number | null>(null);
  protected readonly num = fmt.num;
  protected readonly day = fmt.day;

  protected readonly geo = computed(() => {
    const pts = this.points();
    const max = niceMax(Math.max(0, ...pts.map((p) => p.value)));
    const x = (i: number) => PAD.l + (pts.length < 2 ? 0 : (i / (pts.length - 1)) * (W - PAD.l - PAD.r));
    const y = (v: number) => H - PAD.b - (v / max) * (H - PAD.t - PAD.b);
    const xy = pts.map((p, i) => [x(i), y(p.value)] as const);
    const line = xy.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join('');
    const area = xy.length ? `${line}L${xy.at(-1)![0].toFixed(1)},${H - PAD.b}L${PAD.l},${H - PAD.b}Z` : '';
    const ticks = [0, max / 2, max].map((v) => ({ v, y: y(v) }));
    const lp = pts.at(-1);
    return { line, area, ticks, xy, last: lp ? { x: xy.at(-1)![0], y: xy.at(-1)![1], v: lp.value } : null };
  });

  protected readonly hoverPt = computed(() => {
    const i = this.hover();
    const p = i === null ? null : this.points()[i];
    if (!p || i === null) return null;
    const [x, y] = this.geo().xy[i];
    return { x, y, v: p.value, day: p.day };
  });

  protected readonly summary = computed(() => {
    const pts = this.points();
    if (!pts.length) return `${this.title()}: no data`;
    const max = pts.reduce((m, p) => (p.value > m.value ? p : m), pts[0]);
    return `${this.title()}: ${fmt.day(pts[0].day)} to ${fmt.day(pts.at(-1)!.day)}, latest ${pts.at(-1)!.value}, highest ${max.value} on ${fmt.day(max.day)}.`;
  });

  protected move(ev: PointerEvent): void {
    const svg = ev.currentTarget as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const vx = ((ev.clientX - r.left) / r.width) * W;
    const n = this.points().length;
    if (n < 1) return;
    const i = Math.round(((vx - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1));
    this.hover.set(Math.min(n - 1, Math.max(0, i)));
  }
}
