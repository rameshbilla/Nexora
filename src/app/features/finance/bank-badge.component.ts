import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { BankBrand } from '../../shared/domain/txn-label';

/** Bank logo stand-in: brand colours + short name ("HDFC"), else the bank's initials. */
@Component({
  selector: 'nx-bank-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [style.background]="brand()?.bg ?? null" [style.color]="brand()?.fg ?? null" [class.plain]="!brand()" [class.long]="text().length > 4" [style.--size]="size() + 'px'" aria-hidden="true">{{ text() }}</span>`,
  styles: `
    :host { display: inline-flex; flex: none; }
    .badge { --size: 44px; width: var(--size); height: var(--size); border-radius: calc(var(--size) * .27); display: grid; place-items: center; font: 800 calc(var(--size) * .26) var(--nx-font-display); letter-spacing: .02em; box-shadow: inset 0 0 0 1px rgba(255,255,255,.15); }
    .badge.long { font-size: calc(var(--size) * .2); }
    .badge.plain { color: var(--nx-tile-blue); background: var(--nx-tile-blue-bg); }
  `,
})
export class BankBadgeComponent {
  readonly brand = input<BankBrand | null>(null);
  readonly name = input('');
  readonly size = input(44);
  readonly text = computed(() => {
    const b = this.brand();
    if (b) return b.short;
    const words = this.name().replace(/\bbank\b/i, '').trim().split(/\s+/).filter(Boolean);
    return (words.length > 1 ? words.slice(0, 3).map((w) => w[0]).join('') : (words[0] ?? 'B').slice(0, 4)).toUpperCase();
  });
}
