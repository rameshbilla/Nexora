import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { formatInr } from '../../../shared/domain/money';
import { TileColor } from '../../../shared/models/domain';

/** Bottom sheet shell (dimmed backdrop, title, close) used by the finance screens' forms. */
@Component({
  selector: 'nx-fin-sheet',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="back" (click)="closed.emit()" aria-hidden="true"></div>
    <section class="sheet" role="dialog" aria-modal="true" [attr.aria-label]="title()" (keydown.escape)="closed.emit()">
      <div class="grab" aria-hidden="true"></div>
      <header>
        <b>{{ title() }}</b>
        <button class="nx-icon-btn" type="button" (click)="closed.emit()" aria-label="Close"><ion-icon name="close"></ion-icon></button>
      </header>
      <ng-content />
    </section>
  `,
  styles: `
    :host { position: fixed; inset: 0; z-index: 900; display: flex; flex-direction: column; justify-content: flex-end; }
    .back { position: absolute; inset: 0; background: rgba(12, 10, 30, .45); animation: fade .15s ease-out; }
    .sheet { position: relative; max-height: 90vh; overflow-y: auto; background: var(--nx-surface); color: var(--nx-ink); border-radius: 22px 22px 0 0; padding: 8px 16px calc(18px + env(safe-area-inset-bottom, 0px)); display: flex; flex-direction: column; gap: 12px; animation: up .2s ease-out; width: 100%; max-width: 640px; margin: 0 auto; }
    @keyframes up { from { transform: translateY(40px); opacity: .4; } }
    @keyframes fade { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .sheet, .back { animation: none; } }
    .grab { width: 40px; height: 4px; border-radius: 2px; background: var(--nx-line); margin: 2px auto 0; }
    header { display: flex; align-items: center; gap: 8px; }
    header b { flex: 1; min-width: 0; font: 600 16px var(--nx-font-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `,
})
export class FinSheetComponent {
  readonly title = input.required<string>();
  readonly closed = output<void>();
}

export interface HBar {
  label: string;
  amount: number;
  color?: TileColor;
  note?: string;
}

/** Horizontal bars with label and amount: category breakdowns and bank-wise comparisons. */
@Component({
  selector: 'nx-hbars',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (b of rows(); track b.label) {
      <div class="row">
        <div class="top"><span class="l">{{ b.label }}</span><span class="a">{{ money(b.amount) }}@if (b.note) { <em>{{ b.note }}</em> }</span></div>
        <div class="track"><i [style.width.%]="b.w" [class]="'c-' + (b.color ?? 'violet')"></i></div>
      </div>
    } @empty {
      <p class="none">{{ empty() }}</p>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 10px; }
    .top { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
    .l { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .a { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .a em { font-style: normal; font-weight: 500; color: var(--nx-muted); margin-left: 6px; font-size: 12px; }
    .track { height: 8px; border-radius: 4px; background: var(--nx-surface-2); margin-top: 4px; overflow: hidden; }
    .track i { display: block; height: 100%; border-radius: 4px; min-width: 3px; }
    .c-blue { background: var(--nx-tile-blue); } .c-green { background: var(--nx-tile-green); } .c-orange { background: var(--nx-tile-orange); }
    .c-red { background: var(--nx-tile-red); } .c-violet { background: var(--nx-tile-violet); } .c-amber { background: var(--nx-tile-amber); } .c-teal { background: var(--nx-tile-teal); }
    .none { margin: 0; font-size: 13px; color: var(--nx-muted); }
  `,
})
export class HBarsComponent {
  readonly bars = input.required<HBar[]>();
  readonly empty = input('Nothing to show for this period.');
  /** Show amounts as money (paise); false shows plain numbers. */
  readonly currency = input(true);
  readonly rows = computed(() => {
    const max = Math.max(1, ...this.bars().map((b) => Math.abs(b.amount)));
    return this.bars().map((b) => ({ ...b, w: (Math.abs(b.amount) / max) * 100 }));
  });
  money(p: number): string {
    return this.currency() ? formatInr(p) : String(p);
  }
}

export interface Column {
  label: string;
  a: number;
  b?: number;
}

/**
 * Labelled columns, one or two series (e.g. income vs expense, estimated vs credited). Labels
 * are thinned out when there are many columns.
 */
@Component({
  selector: 'nx-columns',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chart" role="img" [attr.aria-label]="aria()">
      @for (c of scaled(); track $index) {
        <div class="col" [title]="c.label + ': ' + money(c.a) + (c.hasB ? ' / ' + money(c.b) : '')">
          <div class="bars">
            <span class="bar a" [style.height.%]="c.ha" [style.background]="colorA()"></span>
            @if (c.hasB) { <span class="bar b" [style.height.%]="c.hb" [style.background]="colorB()"></span> }
          </div>
          <span class="lbl">{{ c.show ? c.label : '' }}</span>
        </div>
      }
    </div>
    @if (legendA()) {
      <div class="legend"><span><i [style.background]="colorA()"></i>{{ legendA() }}</span>@if (legendB()) { <span><i [style.background]="colorB()"></i>{{ legendB() }}</span> }</div>
    }
  `,
  styles: `
    :host { display: block; }
    .chart { display: flex; align-items: stretch; gap: 4px; height: 130px; }
    .col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .bars { flex: 1; display: flex; align-items: flex-end; gap: 2px; }
    .bar { flex: 1; border-radius: 3px 3px 0 0; min-height: 0; }
    .lbl { font-size: 9.5px; color: var(--nx-muted); text-align: center; white-space: nowrap; overflow: visible; height: 12px; }
    .legend { display: flex; gap: 14px; justify-content: center; margin-top: 8px; font-size: 12px; color: var(--nx-muted); }
    .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
  `,
})
export class ColumnsComponent {
  readonly data = input.required<Column[]>();
  readonly colorA = input('var(--nx-success)');
  readonly colorB = input('var(--nx-danger)');
  readonly legendA = input('');
  readonly legendB = input('');
  /** Values are money (paise); false shows plain counts. */
  readonly currency = input(true);

  readonly scaled = computed(() => {
    const d = this.data();
    const max = Math.max(1, ...d.map((c) => Math.max(c.a, c.b ?? 0)));
    const every = Math.ceil(d.length / 7);
    return d.map((c, i) => ({
      label: c.label,
      a: c.a,
      b: c.b ?? 0,
      hasB: c.b !== undefined,
      ha: c.a > 0 ? Math.max(2, (c.a / max) * 100) : 0,
      hb: (c.b ?? 0) > 0 ? Math.max(2, ((c.b ?? 0) / max) * 100) : 0,
      show: i % every === 0 || i === d.length - 1,
    }));
  });

  readonly aria = computed(() => {
    const d = this.data();
    const a = d.reduce((s, c) => s + c.a, 0);
    const b = d.reduce((s, c) => s + (c.b ?? 0), 0);
    return `${this.legendA() || 'Total'} ${this.money(a)}${this.legendB() ? `, ${this.legendB()} ${this.money(b)}` : ''}`;
  });

  money(p: number): string {
    return this.currency() ? formatInr(p) : String(p);
  }
}

/** Rupee text field value ("1,850.50") from paise, for editing. */
export function rupeesText(p: number | null | undefined): string {
  if (p === null || p === undefined) return '';
  return p % 100 ? (p / 100).toFixed(2) : String(p / 100);
}

/** "2.5" → 250 basis points; null when not a number. */
export function parseRateBps(v: string | number | null | undefined): number | null {
  const t = String(v ?? '').replace(/[%\s]/g, '');
  if (!/^\d+(\.\d{1,4})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export function rateText(bps: number | null | undefined): string {
  return bps === null || bps === undefined ? '' : String(bps / 100);
}
