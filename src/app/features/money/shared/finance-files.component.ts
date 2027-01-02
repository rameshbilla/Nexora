import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { deliverFile, isShareCancel, shareFile } from '../../../core/native/file-export';
import { isNative } from '../../../core/native/platform';
import { ToastService } from '../../../core/ui/toast.service';
import { FinanceEntity, StoredDocument } from '../../../shared/models/domain';
import { DocViewerComponent } from '../../warranty/components/doc-viewer.component';
import { FinanceFile, FinanceFilesService, RECEIPT_MAX_MB, RECEIPT_TYPES } from './finance-files.service';

/** Receipts for one finance record: add photos / PDFs, preview, share, download, remove. */
@Component({
  selector: 'nx-finance-files',
  imports: [IonIcon, DocViewerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <h3><ion-icon name="receipt-outline"></ion-icon> {{ label() }} @if (files().length) { <span class="n">{{ files().length }}</span> }</h3>
      @if (!readonly()) {
        <label class="add" [class.busy]="uploading()">
          <ion-icon [name]="uploading() ? 'hourglass-outline' : 'add'"></ion-icon> {{ uploading() ? 'Adding…' : 'Add' }}
          <input type="file" hidden multiple [attr.accept]="accept" (change)="add($event)" [disabled]="uploading()" />
        </label>
      }
    </div>
    @if (!files().length) {
      <p class="none">{{ readonly() ? 'No receipts.' : hint() + ' (up to ' + maxMb + ' MB). Stored privately.' }}</p>
    }
    @for (f of files(); track f.link.id) {
      <div class="file">
        <button class="open" type="button" (click)="preview(f.doc)" [attr.aria-label]="'Open ' + f.doc.file_name">
          <span [class]="'nx-tile ' + (isPdf(f.doc) ? 'red' : 'blue')"><ion-icon [name]="isPdf(f.doc) ? 'document-text-outline' : 'image-outline'"></ion-icon></span>
          <span class="nm">{{ f.doc.file_name }}</span>
        </button>
        <button class="ic" type="button" (click)="share(f.doc)" [disabled]="busy()" [attr.aria-label]="'Share ' + f.doc.file_name"><ion-icon name="share-social-outline"></ion-icon></button>
        @if (!readonly()) {
          @if (confirmId() === f.link.id) {
            <span class="confirm" role="alertdialog">Remove?
              <button type="button" class="danger" (click)="remove(f)" [disabled]="busy()">Yes</button>
              <button type="button" (click)="confirmId.set(null)">No</button></span>
          } @else {
            @if (replaceable()) {
              <label class="ic" [attr.aria-label]="'Replace ' + f.doc.file_name" title="Replace"><ion-icon name="sync-outline"></ion-icon>
                <input type="file" hidden [attr.accept]="accept" (change)="replace(f, $event)" [disabled]="busy()" /></label>
            }
            <button class="ic" type="button" (click)="confirmId.set(f.link.id)" [attr.aria-label]="'Remove ' + f.doc.file_name"><ion-icon name="trash-outline"></ion-icon></button>
          }
        }
      </div>
    }
    @if (viewing(); as v) {
      <nx-doc-viewer [doc]="v.doc" [url]="v.url" (closed)="viewing.set(null)" (download)="download(v.doc)" />
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 8px; }
    .head { display: flex; align-items: center; justify-content: space-between; }
    h3 { display: inline-flex; align-items: center; gap: 6px; margin: 0; font: 600 14px var(--nx-font-body); }
    .n { font-size: 11.5px; padding: 1px 7px; border-radius: 999px; background: var(--nx-surface-2); color: var(--nx-muted); }
    .add { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--nx-primary); color: var(--nx-primary); border-radius: 999px; padding: 6px 12px; font: 600 12.5px var(--nx-font-body); cursor: pointer; }
    .add.busy { opacity: .6; pointer-events: none; }
    .none { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    .file { display: flex; align-items: center; gap: 4px; }
    .open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; border: 0; background: none; padding: 4px 0; text-align: left; color: inherit; cursor: pointer; font: inherit; }
    .nm { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ic { width: 34px; height: 34px; border: 0; border-radius: 50%; background: none; color: var(--nx-muted); display: grid; place-items: center; font-size: 17px; cursor: pointer; }
    .confirm { display: inline-flex; gap: 4px; align-items: center; font-size: 12.5px; }
    .confirm button { border: 1px solid var(--nx-line); background: var(--nx-surface); border-radius: 999px; padding: 4px 10px; font: 500 12px var(--nx-font-body); color: var(--nx-ink); cursor: pointer; }
    .confirm .danger { color: var(--nx-danger); border-color: var(--nx-danger); }
  `,
})
export class FinanceFilesComponent implements OnInit {
  private readonly svc = inject(FinanceFilesService);
  private readonly toast = inject(ToastService);

  readonly type = input.required<FinanceEntity>();
  readonly entityId = input<string | null>(null);
  /** Saves the record first when it is still new, returning its id. */
  readonly ensure = input<(() => Promise<string | null>) | null>(null);
  readonly readonly = input(false);
  readonly label = input('Receipts');
  readonly hint = input('Attach a photo or PDF of the receipt');
  /** Offers to swap a file for another one. */
  readonly replaceable = input(false);

  readonly accept = RECEIPT_TYPES.join(',');
  readonly maxMb = RECEIPT_MAX_MB;
  readonly files = computed<FinanceFile[]>(() => (this.entityId() ? this.svc.filesOf(this.type(), this.entityId()!) : []));
  readonly uploading = signal(false);
  readonly busy = signal(false);
  readonly confirmId = signal<string | null>(null);
  readonly viewing = signal<{ doc: StoredDocument; url: string } | null>(null);

  ngOnInit(): void {
    void this.svc.load();
  }

  isPdf(d: StoredDocument): boolean {
    return d.mime_type === 'application/pdf';
  }

  async add(ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    const files = Array.from(el.files ?? []);
    el.value = '';
    if (!files.length) return;
    this.uploading.set(true);
    try {
      const id = this.entityId() ?? (await this.ensure()?.());
      if (!id) throw new Error('Save the entry first, then attach the receipt.');
      const added = await this.svc.attach(this.type(), id, files);
      await this.toast.show(added ? `${added} ${added === 1 ? 'receipt' : 'receipts'} attached` : 'That file is already attached.', added ? 'success' : 'info');
    } catch (e) {
      await this.toast.error(e, e instanceof Error && e.message.startsWith('Save') ? e.message : 'Could not attach the file. Check your connection and try again.');
    } finally {
      this.uploading.set(false);
    }
  }

  /** The new file is saved before the old one goes, so a failed upload loses nothing. */
  async replace(f: FinanceFile, ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    this.busy.set(true);
    try {
      if (await this.svc.attach(this.type(), f.link.entity_id, [file])) {
        await this.svc.remove(f);
        await this.toast.show('File replaced', 'success');
      } else await this.toast.show('That file is already attached.', 'info');
    } catch (e) {
      await this.toast.error(e, 'Could not replace the file. Check your connection and try again.');
    } finally {
      this.busy.set(false);
    }
  }

  async preview(d: StoredDocument): Promise<void> {
    try {
      const url = await this.svc.url(d);
      if (this.isPdf(d) && isNative()) window.open(url, '_blank', 'noopener');
      else this.viewing.set({ doc: d, url });
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async download(d: StoredDocument): Promise<void> {
    this.busy.set(true);
    try {
      const res = await fetch(await this.svc.url(d, true));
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
      const res = await fetch(await this.svc.url(d, true));
      if (!res.ok) throw new Error('Could not get the file.');
      await shareFile(await res.blob(), d.file_name.replace(/[\\/:*?"<>|]/g, '_'), d.mime_type);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not share this file. Check your connection and try again.');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(f: FinanceFile): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.remove(f);
      this.confirmId.set(null);
      await this.toast.show('Receipt removed', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
