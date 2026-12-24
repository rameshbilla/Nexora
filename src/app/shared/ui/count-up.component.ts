import { ChangeDetectionStrategy, Component, effect, input, OnDestroy, signal } from '@angular/core';
import { formatInr } from '../domain/money';

/**
 * A rupee amount that counts up to its value when it appears or changes (ease-out, ~0.9 s).
 * Shows the final value straight away for "reduce motion".
 */
@Component({
  selector: 'nx-count-up',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ text() }}`,
  styles: `:host { font-variant-numeric: tabular-nums; }`,
})
export class CountUpComponent implements OnDestroy {
  /** Paise. */
  readonly value = input.required<number>();
  readonly duration = input(900);
  readonly text = signal('');
  private shown = 0;
  private frame = 0;

  constructor() {
    effect(() => this.animate(this.value()));
  }

  private animate(to: number): void {
    cancelAnimationFrame(this.frame);
    const reduce = typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const from = this.shown;
    if (reduce || from === to) {
      this.shown = to;
      this.text.set(formatInr(to));
      return;
    }
    const start = performance.now();
    const dur = this.duration();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      this.shown = p === 1 ? to : Math.round(from + (to - from) * eased);
      // Whole rupees while counting, the exact amount at the end.
      this.text.set(formatInr(p === 1 ? to : Math.round(this.shown / 100) * 100));
      if (p < 1) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.frame);
  }
}
