import { inject, Injectable, NgZone, signal } from '@angular/core';
import { AppUpdater, inAppUpdateAvailable, UpdateStage } from '../native/app-updater';

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'permission' }
  | { kind: 'working'; stage: UpdateStage; percent: number }
  | { kind: 'error'; message: string };

/**
 * "Update now": on the Android app, downloads and installs the new version inside the app
 * (Android asks once to allow installs from Nexora, and may show its own Update dialog).
 * Elsewhere (web, or a build without the updater) it opens the download link as before.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly zone = inject(NgZone);
  readonly state = signal<UpdateState>({ kind: 'idle' });
  readonly inApp = inAppUpdateAvailable();

  async update(release: { version: string; apk_url: string }): Promise<void> {
    if (!this.inApp) {
      window.open(release.apk_url, '_blank', 'noopener');
      return;
    }
    if (this.state().kind === 'working') return;
    try {
      let { allowed } = await AppUpdater.canInstall();
      if (!allowed) {
        this.state.set({ kind: 'permission' });
        ({ allowed } = await AppUpdater.openInstallSettings());
        if (!allowed) {
          this.state.set({ kind: 'error', message: 'Turn on "Allow from this source" for Nexora to install the update.' });
          return;
        }
      }
      this.state.set({ kind: 'working', stage: 'download', percent: 0 });
      const sub = await AppUpdater.addListener('progress', (p) => this.zone.run(() => this.state.set({ kind: 'working', stage: p.stage, percent: p.percent })));
      try {
        await AppUpdater.install({ url: release.apk_url, version: release.version });
        // Android normally closes the app while installing; if it is still open, it is done.
        this.state.set({ kind: 'idle' });
      } finally {
        await sub.remove();
      }
    } catch (e) {
      const err = e as { message?: string; code?: string };
      this.zone.run(() => this.state.set(err.code === 'cancelled' ? { kind: 'idle' } : { kind: 'error', message: err.message || 'The update could not be installed. Try again.' }));
    }
  }

  /** Short text for the button / status line. */
  label(): string {
    const s = this.state();
    if (s.kind === 'permission') return 'Waiting for permission…';
    if (s.kind !== 'working') return this.inApp ? 'Update now' : 'Download update';
    switch (s.stage) {
      case 'download': return `Downloading… ${s.percent}%`;
      case 'verify': return 'Checking the update…';
      case 'install': return 'Installing…';
      case 'confirm': return 'Tap Update to finish';
    }
  }
}
