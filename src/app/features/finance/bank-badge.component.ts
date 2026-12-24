import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { BankBrand } from '../../shared/domain/txn-label';
import { BankLogoComponent } from '../../shared/ui/bank-logo.component';

/** The bank's real logo (symbol), else brand colours + short name ("HDFC"), else its initials. */
@Component({
  selector: 'nx-bank-badge',
  imports: [BankLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<nx-bank-logo [brand]="brand()" [name]="name()" [size]="size()" />`,
  styles: `:host { display: inline-flex; flex: none; }`,
})
export class BankBadgeComponent {
  readonly brand = input<BankBrand | null>(null);
  readonly name = input('');
  readonly size = input(44);
}
