import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { deliverFile, isShareCancel, shareFile } from '../../../core/native/file-export';
import { isNative } from '../../../core/native/platform';
import { ToastService } from '../../../core/ui/toast.service';
import { ALLOWED_TYPES, MAX_FILE_MB } from '../../../shared/domain/warranty';
import { StoredDocument } from '../../../shared/models/domain';
import { DocViewerComponent } from '../../warranty/components/doc-viewer.component';
import { NoteFile, NotesService } from '../notes.service';

/** A note's attachments: add photos or PDFs, preview, download, share, remove. */
@Component({
  selector: 'nx-note-files',
  imports: [IonIcon, DocViewerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <h3><ion-icon name="attach-outline"></ion-icon> Attachments @if (files().length) { <span class="n">{{ files().length }}</span> }</h3>
      @if (!readonly()) {
        <label class="add" [class.busy]="uploading()">
          <ion-icon [name]="uploading() ? 'hourglass-outline' : 'add'"></ion-icon> {{ uploading() ? 'Adding…' : 'Add' }}
          <input type="file" hidden multiple [attr.accept]="accept" (change)="add($event)" [disabled]="uploading()" />
        </label>
      }
    </div>
    @if (!files().length) {
      <p class="none">{{ readonly() ? 'No attachments.' : 'Add photos or PDFs (up to ' + maxMb + ' MB each). They are stored privately.' }}</p>
    }
    <div class="list">
      @for (f of files(); track f.link.id) {
        <div class="file">
          <button class="open" type="button" (click)="preview(f.doc)" [attr.aria-label]="'Open ' + f.doc.file_name">
            <span [class]="'nx-tile ' + (isPdf(f.doc) ? 'red' : 'blue')"><ion-icon [name]="isPdf(f.doc) ? 'document-text-outline' : 'image-outline'"></ion-icon></span>
            <span class="body"><span class="nm">{{ f.doc.file_name }}</span><span class="sz">{{ size(f.doc.size_bytes) }}</span></span>
          </button>
          <button class="ic" type="button" (click)="share(f.doc)" [disabled]="busy()" [attr.aria-label]="'Share ' + f.doc.file_name"><ion-icon name="share-social-outline"></ion-icon></button>
          @if (!readonly()) {
            @if (confirmId() === f.link.id) {
              <span class="confirm" role="alertdialog">Remove?
                <button type="button" class="danger" (click)="remove(f)" [disabled]="busy()">Yes</button>
                <button type="button" (click)="confirmId.set(null)">No</button></span>
            } @else {
              <button class="ic" type="button" (click)="confirmId.set(f.link.id)" [attr.aria-label]="'Remove ' + f.doc.file_name"><ion-icon name="trash-outline"></ion-icon></button>
            }
          }
        </div>
      }
    </div>
    @if (viewing(); as v) {
      <nx-doc-viewer [doc]="v.doc" [url]="v.url" (closed)="viewing.set(null)" (download)="download(v.doc)" />
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 10px; }
    .head { display: flex; align-items: center; justify-content: space-between; }
    h3 { display: inline-flex; align-items: center; gap: 6px; margin: 0; font: 600 14px var(--nx-font-body); }
    .n { font-size: 11.5px; padding: 1px 7px; border-radius: 999px; background: var(--nx-surface-2); color: var(--nx-muted); }
    .add { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--nx-primary); color: var(--nx-primary); border-radius: 999px; padding: 6px 12px; font: 600 12.5px var(--nx-font-body); cursor: pointer; }
    .add.busy { opacity: .6; pointer-events: none; }
    .none { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    .list { display: flex; flex-direction: column; gap: 6px; }
    .file { display: flex; align-items: center; gap: 4px; }
    .open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; border: 0; background: none; padding: 4px 0; text-align: left; color: inherit; cursor: pointer; font: inherit; }
    .body { min-width: 0; display: flex; flex-direction: column; }
    .nm { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sz { font-size: 11.5px; color: var(--nx-muted); }
    .ic { width: 34px; height: 34px; border: 0; border-radius: 50%; background: none; color: var(--nx-muted); display: grid; place-items: center; font-size: 17px; cursor: pointer; }
    .confirm { display: inline-flex; gap: 4px; align-items: center; font-size: 12.5px; }
    .confirm button { border: 1px solid var(--nx-line); background: var(--nx-surface); border-radius: 999px; padding: 4px 10px; font: 500 12px var(--nx-font-body); color: var(--nx-ink); cursor: pointer; }
    .confirm .danger { color: var(--nx-danger); border-color: var(--nx-danger); }
  `,
})
export class NoteFilesComponent {
  private readonly svc = inject(NotesService);
  private readonly toast = inject(ToastService);

  readonly noteId = input<string | null>(null);
  /** Creates the note when it is still new, so files can be attached to it. */
  readonly ensureNote = input<(() => Promise<string>) | null>(null);
  readonly readonly = input(false);

  readonly accept = ALLOWED_TYPES.join(',');
  readonly maxMb = MAX_FILE_MB;
  readonly files = computed<NoteFile[]>(() => (this.noteId() ? this.svc.filesOf(this.noteId()!) : []));
  readonly uploading = signal(false);
  readonly busy = signal(false);
  readonly confirmId = signal<string | null>(null);
  readonly viewing = signal<{ doc: StoredDocument; url: string } | null>(null);

  isPdf(d: StoredDocument): boolean {
    return d.mime_type === 'application/pdf';
  }

  size(bytes: number): string {
    return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  async add(ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    const files = Array.from(el.files ?? []);
    el.value = '';
    if (!files.length) return;
    this.uploading.set(true);
    try {
      const id = this.noteId() ?? (await this.ensureNote()?.());
      if (!id) throw new Error('Save the note first.');
      const added = await this.svc.attach(id, files);
      const skipped = files.length - added;
      if (added) await this.toast.show(`${added} ${added === 1 ? 'file' : 'files'} attached${skipped ? ` · ${skipped} already attached` : ''}`, 'success');
      else await this.toast.show('Those files are already attached.', 'info');
    } catch (e) {
      await this.toast.error(e, 'Could not attach the file. Check your connection and try again.');
    } finally {
      this.uploading.set(false);
    }
  }

  /** Images and (in a browser) PDFs open in the preview; on the phone a PDF opens in its PDF app. */
  async preview(d: StoredDocument): Promise<void> {
    try {
      const url = await this.svc.fileUrl(d);
      if (this.isPdf(d) && isNative()) window.open(url, '_blank', 'noopener');
      else this.viewing.set({ doc: d, url });
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async download(d: StoredDocument): Promise<void> {
    this.busy.set(true);
    try {
      const res = await fetch(await this.svc.fileUrl(d, true));
      if (!res.ok) throw new Error('Could not download the file.');
      await deliverFile(await res.blob(), d.file_name, d.mime_type);
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async share(d: StoredDocument): Promise<void> {
    this.busy.set(true);
    try {
      const res = await fetch(await this.svc.fileUrl(d, true));
      if (!res.ok) throw new Error('Could not get the file.');
      await shareFile(await res.blob(), d.file_name.replace(/[\\/:*?"<>|]/g, '_'), d.mime_type);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not share this file. Check your connection and try again.');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(f: NoteFile): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.removeFile(f);
      await this.toast.show('Attachment removed', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
      this.confirmId.set(null);
    }
  }
}
