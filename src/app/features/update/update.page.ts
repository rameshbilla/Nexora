import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { AppConfigService } from '../../core/config/app-config.service';
import { AppUpdateService } from '../../core/config/app-update.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { noteLines } from './release-notes';

const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** "What's new" for every version newer than this app, and the button that downloads the update. */
@Component({
  selector: 'nx-update',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="App update" fallback="/tabs/home" />
      <main class="nx-page wrap">
        @if (loading()) {
          <p class="nx-muted">Checking for updates…</p>
        } @else if (config.latestRelease(); as latest) {
          <section class="nx-card hero">
            <ion-icon name="rocket-outline" aria-hidden="true"></ion-icon>
            <h1>Nexora {{ latest.version }} is available</h1>
            <p class="nx-muted">You have version {{ config.appVersion }}.</p>
            <button class="nx-btn" type="button" (click)="upd.update(latest)" [disabled]="upd.state().kind === 'working' || upd.state().kind === 'permission'">
              <ion-icon name="cloud-download-outline"></ion-icon> {{ upd.label() }}
            </button>
            @if (upd.state(); as st) {
              @if (st.kind === 'working') {
                <div class="bar" role="progressbar" [attr.aria-valuenow]="st.percent" aria-valuemin="0" aria-valuemax="100"><i [style.width.%]="st.stage === 'download' ? st.percent : 100"></i></div>
              } @else if (st.kind === 'error') {
                <p class="err" role="alert">{{ st.message }}</p>
                <a class="alt" [href]="latest.apk_url" target="_blank" rel="noopener">Download in the browser instead</a>
              }
            }
            @if (upd.inApp) {
              <p class="how">Nexora downloads and installs the update here. The first time, Android asks you to allow installs from Nexora, and it may ask you to tap <b>Update</b>. The app then restarts; your data stays as it is.</p>
            } @else {
              <p class="how">After the download, open the file and tap <b>Update</b>. If Android asks, allow installing apps from your browser. Your data stays as it is.</p>
            }
          </section>

          <h2 class="nx-section-head">What's new</h2>
          @for (r of config.releases(); track r.version) {
            <section class="nx-card rel">
              <div class="rel-head"><b>Version {{ r.version }}</b>@if (r.mandatory) { <span class="nx-pill warn">Required</span> }<span class="nx-muted">{{ fmt(r.released_at) }}</span></div>
              <ul>
                @for (line of lines(r.notes); track $index) { <li>{{ line }}</li> }
              </ul>
            </section>
          }
        } @else {
          <section class="nx-card hero">
            <ion-icon name="checkmark-circle" aria-hidden="true"></ion-icon>
            <h1>You're up to date</h1>
            <p class="nx-muted">Nexora {{ config.appVersion }} is the latest version.</p>
          </section>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { display: flex; flex-direction: column; gap: 14px; }
    .hero { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding: 22px 16px; }
    .hero > ion-icon { font-size: 46px; color: var(--nx-primary); }
    .hero h1 { font: 700 19px var(--nx-font-display); margin: 0; }
    .hero p { margin: 0; }
    .hero .nx-btn { width: 100%; margin-top: 8px; display: inline-flex; gap: 8px; align-items: center; justify-content: center; text-decoration: none; }
    .bar { width: 100%; height: 8px; border-radius: 99px; background: var(--nx-surface-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--nx-primary); border-radius: inherit; transition: width .3s; }
    .alt { font-size: 13px; color: var(--nx-primary); font-weight: 600; }
    .err { color: var(--nx-danger); font-size: 13px; margin: 0; }
    .how { font-size: 12.5px; color: var(--nx-muted); line-height: 1.45; }
    .nx-section-head { margin: 6px 0 0; font-size: 16px; }
    .rel-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .rel-head .nx-muted { margin-left: auto; font-size: 12px; }
    .rel ul { margin: 10px 0 0; padding-left: 20px; display: grid; gap: 6px; font-size: 14px; line-height: 1.45; }
  `,
})
export class UpdatePage implements OnInit {
  readonly config = inject(AppConfigService);
  readonly upd = inject(AppUpdateService);
  readonly loading = signal(true);
  readonly lines = noteLines;

  async ngOnInit(): Promise<void> {
    await this.config.load();
    await this.config.loadReleases();
    this.loading.set(false);
  }

  fmt(iso: string): string {
    return day.format(new Date(iso));
  }
}
