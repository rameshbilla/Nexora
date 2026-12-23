import { ChangeDetectionStrategy, Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { environment } from '../../../environments/environment';
import { ToastService } from '../../core/ui/toast.service';
import { longDate } from '../../shared/domain/dates';
import { ReleaseInfo } from '../../shared/domain/app-share';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { LogoComponent } from '../../shared/ui/logo.component';
import { AppShareService } from './app-share.service';

/** Invite people to Nexora: the APK download link with a short text about the app. */
@Component({
  selector: 'nx-share-app',
  imports: [IonContent, IonIcon, BackHeaderComponent, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Share Nexora" fallback="/tabs/profile" />
      <main class="nx-page">
        <section class="nx-card hero">
          <nx-logo [size]="34" />
          <p>Send Nexora to family and friends. They get the download link for Android, how to install it and what Nexora does.</p>
        </section>

        <div class="nx-section-head"><h2>Version to share</h2></div>
        @if (svc.releases().length) {
          <div class="nx-list" role="radiogroup" aria-label="Version to share">
            @for (r of svc.releases(); track r.version; let first = $first) {
              <label class="nx-row ver" [class.on]="picked()?.version === r.version">
                <input type="radio" name="ver" [checked]="picked()?.version === r.version" (change)="pick(r)" />
                <span class="body">
                  <span class="title">Nexora {{ r.version }} @if (first) { <span class="nx-pill ok">Latest</span> } @if (r.version === current) { <span class="nx-pill info">Yours</span> }</span>
                  <span class="sub">Released {{ date(r.released_at) }}</span>
                </span>
              </label>
            }
          </div>
          <p class="nx-muted small">Only the newest versions can still be downloaded.</p>
        } @else if (svc.loaded()) {
          <div class="nx-banner warn"><ion-icon name="cloud-offline-outline"></ion-icon><span>The download link could not be loaded (offline?). You can still share the text about Nexora.</span></div>
        } @else {
          <p class="nx-muted small">Loading versions…</p>
        }

        <div class="nx-field">
          <label for="sa-text">Message</label>
          <textarea id="sa-text" rows="14" [value]="text()" (input)="text.set($any($event.target).value); edited.set(true)"></textarea>
          @if (edited()) { <button class="link" type="button" (click)="resetText()">Use the standard message</button> }
        </div>

        <button class="nx-btn share-main" type="button" (click)="share()"><ion-icon name="share-social-outline"></ion-icon> Share Nexora</button>
        <div class="nx-grid-2">
          <button class="nx-btn outline" type="button" (click)="copy(text(), 'Message copied')"><ion-icon name="copy-outline"></ion-icon> Copy message</button>
          <button class="nx-btn outline" type="button" [disabled]="!picked()" (click)="copy(picked()!.apk_url, 'Download link copied')"><ion-icon name="link-outline"></ion-icon> Copy link</button>
        </div>
        <button class="nx-btn ghost" type="button" (click)="shareAbout()"><ion-icon name="information-circle-outline"></ion-icon> Share only the text about Nexora</button>
      </main>
    </ion-content>
  `,
  styles: `
    .hero { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
    .hero p { margin: 0; font-size: 14px; }
    .ver { cursor: pointer; }
    .ver input { margin: 0 4px 0 2px; accent-color: var(--nx-primary); width: 18px; height: 18px; }
    .ver.on { outline: 1.5px solid var(--nx-primary); border-radius: 14px; }
    .small { font-size: 12px; margin: 0; }
    textarea { font-size: 13.5px !important; line-height: 1.45; resize: vertical; }
    .link { align-self: flex-start; background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .nx-btn { display: inline-flex; gap: 8px; align-items: center; justify-content: center; }
  `,
})
export class ShareAppPage implements OnInit {
  readonly svc = inject(AppShareService);
  private readonly toast = inject(ToastService);
  readonly current = environment.appVersion;

  private readonly chosen = signal<ReleaseInfo | null>(null);
  readonly picked = computed(() => this.chosen() ?? this.svc.latest());
  readonly text = signal('');
  readonly edited = signal(false);

  constructor() {
    // Keep the message in step with the chosen version until the user edits it.
    effect(() => {
      const t = this.svc.inviteText(this.picked());
      if (!untracked(this.edited)) this.text.set(t);
    });
  }

  ngOnInit(): void {
    void this.svc.load();
  }

  pick(r: ReleaseInfo): void {
    const before = this.picked();
    this.chosen.set(r);
    // An edited message keeps the user's words; only the link and version change.
    if (this.edited() && before) this.text.update((t) => t.split(before.apk_url).join(r.apk_url).split(`Nexora ${before.version}`).join(`Nexora ${r.version}`));
  }

  resetText(): void {
    this.edited.set(false);
    this.text.set(this.svc.inviteText(this.picked()));
  }

  async share(): Promise<void> {
    if ((await this.svc.share('Nexora', this.text())) === 'copied') await this.toast.show('Message copied. Paste it in any chat.', 'success');
  }

  async shareAbout(): Promise<void> {
    if ((await this.svc.share('About Nexora', this.svc.about())) === 'copied') await this.toast.show('Copied', 'success');
  }

  async copy(text: string, done: string): Promise<void> {
    await navigator.clipboard.writeText(text);
    await this.toast.show(done, 'success');
  }

  date(iso: string): string {
    return longDate(iso);
  }
}
