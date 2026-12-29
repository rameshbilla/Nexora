import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonContent } from '@ionic/angular';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { ErrorStateComponent } from '../../shared/ui/empty-state.component';
import { PortalService } from './portal.service';
import { StatementComponent } from './statement.component';

@Component({
  selector: 'nx-portal-statements',
  imports: [IonContent, BackHeaderComponent, ErrorStateComponent, StatementComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header title="Statements" fallback="/portal" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        <nx-statement [customers]="svc.customers()" />
      </main>
    </ion-content>
  `,
})
export class PortalStatementsPage {
  readonly svc = inject(PortalService);
}
