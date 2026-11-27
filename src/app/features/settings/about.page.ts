import { ChangeDetectionStrategy, Component } from '@angular/core';
import { IonContent } from '@ionic/angular';
import { environment } from '../../../environments/environment';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { LogoComponent } from '../../shared/ui/logo.component';

@Component({
  selector: 'nx-about',
  imports: [IonContent, BackHeaderComponent, LogoComponent],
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
        <p class="nx-muted small">Nexora tracks money; it does not lend, make payments or hold funds. AI features are powered by Anthropic's Claude.</p>
        <a [href]="privacy" target="_blank" rel="noopener">Privacy Policy</a>
      </main>
    </ion-content>
  `,
  styles: `
    .about { align-items: center; text-align: center; }
    .about .nx-card { width: 100%; text-align: left; }
    p { margin: 0; } .small { font-size: 12.5px; }
    a { color: var(--nx-primary); font-weight: 600; }
  `,
})
export class AboutPage {
  readonly version = environment.appVersion;
  readonly env = environment.name;
  readonly privacy = environment.privacyPolicyUrl;
}
