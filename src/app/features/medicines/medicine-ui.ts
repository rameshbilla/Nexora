import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { DISCLAIMER, expiryText, StockView, warningsFor } from '../../shared/domain/medicines';
import { Medicine } from '../../shared/models/domain';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { MedicineService } from './medicine.service';

/** Shown on every screen that lists or explains medicines. */
@Component({
  selector: 'nx-med-disclaimer',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="md-note"><ion-icon name="information-circle-outline" aria-hidden="true"></ion-icon><span>{{ text }}</span></p>`,
})
export class MedicineDisclaimerComponent {
  readonly text = DISCLAIMER;
}

/** One medicine in a list, with its most important warnings always visible. With `pack`, its expiry too. */
@Component({
  selector: 'nx-med-row',
  imports: [RouterLink, IonIcon, ThumbComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="nx-row" [routerLink]="['/medicines', medicine().id]">
      <nx-thumb [src]="svc.photo(medicine())"><span [class]="'nx-tile ' + (cat()?.color ?? 'red')"><ion-icon [name]="cat()?.icon ?? 'medkit-outline'" aria-hidden="true"></ion-icon></span></nx-thumb>
      <span class="body">
        <span class="title">{{ medicine().medicine_name }}</span>
        <span class="sub">{{ sub() }}</span>
        <span class="md-tags">
          @if (pack(); as p) {
            <span class="nx-pill" [class.bad]="p.status === 'expired'" [class.warn]="p.status === 'expiring' || p.status === 'no_date'" [class.ok]="p.status === 'ok'" [class.info]="p.status === 'finished'">{{ expiry(p) }}</span>
          }
          @for (w of warnings(); track w.label) { <span class="nx-pill" [class.bad]="w.tone === 'bad'" [class.warn]="w.tone === 'warn'">{{ w.label }}</span> }
          @if (note(); as n) { <span class="nx-pill info">{{ n }}</span> }
        </span>
      </span>
      <ion-icon name="chevron-forward" class="nx-muted" aria-hidden="true"></ion-icon>
    </a>
  `,
})
export class MedicineRowComponent {
  readonly svc = inject(MedicineService);
  readonly medicine = input.required<Medicine>();
  readonly pack = input<StockView | null>(null);
  readonly note = input('');
  readonly cat = computed(() => this.svc.category(this.medicine().category_id));
  readonly warnings = computed(() => warningsFor(this.medicine()).filter((w) => w.tone !== 'info').slice(0, 3));
  readonly sub = computed(() => {
    const m = this.medicine();
    const p = this.pack();
    if (p) return [`${p.stock.quantity} ${p.stock.unit || 'left'}`, p.stock.storage_location, p.person?.display_name].filter(Boolean).join(' · ');
    return [m.generic_name || m.active_ingredients, m.strength, this.cat()?.name].filter(Boolean).join(' · ') || 'No details yet';
  });

  expiry(p: StockView): string {
    return p.status === 'finished' ? 'Finished' : expiryText(p.stock.expiry_date, this.svc.today());
  }
}
