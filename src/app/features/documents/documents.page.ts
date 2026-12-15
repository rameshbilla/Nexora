import { ThumbComponent } from '../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { isShareCancel, shareFile } from '../../core/native/file-export';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { DocumentBucket, StoredDocument } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { ShortDatePipe } from '../../shared/ui/pipes';
import { sha256Hex } from '../policies/policies.service';

const LIMITS: Record<DocumentBucket, { mb: number; types: string[] }> = {
  'policy-documents': { mb: 15, types: ['application/pdf', 'image/jpeg', 'image/png'] },
  'bills-and-receipts': { mb: 10, types: ['application/pdf', 'image/jpeg', 'image/png'] },
  'bank-statements': { mb: 20, types: ['application/pdf', 'text/csv'] },
  'personal-documents': { mb: 15, types: ['application/pdf', 'image/jpeg', 'image/png'] },
  'warranty-documents': { mb: 15, types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] },
  'note-attachments': { mb: 15, types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] },
};

const LABELS: Record<DocumentBucket, string> = {
  'policy-documents': 'Policies',
  'bills-and-receipts': 'Bills & receipts',
  'bank-statements': 'Bank statements',
  'personal-documents': 'Personal',
  'warranty-documents': 'Warranties',
  'note-attachments': 'Notes',
};

/** Private document vault. Files go to private Supabase Storage buckets; viewing uses 60-second signed links. */
@Component({
  selector: 'nx-documents',
  imports: [ThumbComponent, IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Documents" fallback="/tabs/profile" />
      <main class="nx-page">
        <div class="nx-segment" role="tablist" aria-label="Folders">
          @for (b of buckets; track b) { <button type="button" role="tab" [attr.aria-selected]="bucket() === b" [class.active]="bucket() === b" (click)="bucket.set(b)">{{ labels[b] }}</button> }
        </div>
        <label class="nx-card upload" for="doc-file">
          <ion-icon name="cloud-upload-outline"></ion-icon>
          <span><b>{{ uploading() ? 'Uploading…' : 'Upload to ' + labels[bucket()] }}</b><span class="nx-muted">{{ hint() }}</span></span>
          <input id="doc-file" type="file" hidden [attr.accept]="limits[bucket()].types.join(',')" (change)="upload($event)" [disabled]="uploading()" />
        </label>
        <div class="nx-list">
          @for (d of docsIn(); track d.id) {
            <div class="item">
              <div class="line nx-thumb-wrap">
                <button class="nx-row" type="button" (click)="open(d)" [attr.aria-label]="'Open ' + d.file_name">
                  <nx-thumb [src]="d.mime_type.startsWith('image/') ? { doc: d } : null"><span class="nx-tile" [class]="'nx-tile ' + (d.mime_type === 'application/pdf' ? 'red' : 'blue')"><ion-icon [name]="d.mime_type === 'application/pdf' ? 'document-text-outline' : 'image-outline'"></ion-icon></span></nx-thumb>
                  <span class="body"><span class="title">{{ d.file_name }}</span><span class="sub">{{ size(d.size_bytes) }} · {{ d.created_at | shortDate }}</span></span>
                </button>
                <button class="nx-thumb-share" type="button" (click)="share(d)" [disabled]="sharing() === d.id" [attr.aria-label]="'Share ' + d.file_name"><ion-icon [name]="sharing() === d.id ? 'hourglass-outline' : 'share-social'"></ion-icon></button>
                <button class="del" type="button" (click)="confirmId.set(confirmId() === d.id ? null : d.id)" [attr.aria-expanded]="confirmId() === d.id" [attr.aria-label]="'Delete ' + d.file_name"><ion-icon name="trash-outline"></ion-icon></button>
              </div>
              @if (confirmId() === d.id) {
                <div class="confirm" role="alertdialog" [attr.aria-label]="'Delete ' + d.file_name">
                  <p>Delete <b>{{ d.file_name }}</b> for good?{{ usedBy(d) }}</p>
                  <div class="btns">
                    <button class="nx-btn sm danger" type="button" (click)="remove(d)" [disabled]="deleting()">{{ deleting() ? 'Deleting…' : 'Delete' }}</button>
                    <button class="nx-btn sm outline" type="button" (click)="confirmId.set(null)" [disabled]="deleting()">Cancel</button>
                  </div>
                </div>
              }
            </div>
          } @empty {
            <nx-empty-state icon="folder-open-outline" title="No documents here" text="Keep policy schedules, receipts and statements safe in one private place." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .upload { display: flex; gap: 14px; align-items: center; cursor: pointer; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 45%, transparent); box-shadow: none; }
    .upload ion-icon { font-size: 30px; color: var(--nx-primary); }
    .upload span { display: flex; flex-direction: column; font-size: 14px; }
    .upload .nx-muted { font-size: 12px; }
    .line { position: relative; }
    .line .nx-row { width: 100%; padding-right: 48px; text-align: left; }
    .del { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 36px; height: 36px; border-radius: 50%; border: 0; background: none; color: var(--nx-danger); display: grid; place-items: center; font-size: 19px; cursor: pointer; }
    .del[aria-expanded='true'] { background: var(--nx-danger-soft); }
    .confirm { padding: 4px 12px 12px 60px; }
    .confirm p { margin: 0 0 8px; font-size: 13px; overflow-wrap: anywhere; }
    .confirm .btns { display: flex; gap: 8px; }
  `,
})
export class DocumentsPage implements OnInit {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  readonly buckets = Object.keys(LABELS) as DocumentBucket[];
  readonly labels = LABELS;
  readonly limits = LIMITS;
  readonly bucket = signal<DocumentBucket>('policy-documents');
  readonly uploading = signal(false);
  readonly deleting = signal(false);
  readonly confirmId = signal<string | null>(null);
  readonly sharing = signal<string | null>(null);

  ngOnInit(): void {
    void this.store.documents.load();
    void this.store.warrantyDocuments.load();
  }

  docsIn(): StoredDocument[] {
    return this.store.documents.items().filter((d) => d.bucket === this.bucket());
  }

  hint(): string {
    const l = LIMITS[this.bucket()];
    return `${l.types.map((t) => t.split('/')[1].toUpperCase()).join(', ')} up to ${l.mb} MB`;
  }

  size(bytes: number): string {
    return bytes > 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
  }

  async upload(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const uid = this.auth.userId();
    if (!file || !uid) return;
    const b = this.bucket();
    const l = LIMITS[b];
    if (!l.types.includes(file.type)) return void this.toast.show(`This folder accepts ${this.hint()}.`, 'error');
    if (file.size > l.mb * 1_048_576) return void this.toast.show(`Files must be ${l.mb} MB or smaller.`, 'error');
    this.uploading.set(true);
    try {
      const sha = await sha256Hex(file);
      if (this.store.documents.items().some((d) => d.sha256 === sha)) {
        await this.toast.show('You already uploaded this file.', 'info');
        return;
      }
      const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') : 'bin';
      const path = `${uid}/${crypto.randomUUID()}.${ext}`;
      await this.gateway.upload(b, path, file, file.type);
      await this.store.documents.add({ bucket: b, storage_path: path, file_name: file.name.slice(0, 120), mime_type: file.type, size_bytes: file.size, sha256: sha, doc_type: b, extraction_status: 'none' });
      await this.toast.show('Uploaded', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.uploading.set(false);
    }
  }

  /** Warns when the file is attached to a warranty product (the link goes with it). */
  usedBy(d: StoredDocument): string {
    const n = this.store.warrantyDocuments.items().filter((l) => l.document_id === d.id && !l.deleted_at).length;
    return n ? ` It will also be removed from ${n === 1 ? 'the product' : `${n} products`} it is attached to.` : ' This cannot be undone.';
  }

  /**
   * Deletes the record (links to warranties and policies go with it), then the stored file.
   * A full delete, so the same file can be uploaded again later.
   */
  async remove(d: StoredDocument): Promise<void> {
    if (this.deleting()) return;
    this.deleting.set(true);
    try {
      await this.gateway.deleteRow('documents', d.id);
      this.store.documents.drop([d.id]);
      this.store.warrantyDocuments.drop(this.store.warrantyDocuments.items().filter((l) => l.document_id === d.id).map((l) => l.id));
      this.confirmId.set(null);
      // The record is gone either way; a file left behind is not reachable from the app.
      await this.gateway.removeFile(d.bucket, d.storage_path).catch(() => undefined);
      await this.toast.show('Document deleted', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.deleting.set(false);
    }
  }

  /** Downloads the private file through a short-lived signed link, then opens the share sheet. */
  async share(d: StoredDocument): Promise<void> {
    if (this.sharing()) return;
    this.sharing.set(d.id);
    try {
      const url = await this.gateway.signedUrl(d.bucket, d.storage_path);
      const res = await fetch(url);
      if (!res.ok) throw new DataError('Could not get the file. Check your connection and try again.', 'server');
      await shareFile(await res.blob(), d.file_name.replace(/[\\/:*?"<>|]/g, '_'), d.mime_type);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not share this file. Check your connection and try again.');
    } finally {
      this.sharing.set(null);
    }
  }

  async open(d: StoredDocument): Promise<void> {
    try {
      const url = await this.gateway.signedUrl(d.bucket, d.storage_path);
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
