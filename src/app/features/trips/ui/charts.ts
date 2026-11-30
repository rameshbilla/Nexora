import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export interface ChartSlice {
  label: string;
  value: number;
  /** Tile colour name from the theme: blue, green, orange, red, violet, amber, teal. */
  color: string;
  display: string;
}

export const SERIES_COLORS = ['violet', 'blue', 'teal', 'orange', 'green', 'amber', 'red'];

/** Donut with a legend. Values are minor units; `display` carries the formatted amount. */
@Component({
  selector: 'nx-donut',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <svg viewBox="0 0 120 120" role="img" [attr.aria-label]="aria()">
        <circle cx="60" cy="60" r="46" class="track" />
        @for (s of arcs(); track s.label) {
          <circle cx="60" cy="60" r="46" [attr.stroke]="'var(--nx-tile-' + s.color + ')'" [attr.stroke-dasharray]="s.dash" [attr.stroke-dashoffset]="s.offset" class="arc" />
        }
        <text x="60" y="56" text-anchor="middle" class="t1">{{ centerTop() }}</text>
        <text x="60" y="73" text-anchor="middle" class="t2">{{ centerBottom() }}</text>
      </svg>
      <ul class="legend">
        @for (s of slices(); track s.label) {
          <li><i [style.background]="'var(--nx-tile-' + s.color + ')'"></i><span class="l">{{ s.label }}</span><b>{{ s.display }}</b><span class="p">{{ pct(s.value) }}%</span></li>
        }
      </ul>
    </div>
  `,
  styles: `
    .wrap { display: grid; grid-template-columns: 120px 1fr; gap: 14px; align-items: center; }
    svg { width: 120px; height: 120px; transform: rotate(-90deg); }
    svg text { transform: rotate(90deg); transform-origin: 60px 60px; }
    .track { fill: none; stroke: var(--nx-surface-2); stroke-width: 14; }
    .arc { fill: none; stroke-width: 14; }
    .t1 { font: 600 12px var(--nx-font-display); fill: var(--nx-ink); }
    .t2 { font: 400 9px var(--nx-font-body); fill: var(--nx-muted); }
    .legend { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; min-width: 0; }
    .legend li { display: grid; grid-template-columns: 10px 1fr auto 34px; gap: 6px; align-items: center; font-size: 12.5px; }
    .legend i { width: 10px; height: 10px; border-radius: 3px; }
    .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .legend b { font-variant-numeric: tabular-nums; font-weight: 600; }
    .p { color: var(--nx-muted); text-align: right; font-size: 11.5px; }
    @media (max-width: 360px) { .wrap { grid-template-columns: 1fr; justify-items: center; } .legend { width: 100%; } }
  `,
})
export class DonutChartComponent {
  readonly slices = input.required<ChartSlice[]>();
  readonly centerTop = input('');
  readonly centerBottom = input('');
  private readonly total = computed(() => this.slices().reduce((s, x) => s + Math.max(0, x.value), 0));
  readonly arcs = computed(() => {
    const C = 2 * Math.PI * 46;
    const total = this.total() || 1;
    let acc = 0;
    return this.slices().map((s) => {
      const len = (Math.max(0, s.value) / total) * C;
      const arc = { label: s.label, color: s.color, dash: `${len} ${C - len}`, offset: -acc };
      acc += len;
      return arc;
    });
  });
  readonly aria = computed(() => this.slices().map((s) => `${s.label} ${s.display}`).join(', '));
  pct(v: number) {
    const t = this.total();
    return t ? Math.round((v / t) * 100) : 0;
  }
}

export interface BarRow {
  label: string;
  value: number;
  display: string;
  sub?: string;
  color: string;
  /** Optional second value drawn as a thin marker (e.g. share vs paid, or budget). */
  marker?: number;
}

/** Horizontal bars, one row per item; scale is the largest value (or marker) in the set. */
@Component({
  selector: 'nx-bar-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="bars">
      @for (r of rows(); track r.label) {
        <li>
          <div class="top"><span class="l">{{ r.label }}</span><b>{{ r.display }}</b></div>
          <div class="track" role="img" [attr.aria-label]="r.label + ' ' + r.display + (r.sub ? ', ' + r.sub : '')">
            <i [style.width.%]="w(r.value)" [style.background]="'var(--nx-tile-' + r.color + ')'"></i>
            @if (r.marker !== undefined) { <s [style.left.%]="w(r.marker)"></s> }
          </div>
          @if (r.sub) { <span class="sub">{{ r.sub }}</span> }
        </li>
      }
    </ul>
  `,
  styles: `
    .bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
    .top { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; margin-bottom: 5px; }
    .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .top b { font-variant-numeric: tabular-nums; }
    .track { position: relative; height: 8px; border-radius: 4px; background: var(--nx-surface-2); }
    .track i { display: block; height: 100%; border-radius: 4px; min-width: 2px; }
    .track s { position: absolute; top: -3px; width: 2px; height: 14px; background: var(--nx-ink); border-radius: 1px; }
    .sub { display: block; font-size: 11.5px; color: var(--nx-muted); margin-top: 4px; }
  `,
})
export class BarListComponent {
  readonly rows = input.required<BarRow[]>();
  private readonly max = computed(() => Math.max(1, ...this.rows().map((r) => Math.max(r.value, r.marker ?? 0))));
  w(v: number) {
    return Math.max(0, Math.min(100, (v / this.max()) * 100));
  }
}

export interface Column {
  key: string;
  label: string;
  value: number;
  display: string;
}

/** Vertical columns (daily spending), with an optional dashed reference line (daily budget). */
@Component({
  selector: 'nx-columns',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chart" role="img" [attr.aria-label]="aria()">
      @if (refPct() !== null) { <span class="ref" [style.bottom.%]="refPct()"><em>{{ refLabel() }}</em></span> }
      @for (c of cols(); track c.key) {
        <span class="col" [title]="c.label + ': ' + c.display"><i [style.height.%]="h(c.value)" [class.zero]="!c.value" [class.over]="refValue() !== null && c.value > refValue()!"></i></span>
      }
    </div>
    @if (cols().length) {
      <div class="axis"><span>{{ cols()[0].label }}</span><span>{{ cols()[cols().length - 1].label }}</span></div>
    }
  `,
  styles: `
    :host { display: block; }
    .chart { position: relative; display: flex; align-items: flex-end; gap: 3px; height: 110px; }
    .col { flex: 1; height: 100%; display: flex; align-items: flex-end; min-width: 0; }
    .col i { display: block; width: 100%; border-radius: 4px 4px 0 0; background: var(--nx-primary); min-height: 3px; }
    .col i.zero { background: var(--nx-line); }
    .col i.over { background: var(--nx-danger); }
    .ref { position: absolute; left: 0; right: 0; border-top: 1.5px dashed var(--nx-muted); z-index: 1; }
    .ref em { position: absolute; right: 0; top: -16px; font: normal 10.5px var(--nx-font-body); color: var(--nx-muted); background: var(--nx-surface); padding: 0 3px; }
    .axis { display: flex; justify-content: space-between; font-size: 11px; color: var(--nx-muted); margin-top: 6px; }
  `,
})
export class ColumnChartComponent {
  readonly cols = input.required<Column[]>();
  readonly refValue = input<number | null>(null);
  readonly refLabel = input('');
  private readonly max = computed(() => Math.max(1, ...this.cols().map((c) => c.value), this.refValue() ?? 0));
  readonly refPct = computed(() => (this.refValue() ? Math.min(100, (this.refValue()! / this.max()) * 100) : null));
  readonly aria = computed(() => this.cols().map((c) => `${c.label} ${c.display}`).join(', '));
  h(v: number) {
    return v > 0 ? Math.max(4, (v / this.max()) * 100) : 0;
  }
}
