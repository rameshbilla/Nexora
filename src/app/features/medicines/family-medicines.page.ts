import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ageOn, StockView } from '../../shared/domain/medicines';
import { VaultPerson } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { MedicineService } from './medicine.service';
import { MedicineDisclaimerComponent, MedicineRowComponent } from './medicine-ui';

/** Cabinet packs grouped by the Personal Vault person they are for, with age conflicts flagged. */
@Component({
  selector: 'nx-family-medicines',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, MedicineDisclaimerComponent, MedicineRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Family medicines" fallback="/medicines">
        <a class="nx-icon-btn" routerLink="/vault/people/new" aria-label="Add family member"><ion-icon name="person-add-outline"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @for (g of groups(); track g.key) {
          <div class="nx-section-head"><h2>{{ g.name }} @if (g.age) { <small class="nx-muted">· {{ g.age }}</small> }</h2><span class="nx-muted">{{ g.list.length }}</span></div>
          <div class="nx-list">
            @for (p of g.list; track p.stock.id) {
              <div><nx-med-row [medicine]="p.medicine" [pack]="p" />
                @if (p.conflict) { <div class="md-warn bad" style="margin-top: 8px"><ion-icon name="warning-outline"></ion-icon><span><b>Age restriction</b>{{ p.conflict }} Ask a doctor first.</span></div> }</div>
            } @empty { <p class="nx-muted" style="margin: 0; font-size: 13.5px">No packs assigned.</p> }
          </div>
        } @empty {
          <nx-empty-state icon="people-outline" title="No family members yet" text="Add people in your Personal Vault, then choose who each pack is for.">
            <a class="nx-btn sm" routerLink="/vault/people/new">Add family member</a>
          </nx-empty-state>
        }
        <p class="md-note"><ion-icon name="information-circle-outline"></ion-icon><span>Age warnings use the date of birth in the Personal Vault and the age limits you recorded. No warning does not mean a medicine is suitable.</span></p>
        <nx-med-disclaimer />
      </main>
    </ion-content>
  `,
})
export class FamilyMedicinesPage {
  readonly svc = inject(MedicineService);
  readonly groups = computed(() => {
    const stock = this.svc.stock();
    const of = (id: string | null): StockView[] => stock.filter((s) => (s.person?.id ?? null) === id);
    const shared = of(null);
    return [
      ...this.svc.persons().map((p) => ({ key: p.id, name: p.display_name, age: this.age(p), list: of(p.id) })),
      ...(shared.length ? [{ key: 'all', name: 'Everyone', age: '', list: shared }] : []),
    ];
  });

  ionViewWillEnter(): void {
    void this.svc.load();
  }

  private age(p: VaultPerson): string {
    if (!p.date_of_birth) return '';
    const y = ageOn(p.date_of_birth, this.svc.today());
    return y < 2 ? `${Math.floor(y * 12)} months` : `${Math.floor(y)} years`;
  }
}
