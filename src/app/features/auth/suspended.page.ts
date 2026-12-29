import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { formatPhone } from '../../core/auth/identifier';
import { LogoComponent } from '../../shared/ui/logo.component';
import { phoneDigits } from '../rentals/rental-labels';

/** Shown when the owner suspended or closed this customer's account. */
@Component({
  selector: 'nx-suspended',
  imports: [IonContent, IonIcon, RouterLink, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <main class="pt-auth">
        <header class="top">
          <nx-logo [size]="32" />
          <h1>{{ closed() ? 'Account closed' : 'Account suspended' }}</h1>
          <p>{{ closed() ? 'This account can no longer be used' : 'You cannot use Nexora right now' }}</p>
        </header>
        <section class="nx-card box">
          @if (info()?.reason; as r) { <div class="nx-banner warn"><ion-icon name="information-circle-outline"></ion-icon><span><b>Reason:</b> {{ r }}</span></div> }
          <p>Your rent, loan and payment records are safe. {{ closed() ? 'For copies of your records, contact' : 'To use your account again, contact' }} {{ info()?.owner?.name || 'your owner or lender' }}.</p>
          @if (info()?.owner?.phone; as p) {
            <a class="nx-btn" [href]="'tel:' + p"><ion-icon name="call-outline"></ion-icon> Call {{ show(p) }}</a>
            <a class="nx-btn outline" [href]="'https://wa.me/' + digits(p)" target="_blank" rel="noopener"><ion-icon name="logo-whatsapp"></ion-icon> WhatsApp</a>
          }
        </section>
        <section class="under"><a class="link" routerLink="/auth/sign-in">Back to Sign In</a></section>
      </main>
    </ion-content>
  `,
})
export class SuspendedPage {
  readonly info = inject(AuthService).blocked;
  readonly closed = computed(() => this.info()?.status === 'deactivated');
  readonly show = formatPhone;
  readonly digits = phoneDigits;
}
