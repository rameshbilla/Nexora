import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { environment } from '../../../environments/environment';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { LogoComponent } from '../../shared/ui/logo.component';

@Component({
  selector: 'nx-about',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="About Nexora" fallback="/tabs/profile" />
      <main class="nx-page about">
        <nx-logo [size]="40" />
        <p>Your Life. Your Money. One Place.</p>
        <dl class="nx-card nx-kv">
          <dt>Version</dt><dd>{{ version }}</dd>
          <dt>Build</dt><dd>{{ env }}</dd>
        </dl>
        <section class="nx-card demo" aria-label="Testing and demo only">
          <h2><ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon> For testing and demo only</h2>
          <p>Nexora is a personal project made for testing and demonstration. It is not a registered company, chit fund, lender or financial service.</p>
          <p>The chit, rent and loan records, receipts and statements made here are samples of how the app works. They are not legal documents. Do not use Nexora to run a real chit or to collect real money.</p>
        </section>
        <p class="nx-muted small">Nexora tracks money; it does not lend, make payments or hold funds. AI features are powered by Anthropic's Claude.</p>
        <a class="nx-btn" routerLink="/settings/share-app"><ion-icon name="share-social-outline"></ion-icon> Share Nexora with others</a>
        <a [href]="privacy" target="_blank" rel="noopener">Privacy Policy</a>
      </main>
    </ion-content>
  `,
  styles: `
    .about { align-items: center; text-align: center; }
    .about .nx-card { width: 100%; text-align: left; }
    .demo { display: flex; flex-direction: column; gap: 8px; font-size: 13.5px; line-height: 1.5; border-left: 4px solid var(--nx-warning); } .demo h2 { display: flex; align-items: center; gap: 8px; margin: 0; font: 600 15px var(--nx-font-display); } .demo ion-icon { color: var(--nx-warning); font-size: 20px; flex: none; }
    p { margin: 0; } .small { font-size: 12.5px; }
    a { color: var(--nx-primary); font-weight: 600; }
    a.nx-btn { color: var(--nx-primary-contrast); width: 100%; display: inline-flex; gap: 8px; align-items: center; justify-content: center; text-decoration: none; }
  `,
})
export class AboutPage {
  readonly version = environment.appVersion;
  readonly env = environment.name;
  readonly privacy = environment.privacyPolicyUrl;
}
