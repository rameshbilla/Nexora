import { firstImage, ThumbSource } from '../../shared/ui/thumb.component';
import { computed, inject, Injectable } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { ConsentService } from '../../core/consent/consent.service';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { SettingsService } from '../../core/settings/settings.service';
import { DataStore } from '../../core/state/data-store';
import { IsoDate, NewRow, Paise, StoredDocument, WarrantyCategory, WarrantyDocRole, WarrantyDocument, WarrantyProduct, WarrantyType } from '../../shared/models/domain';
import { extensionFor, filterViews, summarize, upcomingExpiries, uploadError, viewOf, WarrantyFilters, WarrantyView } from '../../shared/domain/warranty';
import { CalendarService } from '../calendar/calendar.service';
import { sha256Hex } from '../policies/policies.service';

const BUCKET = 'warranty-documents' as const;

/** What "Scan invoice" read from a document. Missing values are null: nothing is guessed. */
export interface WarrantyDraft {
  name: string | null;
  brand: string | null;
  model_number: string | null;
  serial_number: string | null;
  category: WarrantyCategory | null;
  purchase_date: IsoDate | null;
  purchase_price: Paise | null;
  seller_name: string | null;
  invoice_number: string | null;
  warranty_provider: string | null;
  warranty_type: WarrantyType | null;
  warranty_start: IsoDate | null;
  warranty_expiry: IsoDate | null;
  warranty_months: number | null;
}

export interface ScanResult {
  status: 'needs_review' | 'failed';
  draft: WarrantyDraft | null;
  confidence: number;
}

/** A product's file: the link row plus the stored file. */
export interface AttachedDoc {
  link: WarrantyDocument;
  doc: StoredDocument;
}

export type ProductInput = NewRow<'warranty_products'>;

@Injectable({ providedIn: 'root' })
export class WarrantyService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly auth = inject(AuthService);
  private readonly consent = inject(ConsentService);
  private readonly settings = inject(SettingsService);
  private readonly calendar = inject(CalendarService);

  readonly loading = computed(() => this.store.warranties.loading());
  readonly error = computed(() => this.store.warranties.error());
  readonly products = computed(() => this.store.warranties.items().filter((p) => !p.deleted_at));
  private readonly links = computed(() => this.store.warrantyDocuments.items().filter((l) => !l.deleted_at));
  private readonly docsById = computed(() => new Map(this.store.documents.items().filter((d) => !d.deleted_at).map((d) => [d.id, d] as const)));

  readonly views = computed<WarrantyView[]>(() => {
    const today = new Date();
    const covers = this.store.warrantyCoverages.items();
    const docs = this.links().filter((l) => this.docsById().has(l.document_id));
    return this.products().map((p) => viewOf(p, covers, docs, today));
  });
  readonly documentCount = computed(() => this.links().filter((l) => this.docsById().has(l.document_id)).length);
  readonly summary = computed(() => summarize(this.views(), this.documentCount()));
  readonly upcoming = computed(() => upcomingExpiries(this.views(), 90));
  readonly recent = computed(() => [...this.views()].sort((a, b) => b.product.created_at.localeCompare(a.product.created_at)).slice(0, 5));

  filtered(f: WarrantyFilters): WarrantyView[] {
    return filterViews(this.views(), f);
  }

  load(force = false): Promise<unknown> {
    return Promise.all([
      this.store.warranties.load(force),
      this.store.warrantyCoverages.load(force),
      this.store.warrantyDocuments.load(force),
      this.store.warrantyServices.load(force),
      this.store.warrantyClaims.load(force),
      this.store.documents.load(force),
    ]);
  }

  view(id: string): WarrantyView | undefined {
    return this.views().find((v) => v.product.id === id);
  }

  documentsFor(productId: string): AttachedDoc[] {
    const byId = this.docsById();
    return this.links()
      .filter((l) => l.product_id === productId)
      .map((link) => ({ link, doc: byId.get(link.document_id)! }))
      .filter((x) => !!x.doc)
      .sort((a, b) => b.link.created_at.localeCompare(a.link.created_at));
  }

  /** The product's first attached image (earliest added), for list thumbnails. */
  photoOf(productId: string): ThumbSource | null {
    const doc = firstImage(this.documentsFor(productId).map((x) => ({ doc: x.doc, at: x.link.created_at })));
    return doc ? { doc } : null;
  }

  coveragesFor(productId: string) {
    return this.store.warrantyCoverages.items().filter((c) => c.product_id === productId && !c.deleted_at);
  }

  servicesFor(productId: string) {
    return this.store.warrantyServices.items().filter((s) => s.product_id === productId && !s.deleted_at);
  }

  claimsFor(productId: string) {
    return this.store.warrantyClaims.items().filter((c) => c.product_id === productId && !c.deleted_at);
  }

  // ---------------------------------------------------------------- products

  async addProduct(row: ProductInput): Promise<WarrantyProduct> {
    const saved = await this.store.warranties.add(row);
    await this.afterChange();
    return saved;
  }

  async updateProduct(id: string, patch: Partial<ProductInput>): Promise<WarrantyProduct> {
    const saved = await this.store.warranties.patch(id, patch);
    await this.afterChange();
    return saved;
  }

  /**
   * Deletes the product for good: its warranty files are removed from storage, then the product
   * row (service history, claims, extra cover and file links go with it).
   */
  async deleteProduct(id: string): Promise<void> {
    for (const a of this.documentsFor(id)) await this.deleteFile(a);
    await this.gateway.deleteRow('warranty_products', id);
    this.store.warranties.drop([id]);
    await Promise.all([this.store.warrantyCoverages.load(true), this.store.warrantyDocuments.load(true), this.store.warrantyServices.load(true), this.store.warrantyClaims.load(true)]);
    await this.afterChange();
  }

  /** Re-schedules phone reminders after anything that changes an end date or reminder days. */
  private async afterChange(): Promise<void> {
    await this.calendar.scheduleNotifications().catch(() => 0);
  }

  // ---------------------------------------------------------------- files

  /**
   * Stores one file in the private warranty bucket and records it in the vault. A file already
   * in the vault (same bytes) is reused instead of stored twice.
   */
  async storeFile(file: File, docType: string): Promise<StoredDocument> {
    const err = uploadError(file);
    if (err) throw new DataError(err, 'validation');
    const uid = this.auth.userId();
    if (!uid) throw new DataError('Please sign in again.', 'unauthorized');
    await this.store.documents.load();
    const sha = await sha256Hex(file);
    const existing = this.store.documents.items().find((d) => d.sha256 === sha && !d.deleted_at);
    if (existing) return existing;
    const path = `${uid}/${crypto.randomUUID()}.${extensionFor(file.type)}`;
    await this.gateway.upload(BUCKET, path, file, file.type);
    try {
      return await this.store.documents.add({ bucket: BUCKET, storage_path: path, file_name: file.name.slice(0, 120), mime_type: file.type, size_bytes: file.size, sha256: sha, doc_type: docType, extraction_status: 'none' });
    } catch (e) {
      // Never leave a stored file without its record.
      await this.gateway.removeFile(BUCKET, path).catch(() => undefined);
      if (e instanceof DataError && e.code === 'conflict') throw new DataError(`${file.name} was uploaded and deleted before. Rename or re-save the file and try again.`, 'conflict', e);
      throw e;
    }
  }

  /** Adds files to a product. Returns how many were added; already-attached files are skipped. */
  async attach(productId: string, files: ReadonlyArray<{ file: File; role: WarrantyDocRole }>): Promise<number> {
    let added = 0;
    for (const { file, role } of files) {
      const doc = await this.storeFile(file, role);
      if (this.links().some((l) => l.product_id === productId && l.document_id === doc.id)) continue;
      await this.store.warrantyDocuments.add({ product_id: productId, document_id: doc.id, doc_role: role });
      added++;
    }
    return added;
  }

  /** Links a document that is already stored (e.g. the scanned invoice) to a product. */
  async link(productId: string, documentId: string, role: WarrantyDocRole): Promise<void> {
    if (this.links().some((l) => l.product_id === productId && l.document_id === documentId)) return;
    await this.store.warrantyDocuments.add({ product_id: productId, document_id: documentId, doc_role: role });
  }

  setRole(a: AttachedDoc, role: WarrantyDocRole) {
    return this.store.warrantyDocuments.patch(a.link.id, { doc_role: role });
  }

  /** Swaps a product's file for a new one; the old file is deleted. */
  async replace(a: AttachedDoc, file: File): Promise<void> {
    const doc = await this.storeFile(file, a.link.doc_role);
    if (doc.id === a.doc.id) return;
    await this.store.warrantyDocuments.patch(a.link.id, { document_id: doc.id });
    await this.removeStored(a.doc, a.link.id);
  }

  /** Removes a file from the product; the file itself is deleted when nothing else uses it. */
  async deleteFile(a: AttachedDoc): Promise<void> {
    await this.gateway.deleteRow('warranty_documents', a.link.id);
    this.store.warrantyDocuments.drop([a.link.id]);
    await this.removeStored(a.doc, null);
  }

  /**
   * Deletes the stored file and its record, unless it lives in another vault folder or is still
   * attached to another product (then only the link was removed).
   */
  private async removeStored(doc: StoredDocument, keepLinkId: string | null): Promise<void> {
    const stillUsed = this.links().some((l) => l.document_id === doc.id && l.id !== keepLinkId);
    if (stillUsed || doc.bucket !== BUCKET) return;
    await this.gateway.removeFile(BUCKET, doc.storage_path);
    await this.gateway.deleteRow('documents', doc.id);
    this.store.documents.drop([doc.id]);
  }

  /** Short-lived private link to view the file (60 s), or to download it when `download` is set. */
  fileUrl(doc: StoredDocument, download = false): Promise<string> {
    return this.gateway.signedUrl(doc.bucket, doc.storage_path, download ? doc.file_name : undefined);
  }

  // ---------------------------------------------------------------- AI scan

  /** True when the user has agreed to AI processing and it is switched on. */
  async aiAllowed(): Promise<boolean> {
    const [, s] = await Promise.all([this.consent.load(), this.settings.load()]);
    return this.consent.isGranted('ai_processing') && !!s.ai_enabled;
  }

  /** Records the user's consent to AI processing and switches it on. */
  async allowAi(): Promise<void> {
    if (!this.consent.isGranted('ai_processing')) await this.consent.grant(['ai_processing']);
    if (!this.settings.settings()?.ai_enabled) await this.settings.update({ ai_enabled: true });
  }

  /** Stores the invoice, then asks the server to read it. The result is a draft for the user to check. */
  async scan(file: File): Promise<{ result: ScanResult; document: StoredDocument }> {
    const document = await this.storeFile(file, 'invoice');
    const result = await this.gateway.invoke<ScanResult>('extract-warranty', { document_id: document.id });
    return { result, document };
  }

  // ---------------------------------------------------------------- extra cover, service, claims

  addCoverage(row: NewRow<'warranty_coverages'>) {
    return this.store.warrantyCoverages.add(row).then(async (r) => (await this.afterChange(), r));
  }

  async deleteCoverage(id: string) {
    await this.store.warrantyCoverages.remove(id);
    await this.afterChange();
  }

  addService(row: NewRow<'warranty_service_history'>) {
    return this.store.warrantyServices.add(row);
  }

  deleteService(id: string) {
    return this.store.warrantyServices.remove(id);
  }

  addClaim(row: NewRow<'warranty_claims'>) {
    return this.store.warrantyClaims.add(row);
  }

  updateClaim(id: string, patch: Partial<NewRow<'warranty_claims'>>) {
    return this.store.warrantyClaims.patch(id, patch);
  }

  deleteClaim(id: string) {
    return this.store.warrantyClaims.remove(id);
  }
}
