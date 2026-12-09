import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { DocRef, docRefAvailable, PickedRef } from '../../../core/native/doc-ref';
import { ToastService } from '../../../core/ui/toast.service';
import { ParsedLink, parseLink } from '../../../shared/domain/personal-vault';

export type PickedSource = { kind: 'device'; items: PickedRef[] } | { kind: 'link'; link: ParsedLink; label: string };

/**
 * Choose where a document's file is: a file on this phone (Files, Downloads, Google Drive and
 * other document apps all appear in Android's picker), a gallery photo, a new camera photo, or a
 * link. Only a reference is kept; the file is not uploaded or copied.
 */
@Component({
  selector: 'nx-source-picker',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="opts">
      @if (native) {
        <button type="button" class="opt" (click)="pick('files')" [disabled]="busy()"><ion-icon name="folder-open-outline"></ion-icon><span><b>Phone files</b><small>Files, Downloads, Drive, OneDrive…</small></span></button>
        <button type="button" class="opt" (click)="pick('gallery')" [disabled]="busy()"><ion-icon name="images-outline"></ion-icon><span><b>Gallery</b><small>A photo or scan</small></span></button>
        <button type="button" class="opt" (click)="camera()" [disabled]="busy()"><ion-icon name="camera-outline"></ion-icon><span><b>Camera</b><small>Saved to your Pictures/Nexora</small></span></button>
      }
      <button type="button" class="opt" [class.on]="linking()" (click)="linking.set(!linking())" [disabled]="busy()"><ion-icon name="link-outline"></ion-icon><span><b>Link</b><small>Google Drive, OneDrive, Dropbox or web</small></span></button>
    </div>
    @if (linking()) {
      <div class="link">
        <input type="url" inputmode="url" placeholder="https://drive.google.com/file/d/…" [value]="url()" (input)="url.set($any($event.target).value)" aria-label="Document link" />
        <input type="text" placeholder="Label (optional), e.g. Front side" maxlength="60" [value]="label()" (input)="label.set($any($event.target).value)" aria-label="Link label" />
        <button class="nx-btn sm" type="button" (click)="addLink()">{{ relink() ? 'Use this link' : 'Add link' }}</button>
        <small class="nx-muted">The link opens the file with the provider; only people the provider allows can see it.</small>
      </div>
    }
    @if (!native) {
      <p class="nx-muted note"><ion-icon name="phone-portrait-outline"></ion-icon> Files on your phone can be linked from the Nexora Android app. Here you can add links.</p>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 10px; }
    .opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .opt { display: flex; gap: 10px; align-items: center; text-align: left; border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 14px; padding: 10px; cursor: pointer; font: inherit; min-width: 0; }
    .opt.on { border-color: var(--nx-primary); }
    .opt:disabled { opacity: .55; }
    .opt ion-icon { font-size: 22px; color: var(--nx-primary); flex: none; }
    .opt span { display: flex; flex-direction: column; min-width: 0; }
    .opt b { font-size: 13.5px; }
    .opt small { font-size: 11px; color: var(--nx-muted); }
    .link { display: flex; flex-direction: column; gap: 8px; }
    .link input { border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 10px 12px; font: 400 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); }
    .link small { font-size: 11.5px; }
    .note { display: flex; gap: 6px; align-items: center; font-size: 12.5px; margin: 0; }
  `,
})
export class SourcePickerComponent {
  private readonly toast = inject(ToastService);
  /** Relinking: one file only. */
  readonly relink = input(false);
  readonly picked = output<PickedSource>();
  readonly native = docRefAvailable();
  readonly busy = signal(false);
  readonly linking = signal(!docRefAvailable());
  readonly url = signal('');
  readonly label = signal('');

  async pick(source: 'files' | 'gallery'): Promise<void> {
    await this.run(() => DocRef.pick({ source, multiple: !this.relink() }));
  }

  async camera(): Promise<void> {
    await this.run(() => DocRef.capture());
  }

  private async run(fn: () => Promise<{ items: PickedRef[] }>): Promise<void> {
    this.busy.set(true);
    try {
      const { items } = await fn();
      if (!items.length) return;
      const lasting = items.filter((i) => !i.persisted).length;
      if (lasting) await this.toast.show(`${lasting === 1 ? 'That app' : 'Some apps'} won't allow lasting access, so you may need to relink after restarting Nexora.`, 'info');
      this.picked.emit({ kind: 'device', items: this.relink() ? items.slice(0, 1) : items });
    } catch (e) {
      await this.toast.error(e, e instanceof Error ? e.message : undefined);
    } finally {
      this.busy.set(false);
    }
  }

  addLink(): void {
    const link = parseLink(this.url());
    if (!link) {
      void this.toast.show('Enter a valid https:// link.', 'error');
      return;
    }
    this.picked.emit({ kind: 'link', link, label: this.label() });
    this.url.set('');
    this.label.set('');
    this.linking.set(!this.native);
  }
}
