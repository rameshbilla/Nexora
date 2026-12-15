import { computed, inject, Injectable } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { DataError, DataGateway } from '../../../core/data/data-gateway';
import { DataStore } from '../../../core/state/data-store';
import { FinanceAttachment, FinanceEntity, StoredDocument } from '../../../shared/models/domain';
import { sha256Hex } from '../../policies/policies.service';
import { firstImage, ThumbSource } from '../../../shared/ui/thumb.component';

/** Receipts reuse the existing private bucket for bills and receipts. */
const BUCKET = 'bills-and-receipts' as const;
export const RECEIPT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
export const RECEIPT_MAX_MB = 10;

export interface FinanceFile {
  link: FinanceAttachment;
  doc: StoredDocument;
}

export function receiptError(file: File): string | null {
  if (!RECEIPT_TYPES.includes(file.type)) return `${file.name}: only PDF, JPG or PNG files can be attached.`;
  if (file.size <= 0) return `${file.name} is empty.`;
  if (file.size > RECEIPT_MAX_MB * 1024 * 1024) return `${file.name} is larger than ${RECEIPT_MAX_MB} MB.`;
  return null;
}

/**
 * Receipts and documents attached to finance records (transactions, chit months, lending
 * payments, interest entries). Files are private documents in the user's own folder; the same
 * file attached twice is stored once.
 */
@Injectable({ providedIn: 'root' })
export class FinanceFilesService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly auth = inject(AuthService);

  private readonly links = computed(() => this.store.financeAttachments.items().filter((l) => !l.deleted_at));
  private readonly docsById = computed(() => new Map(this.store.documents.items().map((d) => [d.id, d])));

  load(): Promise<unknown> {
    return Promise.all([this.store.financeAttachments.load(), this.store.documents.load()]);
  }

  filesOf(type: FinanceEntity, id: string): FinanceFile[] {
    const docs = this.docsById();
    return this.links()
      .filter((l) => l.entity_type === type && l.entity_id === id)
      .map((link) => ({ link, doc: docs.get(link.document_id)! }))
      .filter((f) => !!f.doc);
  }

  /** The first image attached to a record (earliest attached), for list thumbnails. */
  firstImage(type: FinanceEntity, id: string | null | undefined): StoredDocument | null {
    if (!id) return null;
    this.ensureLoaded();
    return firstImage(this.filesOf(type, id).map((f) => ({ doc: f.doc, at: f.link.created_at })));
  }

  /** Thumbnail source for `<nx-thumb>`: the record's first image, or null. */
  photoOf(type: FinanceEntity, id: string | null | undefined): ThumbSource | null {
    const doc = this.firstImage(type, id);
    return doc ? { doc } : null;
  }

  private loadStarted = false;
  /** Lists anywhere in the app can ask for photos without loading attachments themselves first. */
  private ensureLoaded(): void {
    if (this.loadStarted) return;
    this.loadStarted = true;
    queueMicrotask(() => void this.load().catch(() => (this.loadStarted = false)));
  }

  countOf(type: FinanceEntity, id: string): number {
    return this.links().filter((l) => l.entity_type === type && l.entity_id === id).length;
  }

  async attach(type: FinanceEntity, id: string, files: readonly File[]): Promise<number> {
    let added = 0;
    for (const file of files) {
      const doc = await this.storeFile(file);
      if (this.links().some((l) => l.entity_type === type && l.entity_id === id && l.document_id === doc.id)) continue;
      await this.store.financeAttachments.add({ entity_type: type, entity_id: id, document_id: doc.id });
      added++;
    }
    return added;
  }

  async remove(f: FinanceFile): Promise<void> {
    await this.gateway.deleteRow('finance_attachments', f.link.id);
    this.store.financeAttachments.drop([f.link.id]);
    await this.removeStored(f.doc);
  }

  /** Forgets the links of a deleted record and removes files nothing else uses. */
  async removeAllOf(type: FinanceEntity, ids: readonly string[]): Promise<void> {
    const gone = this.links().filter((l) => l.entity_type === type && ids.includes(l.entity_id));
    if (!gone.length) return;
    for (const l of gone) await this.gateway.deleteRow('finance_attachments', l.id).catch(() => undefined);
    this.store.financeAttachments.drop(gone.map((l) => l.id));
    const docs = this.docsById();
    for (const l of gone) {
      const d = docs.get(l.document_id);
      if (d) await this.removeStored(d).catch(() => undefined);
    }
  }

  url(doc: StoredDocument, download = false): Promise<string> {
    return this.gateway.signedUrl(doc.bucket, doc.storage_path, download ? doc.file_name : undefined);
  }

  private async storeFile(file: File): Promise<StoredDocument> {
    const err = receiptError(file);
    if (err) throw new DataError(err, 'validation');
    const uid = this.auth.userId();
    if (!uid) throw new DataError('Please sign in again.', 'unauthorized');
    await this.store.documents.load();
    const sha = await sha256Hex(file);
    const existing = this.store.documents.items().find((d) => d.sha256 === sha && !d.deleted_at);
    if (existing) return existing;
    const ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : 'jpg';
    const path = `${uid}/${crypto.randomUUID()}.${ext}`;
    await this.gateway.upload(BUCKET, path, file, file.type);
    try {
      return await this.store.documents.add({ bucket: BUCKET, storage_path: path, file_name: file.name.slice(0, 120), mime_type: file.type, size_bytes: file.size, sha256: sha, doc_type: 'receipt', extraction_status: 'none' });
    } catch (e) {
      await this.gateway.removeFile(BUCKET, path).catch(() => undefined);
      if (e instanceof DataError && e.code === 'conflict') throw new DataError(`${file.name} was uploaded and deleted before. Rename or re-save the file and try again.`, 'conflict', e);
      throw e;
    }
  }

  /** Deletes the stored file unless another record (or another part of the app) still uses it. */
  private async removeStored(doc: StoredDocument): Promise<void> {
    if (doc.bucket !== BUCKET || doc.doc_type !== 'receipt') return;
    if (this.links().some((l) => l.document_id === doc.id)) return;
    await this.gateway.removeFile(BUCKET, doc.storage_path).catch(() => undefined);
    await this.gateway.deleteRow('documents', doc.id);
    this.store.documents.drop([doc.id]);
  }
}
