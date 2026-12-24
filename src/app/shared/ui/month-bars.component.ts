import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MonthPoint } from '../domain/analytics';
import { formatInr } from '../domain/money';

/**
 * Month-by-month bars (12 months). The chosen series is solid, the other a soft bar behind it.
 * Tapping a bar selects that month; the selected one shows a tooltip with its amount.
 */
@Component({
  selector: 'nx-month-bars',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chart" role="group" aria-label="Month by month">
      <div class="axis" aria-hidden="true">
        @for (t of ticks(); track $index) { <span>{{ t }}</span> }
      </div>
      <div class="cols">
        @for (p of points(); track p.label + $index; let i = $index) {
          <button type="button" class="col" [class.sel]="i === selected()" (click)="pick.emit(i)"
            [attr.aria-label]="p.label + ' ' + p.month.getFullYear() + ': ' + money(value(p))" [attr.aria-pressed]="i === selected()">
            @if (i === selected()) {
              <span class="tip"><b>{{ money(value(p)) }}</b><small>{{ p.label }} {{ p.month.getFullYear() }}</small></span>
            }
            <span class="bars">
              <i class="ghost" [style.height.%]="pct(other(p))" [style.animation-delay.ms]="i * 40"></i>
              <i class="main" [style.height.%]="pct(value(p))" [style.animation-delay.ms]="80 + i * 40"></i>
            </span>
            <span class="lbl">{{ p.label }}</span>
          </button>
        }
      </div>
    </div>
  `,
  styles: `
    .chart { display: grid; grid-template-columns: auto 1fr; gap: 6px; height: 190px; }
    .axis { display: flex; flex-direction: column-reverse; justify-content: space-between; padding: 30px 0 20px; font-size: 10px; color: var(--nx-muted); text-align: right; }
    .cols { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 3px; align-items: end; }
    .col { position: relative; display: flex; flex-direction: column; align-items: center; height: 100%; padding: 0; border: 0; background: none; cursor: pointer; font: inherit; color: inherit; }
    .bars { position: relative; flex: 1; width: 100%; max-width: 22px; margin-top: 30px; display: flex; align-items: flex-end; justify-content: center; }
    .bars i { position: absolute; bottom: 0; width: 100%; border-radius: 7px 7px 4px 4px; transform-origin: bottom; animation: rise .7s cubic-bezier(.2,.8,.2,1) both; }
    .ghost { background: color-mix(in srgb, var(--nx-primary) 16%, transparent); }
    .main { width: 62% !important; background: linear-gradient(180deg, var(--nx-hero-b), var(--nx-primary)); opacity: .55; transition: opacity .2s; }
    .sel .main { opacity: 1; box-shadow: 0 4px 12px rgba(var(--nx-primary-rgb), .35); }
    .lbl { font-size: 10px; color: var(--nx-muted); margin-top: 6px; height: 14px; }
    .sel .lbl { color: var(--nx-primary); font-weight: 700; }
    .tip { position: absolute; top: -4px; left: 50%; transform: translateX(-50%); z-index: 2; background: var(--nx-ink); color: var(--nx-surface); border-radius: 10px; padding: 5px 8px; display: flex; flex-direction: column; align-items: center; white-space: nowrap; font-size: 11px; box-shadow: 0 6px 16px rgba(0,0,0,.2); animation: nx-pop .3s cubic-bezier(.34,1.56,.64,1); }
    .tip small { opacity: .7; font-size: 9.5px; }
    .col:first-child .tip, .col:nth-child(2) .tip { left: 0; transform: none; }
    .col:last-child .tip, .col:nth-last-child(2) .tip { left: auto; right: 0; transform: none; }
    @keyframes rise { from { transform: scaleY(0); } }
  `,
})
export class MonthBarsComponent {
  readonly points = input.required<readonly MonthPoint[]>();
  readonly series = input<'expense' | 'income'>('expense');
  readonly selected = input(-1);
  readonly pick = output<number>();

  private readonly max = computed(() => {
    const m = Math.max(1, ...this.points().map((p) => Math.max(p.income, p.expense)));
    // A round top for the scale: 1, 2, 2.5 or 5 × 10^n rupees.
    const rupees = m / 100;
    const pow = Math.pow(10, Math.floor(Math.log10(rupees)));
    const step = [1, 2, 2.5, 5, 10].map((x) => x * pow).find((x) => x >= rupees) ?? rupees;
    return step * 100;
  });
  readonly ticks = computed(() => [0, 1, 2, 3].map((i) => short((this.max() / 3) * i)));

  value(p: MonthPoint): number {
    return this.series() === 'income' ? p.income : p.expense;
  }
  other(p: MonthPoint): number {
    return this.series() === 'income' ? p.expense : p.income;
  }
  pct(v: number): number {
    return Math.min(100, (v / this.max()) * 100);
  }
  money(v: number): string {
    return formatInr(v);
  }
}

/** ₹1.2L, ₹45K, ₹900 */
function short(paise: number): string {
  const r = paise / 100;
  if (r >= 1e7) return `₹${+(r / 1e7).toFixed(1)}Cr`;
  if (r >= 1e5) return `₹${+(r / 1e5).toFixed(1)}L`;
  if (r >= 1e3) return `₹${+(r / 1e3).toFixed(0)}K`;
  return `₹${Math.round(r)}`;
}
