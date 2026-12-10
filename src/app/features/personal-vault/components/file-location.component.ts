import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { DocRef, docRefAvailable } from '../../../core/native/doc-ref';
import { ToastService } from '../../../core/ui/toast.service';

/**
 * Folder button that shows where a file sits on this phone (e.g. "Internal storage/DCIM/Camera/IMG_1.jpg").
 * The place is worked out on the phone each time it is asked for; it is never saved or sent anywhere.
 */
@Component({
  selector: 'nx-file-location',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="loc-btn" (click)="toggle()" [attr.aria-expanded]="shown()" [attr.aria-label]="shown() ? 'Hide file location' : 'Show file location'">
      <ion-icon name="folder-open-outline"></ion-icon>@if (label()) { <span>Location</span> }
    </button>
    @if (shown()) {
      <div class="loc" role="status">
        <ion-icon name="folder-open-outline"></ion-icon>
        <span class="path">{{ path() ?? '…' }}</span>
        @if (path() && copyable()) {
          <button type="button" class="copy" (click)="copy()" aria-label="Copy location"><ion-icon name="copy-outline"></ion-icon></button>
        }
      </div>
    }
  `,
  styles: [
    `
      :host { display: contents; }
      .loc-btn { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--nx-primary); padding: 6px; border-radius: 10px; cursor: pointer; font: inherit; font-size: 13px; }
      .loc-btn ion-icon { font-size: 18px; }
      .loc { flex-basis: 100%; display: flex; align-items: flex-start; gap: 6px; padding: 8px 10px; margin-top: 4px; border-radius: 10px; background: var(--nx-surface-2, rgba(127, 127, 127, 0.08)); font-size: 12.5px; color: var(--nx-ink); }
      .loc > ion-icon { flex: none; font-size: 16px; margin-top: 1px; color: var(--nx-muted); }
      .path { flex: 1; min-width: 0; word-break: break-all; }
      .copy { flex: none; border: 0; background: none; color: var(--nx-primary); padding: 0 2px; cursor: pointer; }
    `,
  ],
})
export class FileLocationComponent {
  private readonly toast = inject(ToastService);

  /** The phone's content reference; null for files on another phone or web links. */
  readonly uri = input<string | null>(null);
  /** Shown when the place cannot be worked out here. */
  readonly fallback = input('Location not available on this phone');
  /** Show the word "Location" next to the icon. */
  readonly label = input(false);

  readonly shown = signal(false);
  readonly path = signal<string | null>(null);
  readonly copyable = signal(false);

  async toggle(): Promise<void> {
    if (this.shown()) return void this.shown.set(false);
    this.shown.set(true);
    this.path.set(null);
    const uri = this.uri();
    let found: string | null = null;
    if (uri && docRefAvailable()) found = (await DocRef.locate({ uri }).catch(() => ({ path: null }))).path;
    this.copyable.set(!!found);
    this.path.set(found || this.fallback());
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.path() ?? '');
      await this.toast.show('Location copied', 'success');
    } catch {
      await this.toast.show('Could not copy', 'error');
    }
  }
}
