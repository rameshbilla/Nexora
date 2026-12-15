import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { ThumbSource, ThumbsService } from './thumb.component';
import { IonIcon } from '@ionic/angular';
import { BankBrand } from '../domain/txn-label';

/**
 * Leading icon for a transaction row: a bank badge (bank colours + short name, e.g. "HDFC")
 * when the alert's bank is known, otherwise the category tile. A small arrow shows the
 * direction (green in, red out).
 */
@Component({
  selector: 'nx-txn-icon',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (photoUrl(); as u) {
      <span class="nx-tile photo" aria-hidden="true"><img [src]="u" alt="" /></span>
    } @else if (bank(); as b) {
      <span class="badge" [style.background]="b.bg" [style.color]="b.fg" [attr.aria-label]="b.name" role="img" [class.long]="b.short.length > 4">{{ b.short }}</span>
    } @else {
      <span [class]="'nx-tile ' + color()" aria-hidden="true"><ion-icon [name]="icon()"></ion-icon></span>
    }
    <span class="dir" [class.in]="direction() === 'credit'" aria-hidden="true"><ion-icon [name]="direction() === 'credit' ? 'arrow-down' : 'arrow-up'"></ion-icon></span>
  `,
  styles: `
    :host { position: relative; display: inline-flex; flex: none; }
    .badge { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; font: 800 11.5px var(--nx-font-display); letter-spacing: .02em; box-shadow: inset 0 0 0 1px rgba(255,255,255,.15); }
    .badge.long { font-size: 8.5px; }
    .dir { position: absolute; right: -3px; bottom: -3px; width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; background: var(--nx-surface); color: var(--nx-danger); box-shadow: 0 0 0 2px var(--nx-surface); }
    .dir.in { color: var(--nx-success); }
    .photo { padding: 0; overflow: hidden; background: var(--nx-surface-2); }
    .photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
  `,
})
export class TxnIconComponent {
  readonly bank = input<BankBrand | null>(null);
  readonly icon = input('swap-horizontal-outline');
  readonly color = input('violet');
  readonly direction = input<'credit' | 'debit'>('debit');
  /** The transaction's first attached image, shown instead of the bank badge / icon when given. */
  readonly photo = input<ThumbSource | null>(null);
  private readonly thumbs = inject(ThumbsService);
  readonly photoUrl = computed(() => this.thumbs.thumb(this.photo()));
}
