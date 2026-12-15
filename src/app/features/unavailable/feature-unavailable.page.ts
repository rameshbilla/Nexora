import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { map } from 'rxjs';
import { blockFor } from '../../core/config/app-config';
import { AppConfigService } from '../../core/config/app-config.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

/** Shown instead of a feature an admin has switched off, paused or limited. */
@Component({
  selector: 'nx-feature-unavailable',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="name()" fallback="/tabs/home" />
      <main class="nx-page">
        <section class="nx-card msg">
          <ion-icon [name]="icon()" aria-hidden="true"></ion-icon>
          <h2>{{ heading() }}</h2>
          <p>{{ text() }}</p>
          <p class="nx-muted safe">Your saved data is safe and will be here when it's back.</p>
          @if (reason() === 'update') {
            <a class="nx-btn" [href]="config.storeUrl" target="_blank" rel="noopener">Update Nexora</a>
          }
          <a class="nx-btn outline" routerLink="/tabs/home">Go to Home</a>
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    .msg { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 28px 18px; }
    .msg ion-icon { font-size: 44px; color: var(--nx-primary); }
    .msg h2 { font-family: var(--nx-font-display); font-size: 19px; margin: 0; }
    .msg p { margin: 0; font-size: 14px; line-height: 1.5; }
    .safe { font-size: 12.5px; }
    .nx-btn { width: 100%; text-align: center; text-decoration: none; }
  `,
})
export class FeatureUnavailablePage {
  readonly config = inject(AppConfigService);
  private readonly key = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map((p) => p.get('feature') ?? '')), { initialValue: '' });
  private readonly block = computed(() => blockFor(this.config.featureByKey(this.key()), this.config.plan(), this.config.appVersion));
  readonly reason = computed(() => this.block()?.reason ?? 'disabled');
  readonly name = computed(() => this.config.featureByKey(this.key())?.name ?? 'Not available');
  readonly icon = computed(() => ({ maintenance: 'construct-outline', update: 'cloud-download-outline', plan: 'lock-closed-outline', disabled: 'time-outline' })[this.reason()]);
  readonly heading = computed(
    () => ({ maintenance: 'Under maintenance', update: 'Update needed', plan: 'Not in your plan', disabled: 'Not available right now' })[this.reason()],
  );
  readonly text = computed(() => {
    const b = this.block();
    if (!b) return 'This is available again. Go back and open it.';
    switch (b.reason) {
      case 'maintenance':
        return b.feature.maintenance_message || 'We are improving this feature. Please try again a little later.';
      case 'update':
        return `This feature needs Nexora ${b.feature.min_app_version} or newer. You have ${this.config.appVersion}.`;
      case 'plan':
        return 'This feature is part of Nexora Premium.';
      default:
        return 'This feature has been paused for now.';
    }
  });
}
