import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { formatInr, formatInrCompact } from '../domain/money';
import { FitTextDirective } from './fit-text.directive';

/**
 * An amount for a small card: "₹12.46L" instead of "₹12,45,678". Only the text is shortened. A tap
 * shows the complete amount in its place (another tap shortens it again) without opening the card
 * it sits on; with a mouse the complete amount is also the tooltip.
 */
@Component({
  selector: 'nx-amount',
  imports: [FitTextDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.short]': 'short()', '[attr.title]': 'short() ? full() : null', '(click)': 'toggle($event)' },
  template: `<span nxFit><span>{{ text() }}</span></span>`,
  styles: `
    :host { display: block; min-width: 0; max-width: 100%; font-variant-numeric: tabular-nums; }
    :host(.short) { cursor: pointer; text-decoration: underline dotted color-mix(in srgb, currentColor 45%, transparent); text-underline-offset: 4px; }
  `,
})
export class AmountComponent {
  /** Paise. */
  readonly value = input.required<number | null | undefined>();
  readonly hidden = input(false);
  /** Whole rupees are shown in full up to this many characters ("₹1,61,778" is 9), then shortened. */
  readonly room = input(0);

  readonly full = computed(() => formatInr(this.value() ?? NaN));
  private readonly brief = computed(() => formatInrCompact(this.value() ?? NaN, this.room()));
  /** Something was left out, so there is more to show. */
  readonly short = computed(() => !this.hidden() && this.brief() !== this.full());
  /** Closed again whenever the amount changes or is hidden. */
  readonly open = linkedSignal<unknown, boolean>({ source: () => [this.value(), this.hidden()], computation: () => false });
  readonly text = computed(() => (this.hidden() ? '•••' : this.open() ? this.full() : this.brief()));

  toggle(ev: Event): void {
    if (!this.short()) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.open.update((v) => !v);
  }
}
