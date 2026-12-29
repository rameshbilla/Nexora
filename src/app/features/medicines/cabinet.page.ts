import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { CabinetFilter, filterStock, StockView } from '../../shared/domain/medicines';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { MedicineService } from './medicine.service';
import { MedicineDisclaimerComponent, MedicineRowComponent } from './medicine-ui';

const FILTERS: [CabinetFilter, string][] = [['all', 'All'], ['active', 'Active'], ['expiring', 'Expiring soon'], ['expired', 'Expired'], ['rx', 'Prescription'], ['otc', 'OTC']];

/** The packs at home: quantity, expiry, place and who they are for. */
@Component({
  selector: 'nx-medicine-cabinet',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, MedicineDisclaimerComponent, MedicineRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="My Medicine Cabinet" fallback="/medicines">
        <a class="nx-icon-btn" routerLink="/medicines/cabinet/new" aria-label="Add a pack"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        <div class="md-chips" role="group" aria-label="Filter">
          @for (x of filters; track x[0]) { <button type="button" [class.on]="filter() === x[0]" [attr.aria-pressed]="filter() === x[0]" (click)="filter.set(x[0])">{{ x[1] }}</button> }
        </div>
        @if (list().some(isExpired)) { <div class="md-warn bad"><ion-icon name="alert-circle-outline"></ion-icon><span><b>Do not use expired medicines</b>Ask a pharmacist how to dispose of them.</span></div> }
        @if (svc.loading()) { <nx-skeleton-list /> } @else {
          <div class="nx-list">
            @for (p of list(); track p.stock.id) {
              <div>
                <nx-med-row [medicine]="p.medicine" [pack]="p" />
                @if (p.conflict) { <p class="md-err" style="padding: 6px 4px 0">{{ p.conflict }}</p> }
                <div class="md-row-acts" style="align-items: center; justify-content: space-between">
                  <span class="md-qty"><button type="button" (click)="step(p, -1)" [disabled]="p.stock.quantity <= 0" [attr.aria-label]="'One less ' + p.medicine.medicine_name"><ion-icon name="remove"></ion-icon></button><b>{{ p.stock.quantity }}</b><button type="button" (click)="step(p, 1)" [attr.aria-label]="'One more ' + p.medicine.medicine_name"><ion-icon name="add"></ion-icon></button></span>
                  <a class="nx-btn sm outline" [routerLink]="['/medicines/cabinet', p.stock.id]">Edit pack</a>
                </div>
              </div>
            } @empty {
              <nx-empty-state icon="file-tray-outline" [title]="filter() === 'all' ? 'Your cabinet is empty' : 'Nothing here'" text="Add the packs you keep at home to be reminded before they expire.">
                <a class="nx-btn sm" routerLink="/medicines/cabinet/new"><ion-icon name="add"></ion-icon> Add a pack</a>
              </nx-empty-state>
            }
          </div>
        }
        <nx-med-disclaimer />
      </main>
    </ion-content>
  `,
})
export class CabinetPage {
  readonly svc = inject(MedicineService);
  private readonly toast = inject(ToastService);
  readonly f = input<CabinetFilter | undefined>();
  readonly filters = FILTERS;
  readonly filter = linkedSignal<CabinetFilter>(() => (FILTERS.some(([k]) => k === this.f()) ? this.f()! : 'all'));
  readonly list = computed(() => filterStock(this.svc.stock(), this.filter()));
  readonly isExpired = (p: StockView) => p.status === 'expired';

  ionViewWillEnter(): void {
    void this.svc.load();
  }

  step(p: StockView, by: number): void {
    void this.svc.setQuantity(p.stock, p.stock.quantity + by).catch((e) => this.toast.error(e));
  }
}
