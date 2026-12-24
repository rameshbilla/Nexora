import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { filter, map } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { AppConfigService } from '../../core/config/app-config.service';
import { AppUpdateService } from '../../core/config/app-update.service';
import { noteLines } from '../../features/update/release-notes';

/** The newest version whose "what's new" popup was already shown (once per version). */
const SEEN_KEY = 'nx.update_popup_seen';

/**
 * App-wide notices set by admins: a full-screen "update required" when this version is
 * below the minimum, otherwise a dismissible maintenance or "update available" strip.
 * A new release also opens a "What's new" popup once, with the button that downloads it.
 */
@Component({
  selector: 'nx-app-notice',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (config.updateRequired()) {
      <div class="block" role="alertdialog" aria-labelledby="upd-h" aria-describedby="upd-p">
        <div class="box">
          <ion-icon name="cloud-download-outline" aria-hidden="true"></ion-icon>
          <h2 id="upd-h">Update required</h2>
          <p id="upd-p">{{ config.updateMessage() }}</p>
          <p class="ver">You have version {{ config.appVersion }}.</p>
          @if (config.latestRelease(); as r) {
            <ul class="notes">@for (l of lines(r.notes).slice(0, 6); track $index) { <li>{{ l }}</li> }</ul>
          }
          @if (config.latestRelease(); as r) {
            <button class="nx-btn" type="button" (click)="upd.update(r)" [disabled]="busy()">{{ upd.inApp ? upd.label() : 'Update Nexora' }}</button>
            @if (errorText(); as e) { <p class="ver err">{{ e }}</p> }
          } @else {
            <a class="nx-btn" [href]="config.downloadUrl() ?? config.storeUrl" target="_blank" rel="noopener">Update Nexora</a>
          }
          <a class="more" routerLink="/update">See everything that's new</a>
        </div>
      </div>
    } @else if (config.maintenance().enabled && !dismissed().has('maint')) {
      <div class="strip nx-banner warn" role="status">
        <ion-icon name="construct-outline" aria-hidden="true"></ion-icon>
        <span>{{ config.maintenance().message || 'Nexora is under maintenance. Some things may not work for a while.' }}</span>
        <button type="button" aria-label="Dismiss" (click)="dismiss('maint')"><ion-icon name="close"></ion-icon></button>
      </div>
    } @else if (popup(); as r) {
      <div class="block dim" role="dialog" aria-labelledby="new-h">
        <div class="box card">
          <ion-icon name="rocket-outline" aria-hidden="true"></ion-icon>
          <h2 id="new-h">Nexora {{ r.version }} is here</h2>
          <p class="ver">What's new in this update:</p>
          <ul class="notes">@for (l of lines(r.notes).slice(0, 6); track $index) { <li>{{ l }}</li> }</ul>
          <button class="nx-btn" type="button" (click)="updateNow(r)" [disabled]="busy()">{{ upd.label() }}</button>
          @if (errorText(); as e) { <p class="ver err">{{ e }}</p> }
          <a class="more" routerLink="/update" (click)="seen(r.version)">See all changes</a>
          <button type="button" class="later" (click)="seen(r.version)">Later</button>
        </div>
      </div>
    } @else if (config.updateAvailable() && !dismissed().has('update') && !onUpdatePage()) {
      <div class="strip nx-banner info" role="status">
        <ion-icon name="cloud-download-outline" aria-hidden="true"></ion-icon>
        <a routerLink="/update">{{ config.updateMessage() }}</a>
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
    .box .ver.err { color: var(--nx-danger); }
    .box .nx-btn { margin-top: 10px; width: 100%; text-decoration: none; text-align: center; }
    .block.dim { background: rgba(10, 8, 30, 0.55); }
    .box.card { background: var(--nx-surface, #fff); border-radius: 20px; padding: 22px 20px; box-shadow: var(--nx-shadow-card); max-height: 86vh; overflow: auto; }
    .notes { align-self: stretch; text-align: left; margin: 4px 0 0; padding-left: 20px; display: grid; gap: 6px; font-size: 14px; line-height: 1.45; }
    .more { color: var(--nx-primary); font-size: 13.5px; font-weight: 600; text-decoration: none; }
    .later { background: none; border: 0; color: var(--nx-muted); font: 500 14px var(--nx-font-body); padding: 6px; cursor: pointer; }
    .strip { position: fixed; left: 10px; right: 10px; bottom: calc(76px + env(safe-area-inset-bottom, 0px)); z-index: 9999; margin: 0; font-size: 13px; box-shadow: var(--nx-shadow-card); }
    .strip span, .strip a { flex: 1; color: inherit; }
    .strip button { background: none; border: 0; color: inherit; font-size: 18px; padding: 2px; cursor: pointer; display: inline-flex; }
  `,
})
export class AppNoticeComponent {
  readonly config = inject(AppConfigService);
  readonly upd = inject(AppUpdateService);
  private readonly router = inject(Router);
  readonly busy = computed(() => ['working', 'permission'].includes(this.upd.state().kind));
  readonly errorText = computed(() => { const s = this.upd.state(); return s.kind === 'error' ? s.message : null; });
  readonly dismissed = signal(new Set<string>());
  readonly lines = noteLines;
  private readonly seenVersion = signal(localStorage.getItem(SEEN_KEY) ?? '');
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: '' },
  );
  readonly onUpdatePage = computed(() => this.url().startsWith('/update'));
  /** The newest release, until its popup has been seen (not on sign-in screens or the update page). */
  readonly popup = computed(() => {
    const r = this.config.latestRelease();
    const u = this.url();
    if (!r || !this.config.updateAvailable() || r.version === this.seenVersion()) return null;
    if (u.startsWith('/update') || u.startsWith('/lock') || u === '' ) return null;
    return r;
  });

  /** From the "What's new" popup: the update page shows the download progress. */
  updateNow(r: { version: string; apk_url: string }): void {
    this.seen(r.version);
    if (this.upd.inApp) void this.router.navigateByUrl('/update');
    void this.upd.update(r);
  }

  seen(version: string): void {
    localStorage.setItem(SEEN_KEY, version);
    this.seenVersion.set(version);
  }

  dismiss(k: string): void {
    this.dismissed.update((s) => new Set(s).add(k));
  }
}
