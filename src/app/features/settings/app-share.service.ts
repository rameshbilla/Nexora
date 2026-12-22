import { computed, inject, Injectable, signal } from '@angular/core';
import { AppConfigService } from '../../core/config/app-config.service';
import { DataGateway, isQueued } from '../../core/data/data-gateway';
import { shareText } from '../../core/native/file-export';
import { ABOUT_NEXORA, appInviteText, LoginDetails, loginDetailsText, ReleaseInfo, shareableReleases } from '../../shared/domain/app-share';

/**
 * Sharing Nexora with other people: the APK download link (the app is not on the Play Store)
 * with a short text about Nexora, and a new user's sign-in details.
 */
@Injectable({ providedIn: 'root' })
export class AppShareService {
  private readonly gateway = inject(DataGateway);
  private readonly config = inject(AppConfigService);

  /** APKs that can still be downloaded, newest first. */
  readonly releases = signal<ReleaseInfo[]>([]);
  readonly latest = computed(() => this.releases()[0] ?? null);
  readonly loaded = signal(false);
  /** The admin's text if set, else the built-in one. */
  readonly about = computed(() => this.config.aboutText() ?? ABOUT_NEXORA);

  /** Loads the published APKs (public function, works for every user). Never throws. */
  async load(): Promise<void> {
    try {
      const list = await this.gateway.rpc<ReleaseInfo[]>('app_releases_since', { p_version: '0.0.0' });
      if (Array.isArray(list) && !isQueued(list)) this.releases.set(shareableReleases(list));
    } catch {
      /* offline: invites go without a link */
    } finally {
      this.loaded.set(true);
    }
  }

  inviteText(release: ReleaseInfo | null = this.latest(), about = this.about()): string {
    return appInviteText(release, about);
  }

  loginText(d: LoginDetails, release: ReleaseInfo | null = this.latest()): string {
    return loginDetailsText(d, release, this.about());
  }

  /** Opens the share sheet. 'copied' where there is none (text is on the clipboard); null if closed. */
  async share(title: string, text: string): Promise<'shared' | 'copied' | null> {
    try {
      return await shareText(title, text);
    } catch {
      return null;
    }
  }
}
