import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonContent, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { PortalDashboardComponent } from './portal-dashboard.component';
import { PortalService } from './portal.service';

@Component({
  selector: 'nx-portal',
  imports: [IonContent, IonRefresher, IonRefresherContent, BackHeaderComponent, PortalDashboardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="My rent & loans" />
      <main class="nx-page"><nx-portal-dashboard /></main>
    </ion-content>
  `,
})
export class PortalPage {
  private readonly svc = inject(PortalService);

  async refresh(ev: Event): Promise<void> {
    await this.svc.load();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
