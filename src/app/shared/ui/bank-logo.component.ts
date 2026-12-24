import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { bankLogo } from '../domain/bank-logos';
import { BankBrand } from '../domain/txn-label';

/**
 * A bank's real logo on a white tile: `square` shows its symbol (HDFC's square, SBI's keyhole),
 * `wide` the full logo. Banks without a bundled logo, or a logo that fails to load, fall back to
 * the brand colours with the short name ("HDFC"), else the bank's initials.
 */
@Component({
  selector: 'nx-bank-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (logo(); as l) {
      <span class="plate" [class.wide]="variant() === 'wide'" [style.--size]="size() + 'px'" [attr.role]="announce() ? 'img' : null" [attr.aria-label]="announce() ? label() : null" [attr.aria-hidden]="announce() ? null : 'true'">
        <img [src]="variant() === 'square' ? (l.square ?? l.src) : l.src" alt="" draggable="false" loading="lazy" decoding="async"
          [class.crop]="variant() === 'square' && !l.square && l.mark !== 'fit'" [style.object-position]="pos()" (error)="failed.set(l.src)" />
      </span>
    } @else {
      <span class="badge" [style.background]="brand()?.bg ?? null" [style.color]="brand()?.fg ?? null" [class.plain]="!brand()" [class.long]="text().length > 4" [style.--size]="size() + 'px'" [attr.role]="announce() ? 'img' : null" [attr.aria-label]="announce() ? label() : null" [attr.aria-hidden]="announce() ? null : 'true'">{{ text() }}</span>
    }
  `,
  styles: `
    :host { display: inline-flex; flex: none; }
    .plate { --size: 44px; height: var(--size); width: var(--size); border-radius: calc(var(--size) * .27); background: #fff; display: grid; place-items: center; padding: calc(var(--size) * .12); box-sizing: border-box; box-shadow: 0 0 0 1px rgba(15, 23, 42, .08), 0 4px 10px rgba(15, 23, 42, .06); overflow: hidden; }
    .plate.wide { width: auto; min-width: var(--size); max-width: calc(var(--size) * 3.2); padding: calc(var(--size) * .16) calc(var(--size) * .22); border-radius: calc(var(--size) * .3); }
    img { display: block; width: 100%; height: 100%; object-fit: contain; user-select: none; }
    .plate.wide img { width: auto; max-width: 100%; }
    img.crop { object-fit: cover; }
    .badge { --size: 44px; width: var(--size); height: var(--size); border-radius: calc(var(--size) * .27); display: grid; place-items: center; font: 800 calc(var(--size) * .26) var(--nx-font-display); letter-spacing: .02em; box-shadow: inset 0 0 0 1px rgba(255,255,255,.15); }
    .badge.long { font-size: calc(var(--size) * .2); }
    .badge.plain { color: var(--nx-tile-blue); background: var(--nx-tile-blue-bg); }
  `,
})
export class BankLogoComponent {
  readonly brand = input<BankBrand | null>(null);
  /** Bank name, for initials when the bank is not recognised. */
  readonly name = input('');
  readonly size = input(44);
  readonly variant = input<'square' | 'wide'>('square');
  /** Read the bank's name to screen readers (off when the name is already in the text next to it). */
  readonly announce = input(false);

  /** The logo file that failed to load (the text badge is shown instead). */
  readonly failed = signal<string | null>(null);
  readonly logo = computed(() => {
    const l = bankLogo(this.brand()?.key);
    return l && l.src !== this.failed() ? l : null;
  });
  readonly pos = computed(() => {
    const m = this.logo()?.mark;
    return m === 'left' ? 'left center' : m === 'right' ? 'right center' : m === 'fit' || !m ? null : `${m} center`;
  });
  readonly label = computed(() => this.brand()?.name ?? this.name() ?? 'Bank');
  readonly text = computed(() => {
    const b = this.brand();
    if (b) return b.short;
    const words = this.name().replace(/\bbank\b/i, '').trim().split(/\s+/).filter(Boolean);
    return (words.length > 1 ? words.slice(0, 3).map((w) => w[0]).join('') : (words[0] ?? 'B').slice(0, 4)).toUpperCase();
  });
}
