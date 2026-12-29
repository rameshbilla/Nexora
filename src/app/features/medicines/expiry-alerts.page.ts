import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { shortDate } from '../../shared/domain/dates';
import { StockView } from '../../shared/domain/medicines';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { MedicineService } from './medicine.service';
import { MedicineRowComponent } from './medicine-ui';

/** Expired packs, packs expiring in 30 days, packs without a date, and their reminders. */
@Component({
  selector: 'nx-expiry-alerts',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, MedicineRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Expiry alerts" fallback="/medicines" />
      <main class="nx-page">
        @if (svc.expired().length) { <div class="md-warn bad"><ion-icon name="alert-circle-outline"></ion-icon><span><b>Do not use expired medicines</b>Ask a pharmacist how to dispose of them.</span></div> }
        @for (g of groups(); track g.title) {
          <div class="nx-section-head"><h2>{{ g.title }}</h2><span class="nx-muted">{{ g.list.length }}</span></div>
          <div class="nx-list">
            @for (p of g.list; track p.stock.id) {
              <div><nx-med-row [medicine]="p.medicine" [pack]="p" />
                <div class="md-row-acts" style="align-items: center">
                  <small class="nx-muted" style="flex: 1">{{ reminders(p) }}</small>
                  @if (svc.upcomingReminders(p.stock.id).length) { <button class="nx-btn sm outline" type="button" (click)="dismiss(p)">Stop reminding</button> }
                  <a class="nx-btn sm outline" [routerLink]="['/medicines/cabinet', p.stock.id]">Edit pack</a>
                </div></div>
            }
          </div>
        } @empty {
          <nx-empty-state icon="checkmark-circle-outline" title="No expiry alerts" text="Packs show here when they expire within 30 days, have expired, or have no expiry date." />
        }
      </main>
    </ion-content>
  `,
})
export class ExpiryAlertsPage {
  readonly svc = inject(MedicineService);
  private readonly toast = inject(ToastService);
  readonly groups = computed(() =>
    [
      { title: 'Expired', list: this.svc.expired() },
      { title: 'Expiring in 30 days', list: this.svc.expiring() },
      { title: 'No expiry date', list: this.svc.stock().filter((s) => s.status === 'no_date') },
    ].filter((g) => g.list.length),
  );

  ionViewWillEnter(): void {
    void this.svc.load();
  }

  reminders(p: StockView): string {
    const d = this.svc.upcomingReminders(p.stock.id);
    return d.length ? `Reminders: ${d.map(shortDate).join(', ')}` : 'No reminders coming';
  }

  dismiss(p: StockView): void {
    void this.svc.dismiss(p.stock.id).then(() => this.toast.show('Reminders stopped for this pack', 'success'), (e) => this.toast.error(e));
  }
}
