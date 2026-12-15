import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { AppConfigService } from '../../core/config/app-config.service';

/**
 * App-wide notices set by admins: a full-screen "update required" when this version is
 * below the minimum, otherwise a dismissible maintenance or "update available" strip.
 */
@Component({
  selector: 'nx-app-notice',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (config.updateRequired()) {
      <div class="block" role="alertdialog" aria-labelledby="upd-h" aria-describedby="upd-p">
        <div class="box">
          <ion-icon name="cloud-download-outline" aria-hidden="true"></ion-icon>
          <h2 id="upd-h">Update required</h2>
          <p id="upd-p">{{ config.updateMessage() }}</p>
          <p class="ver">You have version {{ config.appVersion }}.</p>
          <a class="nx-btn" [href]="config.storeUrl" target="_blank" rel="noopener">Update Nexora</a>
        </div>
      </div>
    } @else if (config.maintenance().enabled && !dismissed().has('maint')) {
      <div class="strip nx-banner warn" role="status">
        <ion-icon name="construct-outline" aria-hidden="true"></ion-icon>
        <span>{{ config.maintenance().message || 'Nexora is under maintenance. Some things may not work for a while.' }}</span>
        <button type="button" aria-label="Dismiss" (click)="dismiss('maint')"><ion-icon name="close"></ion-icon></button>
      </div>
    } @else if (config.updateAvailable() && !dismissed().has('update')) {
      <div class="strip nx-banner info" role="status">
        <ion-icon name="cloud-download-outline" aria-hidden="true"></ion-icon>
        <a [href]="config.storeUrl" target="_blank" rel="noopener">{{ config.updateMessage() }}</a>
        <button type="button" aria-label="Dismiss" (click)="dismiss('update')"><ion-icon name="close"></ion-icon></button>
      </div>
    }
  `,
  styles: `
    .block { position: fixed; inset: 0; z-index: 100000; background: var(--nx-bg, #fff); display: grid; place-items: center; padding: 24px; }
    .box { max-width: 360px; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; }
    .box ion-icon { font-size: 52px; color: var(--nx-primary); }
    .box h2 { font-family: var(--nx-font-display); margin: 0; font-size: 21px; }
    .box p { margin: 0; font-size: 14.5px; line-height: 1.5; }
    .box .ver { color: var(--nx-muted); font-size: 12.5px; }
    .box .nx-btn { margin-top: 10px; width: 100%; text-decoration: none; text-align: center; }
    .strip { position: fixed; left: 10px; right: 10px; bottom: calc(76px + env(safe-area-inset-bottom, 0px)); z-index: 9999; margin: 0; font-size: 13px; box-shadow: var(--nx-shadow-card); }
    .strip span, .strip a { flex: 1; color: inherit; }
    .strip button { background: none; border: 0; color: inherit; font-size: 18px; padding: 2px; cursor: pointer; display: inline-flex; }
  `,
})
export class AppNoticeComponent {
  readonly config = inject(AppConfigService);
  readonly dismissed = signal(new Set<string>());

  dismiss(k: string): void {
    this.dismissed.update((s) => new Set(s).add(k));
  }
}
