import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { deliverFile, isShareCancel, shareFile } from '../../../core/native/file-export';
import { isNative } from '../../../core/native/platform';
import { ToastService } from '../../../core/ui/toast.service';
import { DOC_ROLES, guessRole, uploadError } from '../../../shared/domain/warranty';
import { StoredDocument, WarrantyDocRole } from '../../../shared/models/domain';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { ShortDatePipe } from '../../../shared/ui/pipes';
import { AttachedDoc, WarrantyService } from '../warranty.service';
import { DocViewerComponent } from './doc-viewer.component';
import { FileDropComponent } from './file-drop.component';

/** A product's files: upload several at once, preview, download, replace, change type, delete. */
@Component({
  selector: 'nx-warranty-docs',
  imports: [IonIcon, EmptyStateComponent, ShortDatePipe, FileDropComponent, DocViewerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nx-file-drop [busy]="uploading()" [busyLabel]="progress()" label="Add documents" (files)="upload($event)" />

    @if (docs().length > 3) {
      <div class="filters">
        <input type="search" placeholder="Search files" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search files" />
        <select [value]="role()" (change)="role.set($any($event.target).value)" aria-label="File type">
          <option value="all">All types</option>
          @for (r of roles; track r[0]) { <option [value]="r[0]">{{ r[1] }}</option> }
        </select>
      </div>
    }

    <div class="nx-list">
      @for (a of shown(); track a.link.id) {
        <div class="doc" [class.open]="openId() === a.link.id">
          <div class="line nx-thumb-wrap">
            <button class="nx-row" type="button" (click)="preview(a.doc)" [attr.aria-label]="'Preview ' + a.doc.file_name">
              <span [class]="'nx-tile ' + (isPdf(a.doc) ? 'red' : 'blue')"><ion-icon [name]="isPdf(a.doc) ? 'document-text-outline' : 'image-outline'"></ion-icon></span>
              <span class="body"><span class="title">{{ a.doc.file_name }}</span>
                <span class="sub">{{ roleLabel(a.link.doc_role) }} · {{ size(a.doc.size_bytes) }} · {{ a.link.created_at | shortDate }}</span></span>
            </button>
            <button class="nx-thumb-share" type="button" (click)="share(a.doc)" [disabled]="sharing() === a.doc.id" [attr.aria-label]="'Share ' + a.doc.file_name"><ion-icon [name]="sharing() === a.doc.id ? 'hourglass-outline' : 'share-social'"></ion-icon></button>
            <button class="more" type="button" (click)="toggle(a.link.id)" [attr.aria-expanded]="openId() === a.link.id" [attr.aria-label]="'Actions for ' + a.doc.file_name"><ion-icon name="ellipsis-vertical"></ion-icon></button>
          </div>
          @if (openId() === a.link.id) {
            <div class="acts">
              <button type="button" (click)="preview(a.doc)"><ion-icon name="eye-outline"></ion-icon> Preview</button>
              <button type="button" (click)="download(a.doc)" [disabled]="busy()"><ion-icon name="download-outline"></ion-icon> Download</button>
              <label class="btn" [attr.for]="'rep-' + a.link.id"><ion-icon name="swap-horizontal-outline"></ion-icon> Replace
                <input [id]="'rep-' + a.link.id" type="file" hidden [attr.accept]="accept" (change)="replace(a, $event)" [disabled]="busy()" /></label>
              <select [value]="a.link.doc_role" (change)="setRole(a, $any($event.target).value)" aria-label="Document type">
                @for (r of roles; track r[0]) { <option [value]="r[0]">{{ r[1] }}</option> }
              </select>
              @if (confirmId() === a.link.id) {
                <span class="confirm" role="alertdialog">Delete this file for good?
                  <button type="button" class="danger" (click)="remove(a)" [disabled]="busy()">Delete</button>
                  <button type="button" (click)="confirmId.set(null)">Cancel</button></span>
              } @else {
                <button type="button" class="danger" (click)="confirmId.set(a.link.id)"><ion-icon name="trash-outline"></ion-icon> Delete</button>
              }
            </div>
          }
        </div>
      } @empty {
        @if (docs().length) {
          <nx-empty-state icon="search-outline" title="No matching files" />
        } @else {
          <nx-empty-state icon="folder-open-outline" title="No documents yet" text="Add the invoice, warranty card and service receipts so they're ready when you need to claim." />
        }
      }
    </div>

    @if (viewing(); as v) {
      <nx-doc-viewer [doc]="v.doc" [url]="v.url" (closed)="viewing.set(null)" (download)="download(v.doc)" />
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; }
    .filters { display: grid; grid-template-columns: minmax(0, 1fr) 150px; gap: 8px; }
    .filters input, .filters select { border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 12px; font: 400 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); min-width: 0; }
    .line { position: relative; }
    .line .nx-row { width: 100%; padding-right: 44px; text-align: left; }
    .more { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 32px; height: 32px; border-radius: 50%; border: 0; background: none; color: var(--nx-muted); display: grid; place-items: center; font-size: 18px; cursor: pointer; }
    .doc.open .more { background: var(--nx-surface-2); color: var(--nx-primary); }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 12px 12px 60px; align-items: center; }
    .acts button, .acts .btn, .acts select { display: inline-flex; gap: 5px; align-items: center; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .acts .danger { color: var(--nx-danger); border-color: var(--nx-danger); }
    .acts button:disabled { opacity: .5; }
    .confirm { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12.5px; }
  `,
})
export class WarrantyDocsComponent {
  private readonly svc = inject(WarrantyService);
  private readonly toast = inject(ToastService);
  readonly productId = input.required<string>();
  readonly roles = Object.entries(DOC_ROLES) as Array<[WarrantyDocRole, string]>;
  readonly accept = 'application/pdf,image/jpeg,image/png,image/webp';
  readonly uploading = signal(false);
  readonly progress = signal('Uploading…');
  readonly busy = signal(false);
  readonly sharing = signal<string | null>(null);
  readonly openId = signal<string | null>(null);
  readonly confirmId = signal<string | null>(null);
  readonly query = signal('');
  readonly role = signal<'all' | WarrantyDocRole>('all');
  readonly viewing = signal<{ doc: StoredDocument; url: string } | null>(null);
  readonly docs = computed(() => this.svc.documentsFor(this.productId()));
  readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.docs().filter((a) => (this.role() === 'all' || a.link.doc_role === this.role()) && (!q || `${a.doc.file_name} ${DOC_ROLES[a.link.doc_role]}`.toLowerCase().includes(q)));
  });

  isPdf(d: StoredDocument): boolean {
    return d.mime_type === 'application/pdf';
  }

  roleLabel(r: WarrantyDocRole): string {
    return DOC_ROLES[r] ?? 'Document';
  }

  size(bytes: number): string {
    return bytes > 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
  }

  toggle(id: string): void {
    this.openId.set(this.openId() === id ? null : id);
    this.confirmId.set(null);
  }

  async upload(files: File[]): Promise<void> {
    const ok = files.filter((f) => {
      const e = uploadError(f);
      if (e) void this.toast.show(e, 'error');
      return !e;
    });
    if (!ok.length) return;
    this.uploading.set(true);
    let added = 0;
    let failed = 0;
    try {
      for (const [i, file] of ok.entries()) {
        this.progress.set(ok.length > 1 ? `Uploading ${i + 1} of ${ok.length}…` : 'Uploading…');
        try {
          added += await this.svc.attach(this.productId(), [{ file, role: guessRole(file.name) }]);
        } catch (e) {
          failed++;
          await this.toast.error(e);
        }
      }
      const skipped = ok.length - added - failed;
      if (added) await this.toast.show(`${added} document${added === 1 ? '' : 's'} added${skipped ? ` · ${skipped} already attached` : ''}`, 'success');
      else if (skipped) await this.toast.show('Those files are already attached.', 'info');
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

  /** Fetches the private file through a short-lived link, then opens the share sheet. */
  async share(d: StoredDocument): Promise<void> {
    if (this.sharing()) return;
    this.sharing.set(d.id);
    try {
      const res = await fetch(await this.svc.fileUrl(d, true));
      if (!res.ok) throw new Error('Could not get the file.');
      await shareFile(await res.blob(), d.file_name.replace(/[\\/:*?"<>|]/g, '_'), d.mime_type);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not share this file. Check your connection and try again.');
    } finally {
      this.sharing.set(null);
    }
  }

  async replace(a: AttachedDoc, ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    const e = uploadError(file);
    if (e) return void this.toast.show(e, 'error');
    await this.run(() => this.svc.replace(a, file), 'File replaced');
  }

  setRole(a: AttachedDoc, role: WarrantyDocRole) {
    return this.run(() => this.svc.setRole(a, role), 'Type updated');
  }

  remove(a: AttachedDoc) {
    return this.run(() => this.svc.deleteFile(a), 'File deleted');
  }

  private async run(fn: () => Promise<unknown>, done: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await fn();
      this.openId.set(null);
      this.confirmId.set(null);
      await this.toast.show(done, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
