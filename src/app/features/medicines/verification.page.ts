import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { longDate } from '../../shared/domain/dates';
import { SOURCE_TYPES } from '../../shared/domain/medicines';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { MedicineService } from './medicine.service';

/** Which records were checked against a source, and which still need it. */
@Component({
  selector: 'nx-medicine-verification',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Sources and verification" fallback="/medicines" />
      <main class="nx-page">
        <div class="nx-banner info"><ion-icon name="shield-checkmark-outline"></ion-icon><span>“Checked against source” means you compared the record with that source on that date. Nexora does not verify medicines itself.</span></div>
        <section class="nx-card md-fact"><h2>Sources you can check against</h2>
          @for (t of types; track t.label) { <p><b>{{ t.label }}</b><br /><span class="nx-muted">{{ t.hint }}</span></p> }</section>
        @for (g of groups(); track g.title) {
          <div class="nx-section-head"><h2>{{ g.title }}</h2><span class="nx-muted">{{ g.list.length }}</span></div>
          <div class="nx-list">
            @for (r of g.list; track r.m.id) {
              <a class="nx-row" [routerLink]="['/medicines', r.m.id, 'sources']"><span [class]="'nx-tile ' + g.color"><ion-icon [name]="g.icon" aria-hidden="true"></ion-icon></span><span class="body"><span class="title">{{ r.m.medicine_name }}</span><span class="sub">{{ r.sub }}</span></span><ion-icon name="chevron-forward" class="nx-muted"></ion-icon></a>
            }
          </div>
        } @empty { <nx-empty-state icon="shield-outline" title="No medicines yet" text="Saved medicines are listed here until you check them." /> }
      </main>
    </ion-content>
  `,
})
export class VerificationPage {
  readonly svc = inject(MedicineService);
  readonly types = Object.values(SOURCE_TYPES).filter((t) => t.trusted);
  readonly groups = computed(() => {
    const rows = this.svc.medicines().map((m) => {
      const v = this.svc.verification(m);
      return { m, state: v.state, sub: v.source ? `${v.label} · ${v.source.source_name} · ${longDate(v.source.verified_date!)}` : v.label };
    });
    return [
      { title: 'Needs a new check', state: 'needs_recheck', color: 'amber', icon: 'refresh-outline' },
      { title: 'Unverified', state: 'unverified', color: 'orange', icon: 'shield-outline' },
      { title: 'Checked', state: 'verified', color: 'green', icon: 'shield-checkmark-outline' },
    ].map((g) => ({ ...g, list: rows.filter((r) => r.state === g.state) })).filter((g) => g.list.length);
  });

  ionViewWillEnter(): void {
    void this.svc.load();
  }
}
