import { computed, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { csvBlob, deliverFile } from '../../core/native/file-export';
import { photoToJpeg } from '../../core/native/text-scan';
import { DataStore } from '../../core/state/data-store';
import { todayIso } from '../../shared/domain/day-math';
import { MedicineAnswer, medicineAnswer } from '../../shared/domain/medicine-assistant';
import { buildMedicineIndex } from '../../shared/domain/medicine-search';
import { expiryReminderDates, factsChanged, filterStock, isAgeRestricted, isOtc, latestCheck, MEDICINE_CATEGORIES, rxState, stockStatus, stockViews, verificationOf } from '../../shared/domain/medicines';
import { IsoDate, Medicine, MedicineSource, MedicineStock, NewRow, StoredDocument, TileColor } from '../../shared/models/domain';
import { ThumbSource } from '../../shared/ui/thumb.component';
import { CalendarService } from '../calendar/calendar.service';
import { sha256Hex } from '../policies/policies.service';

const BUCKET = 'personal-documents' as const;
const PHOTO = 'medicine_photo';
const MAX_PHOTO_MB = 15;

export type MedicineInput = Omit<NewRow<'medicine_master'>, 'verification_status' | 'last_verified_at' | 'source_reference' | 'archived_at' | 'image_document_id'>;
export type StockInput = NewRow<'user_medicine_inventory'>;
export type SourceInput = NewRow<'medicine_sources'>;

export interface CategoryView {
  id: string;
  name: string;
  icon: string;
  color: TileColor;
  custom: boolean;
  description: string;
}

/**
 * Medicine Manager: saved medicines, the cabinet, sources and expiry reminders. Lists come from the
 * shared DataStore (owner-only on the server, encrypted copy on the phone), so search works offline.
 */
@Injectable({ providedIn: 'root' })
export class MedicineService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly auth = inject(AuthService);
  private readonly calendar = inject(CalendarService);

  /** Moves on when the app is opened on another day. */
  readonly today = signal<IsoDate>(todayIso());
  readonly loading = computed(() => this.store.medicines.loading());
  readonly error = computed(() => this.store.medicines.error());

  private readonly every = computed(() => this.store.medicines.items().filter((m) => !m.deleted_at));
  readonly medicines = computed(() => this.every().filter((m) => !m.archived_at));
  readonly archived = computed(() => this.every().filter((m) => m.archived_at));
  readonly persons = computed(() => this.store.vaultPersons.items().filter((p) => !p.deleted_at));
  readonly sources = computed(() => this.store.medicineSources.items().filter((s) => !s.deleted_at));
  readonly stock = computed(() => stockViews(this.store.medicineStock.items(), this.medicines(), this.persons(), this.today()));
  private readonly reminders = computed(() => this.store.medicineReminders.items().filter((r) => !r.deleted_at));

  readonly categories = computed<CategoryView[]>(() => [
    ...MEDICINE_CATEGORIES.map((c) => ({ ...c, custom: false, description: '' })),
    ...this.store.medicineCategories
      .items()
      .filter((c) => c.user_id !== null && !c.deleted_at && !MEDICINE_CATEGORIES.some((b) => b.id === c.id))
      .map((c) => ({ id: c.id, name: c.category_name, icon: 'folder-outline', color: 'teal' as TileColor, custom: true, description: c.description })),
  ]);
  private readonly categoryMap = computed(() => new Map(this.categories().map((c) => [c.id, c])));
  readonly categoryCounts = computed(() => {
    const m = new Map<string, number>();
    for (const x of this.medicines()) if (x.category_id) m.set(x.category_id, (m.get(x.category_id) ?? 0) + 1);
    return m;
  });

  readonly index = computed(() => buildMedicineIndex(this.every(), (id) => this.categoryName(id)));
  readonly expired = computed(() => filterStock(this.stock(), 'expired'));
  readonly expiring = computed(() => filterStock(this.stock(), 'expiring'));
  readonly counts = computed(() => {
    const m = this.medicines();
    return {
      total: m.length,
      otc: m.filter(isOtc).length,
      rx: m.filter((x) => rxState(x) === 'required').length,
      age: m.filter(isAgeRestricted).length,
      expired: this.expired().length,
      expiring: this.expiring().length,
      family: new Set(this.stock().map((s) => s.person?.id).filter(Boolean)).size,
      unverified: m.filter((x) => verificationOf(x, this.sources(), this.today()).state !== 'verified').length,
    };
  });
  readonly recent = computed(() => [...this.medicines()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5));

  async load(force = false): Promise<void> {
    this.today.set(todayIso());
    const s = this.store;
    await Promise.all([s.medicineCategories, s.medicines, s.medicineSources, s.medicineStock, s.medicineReminders, s.vaultPersons, s.documents].map((c) => c.load(force)));
  }

  medicine(id: string): Medicine | undefined {
    return this.every().find((m) => m.id === id);
  }
  category(id: string | null): CategoryView | undefined {
    return id ? this.categoryMap().get(id) : undefined;
  }
  categoryName(id: string | null): string {
    return this.category(id)?.name ?? '';
  }
  stockOf(medicineId: string) {
    return this.stock().filter((s) => s.medicine.id === medicineId);
  }
  sourcesOf(medicineId: string): MedicineSource[] {
    return this.sources().filter((s) => s.medicine_id === medicineId).sort((a, b) => (b.verified_date ?? b.created_at).localeCompare(a.verified_date ?? a.created_at));
  }
  verification(m: Medicine) {
    return verificationOf(m, this.sources(), this.today());
  }
  photoDoc(m: Medicine): StoredDocument | null {
    return m.image_document_id ? (this.store.documents.items().find((d) => d.id === m.image_document_id && !d.deleted_at) ?? null) : null;
  }
  photo(m: Medicine): ThumbSource | null {
    const doc = this.photoDoc(m);
    return doc ? { doc } : null;
  }
  photoUrl(doc: StoredDocument): Promise<string> {
    return this.gateway.signedUrl(doc.bucket, doc.storage_path);
  }

  /** The assistant's answer from saved records; null when the question is not about medicines. */
  answer(question: string, force: boolean): MedicineAnswer | null {
    return medicineAnswer(question, { medicines: this.medicines(), sources: this.sources(), stock: this.store.medicineStock.items(), persons: this.persons(), categoryName: (id) => this.categoryName(id) }, todayIso(), force);
  }

  // ---------------------------------------------------------------- medicines

  async save(id: string | null, row: MedicineInput): Promise<Medicine> {
    // A scheduled medicine always needs a prescription (the database refuses anything else).
    const scheduled = ['H', 'H1', 'X'].includes(row.drug_schedule);
    const facts: MedicineInput = scheduled ? { ...row, prescription_required: 'yes', otc_status: 'not_otc' } : row;
    if (!id) {
      return this.store.medicines.add({ ...facts, verification_status: 'unverified', last_verified_at: null, source_reference: '', archived_at: null, image_document_id: null });
    }
    const before = this.medicine(id);
    const recheck = before?.verification_status === 'verified' && factsChanged(before, facts);
    const saved = await this.store.medicines.patch(id, { ...facts, ...(recheck ? { verification_status: 'needs_recheck' as const } : {}) });
    await this.reschedule();
    return saved;
  }

  async setArchived(id: string, on: boolean): Promise<void> {
    await this.store.medicines.patch(id, { archived_at: on ? new Date().toISOString() : null });
    await this.reschedule();
  }

  /** Deletes the medicine for good, with its photo, cabinet packs, sources and reminders. */
  async delete(id: string): Promise<void> {
    this.needOnline();
    const m = this.medicine(id);
    const doc = m ? this.photoDoc(m) : null;
    await this.gateway.deleteRow('medicine_master', id);
    const packs = this.store.medicineStock.items().filter((s) => s.medicine_id === id).map((s) => s.id);
    this.store.medicines.drop([id]);
    this.store.medicineStock.drop(packs);
    this.store.medicineSources.drop(this.store.medicineSources.items().filter((s) => s.medicine_id === id).map((s) => s.id));
    this.store.medicineReminders.drop(this.store.medicineReminders.items().filter((r) => packs.includes(r.inventory_id)).map((r) => r.id));
    if (doc) await this.dropPhoto(doc).catch(() => undefined);
    await this.reschedule();
  }

  // ---------------------------------------------------------------- photo

  async setPhoto(id: string, file: File | null): Promise<void> {
    this.needOnline();
    const m = this.medicine(id);
    if (!m) return;
    const old = this.photoDoc(m);
    const next = file ? await this.storePhoto(file) : null;
    if (next?.id === old?.id) return;
    await this.store.medicines.patch(id, { image_document_id: next?.id ?? null });
    if (old) await this.dropPhoto(old).catch(() => undefined);
  }

  /** Private file in the user's own folder; the same photo is stored once. */
  private async storePhoto(file: File): Promise<StoredDocument> {
    const uid = this.auth.userId();
    if (!uid) throw new DataError('Please sign in again.', 'unauthorized');
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) throw new DataError(`Photos must be ${MAX_PHOTO_MB} MB or smaller.`, 'validation');
    const jpeg = await photoToJpeg(file).catch(() => {
      throw new DataError('This photo could not be read. Use a JPG or PNG.', 'validation');
    });
    const sha = await sha256Hex(jpeg);
    const same = this.store.documents.items().find((d) => d.sha256 === sha && !d.deleted_at);
    if (same) return same;
    const path = `${uid}/${crypto.randomUUID()}.jpg`;
    await this.gateway.upload(BUCKET, path, jpeg, 'image/jpeg');
    try {
      return await this.store.documents.add({ bucket: BUCKET, storage_path: path, file_name: 'medicine.jpg', mime_type: 'image/jpeg', size_bytes: jpeg.size, sha256: sha, doc_type: PHOTO, extraction_status: 'none' });
    } catch (e) {
      await this.gateway.removeFile(BUCKET, path).catch(() => undefined);
      throw e;
    }
  }

  /** Deletes a medicine photo nothing uses any more (files added elsewhere in the app are left alone). */
  private async dropPhoto(doc: StoredDocument): Promise<void> {
    if (doc.doc_type !== PHOTO || this.every().some((m) => m.image_document_id === doc.id)) return;
    await this.gateway.removeFile(doc.bucket, doc.storage_path);
    await this.gateway.deleteRow('documents', doc.id);
    this.store.documents.drop([doc.id]);
  }

  // ---------------------------------------------------------------- cabinet and reminders

  /** Saves a pack. `remindersOk` is false when the pack was saved but its reminders were not. */
  async saveStock(id: string | null, row: StockInput, refill?: IsoDate | null): Promise<{ stock: MedicineStock; remindersOk: boolean }> {
    const stock = id ? await this.store.medicineStock.patch(id, row) : await this.store.medicineStock.add(row);
    const remindersOk = await this.syncReminders(stock, refill).then(() => true, () => false);
    await this.reschedule();
    return { stock, remindersOk };
  }

  refillDate(stockId: string): IsoDate | null {
    return this.reminders().find((r) => r.inventory_id === stockId && r.reminder_type === 'refill' && r.notification_status === 'scheduled' && r.reminder_date >= this.today())?.reminder_date ?? null;
  }

  async setQuantity(s: MedicineStock, quantity: number): Promise<void> {
    await this.store.medicineStock.patch(s.id, { quantity: Math.max(0, quantity) });
    await this.reschedule();
  }

  async deleteStock(id: string): Promise<void> {
    this.needOnline();
    await this.gateway.deleteRow('user_medicine_inventory', id);
    this.store.medicineStock.drop([id]);
    this.store.medicineReminders.drop(this.store.medicineReminders.items().filter((r) => r.inventory_id === id).map((r) => r.id));
    await this.reschedule();
  }

  /** Makes the pack's reminder rows match its expiry date and chosen days. */
  private async syncReminders(s: MedicineStock, refill?: IsoDate | null): Promise<void> {
    await this.store.medicineReminders.load();
    const today = todayIso();
    const sync = async (type: 'expiry' | 'refill', wanted: IsoDate[]) => {
      const have = this.reminders().filter((r) => r.inventory_id === s.id && r.reminder_type === type);
      for (const r of have.filter((x) => x.reminder_date >= today && !wanted.includes(x.reminder_date))) await this.store.medicineReminders.remove(r.id);
      for (const d of wanted.filter((x) => !have.some((r) => r.reminder_date === x))) await this.store.medicineReminders.add({ inventory_id: s.id, reminder_type: type, reminder_date: d, notification_status: 'scheduled' });
    };
    await sync('expiry', expiryReminderDates(s.expiry_date, s.reminder_days, s.reminders_on, today));
    if (refill !== undefined) await sync('refill', refill && refill >= today ? [refill] : []);
  }

  /** Coming expiry reminders of a pack, soonest first. */
  upcomingReminders(stockId: string): IsoDate[] {
    return this.reminders().filter((r) => r.inventory_id === stockId && r.reminder_type === 'expiry' && r.notification_status === 'scheduled' && r.reminder_date >= this.today()).map((r) => r.reminder_date).sort();
  }

  /** "Stop reminding me" for one pack; the expiry date itself still shows as an alert. */
  async dismiss(stockId: string): Promise<void> {
    for (const r of this.reminders().filter((x) => x.inventory_id === stockId && x.reminder_type === 'expiry' && x.notification_status === 'scheduled')) await this.store.medicineReminders.patch(r.id, { notification_status: 'dismissed' });
    await this.reschedule();
  }

  private async reschedule(): Promise<void> {
    await this.calendar.scheduleNotifications().catch(() => 0);
  }

  // ---------------------------------------------------------------- sources

  /** Adds a source; a checked one of a trusted type marks the record "checked against source". */
  async addSource(row: SourceInput): Promise<void> {
    const s = await this.store.medicineSources.add(row);
    if (s.verification_status === 'verified' && s.verified_date) {
      await this.store.medicines.patch(s.medicine_id, { verification_status: 'verified', last_verified_at: new Date(`${s.verified_date}T12:00:00`).toISOString(), source_reference: s.source_name });
    }
  }

  async deleteSource(s: MedicineSource): Promise<void> {
    this.needOnline();
    await this.gateway.deleteRow('medicine_sources', s.id);
    this.store.medicineSources.drop([s.id]);
    const left = latestCheck(this.sources(), s.medicine_id);
    const m = this.medicine(s.medicine_id);
    if (m && m.verification_status !== 'unverified' && !left) await this.store.medicines.patch(m.id, { verification_status: 'unverified', source_reference: '' });
    else if (m && left && m.source_reference !== left.source_name) await this.store.medicines.patch(m.id, { source_reference: left.source_name });
  }

  // ---------------------------------------------------------------- categories

  async saveCategory(id: string | null, name: string, description = ''): Promise<string> {
    const n = name.trim().slice(0, 40);
    if (!n) throw new DataError('Enter a category name.', 'validation');
    if (this.categories().some((c) => c.id !== id && c.name.toLowerCase() === n.toLowerCase())) throw new DataError('This category already exists.', 'conflict');
    const row = { category_name: n, description: description.trim().slice(0, 300) };
    return (id ? await this.store.medicineCategories.patch(id, row) : await this.store.medicineCategories.add(row)).id;
  }

  /** Medicines in the category stay; they just lose it. */
  async deleteCategory(id: string): Promise<void> {
    this.needOnline();
    await this.gateway.deleteRow('medicine_categories', id);
    this.store.medicineCategories.drop([id]);
    await this.store.medicines.load(true);
  }

  // ---------------------------------------------------------------- export and deletion

  async export(kind: 'csv' | 'json'): Promise<void> {
    const name = `nexora-medicines-${todayIso()}.${kind}`;
    if (kind === 'json') {
      const data = { exported_at: new Date().toISOString(), medicines: this.every(), cabinet: this.store.medicineStock.items(), sources: this.sources(), reminders: this.reminders(), categories: this.categories().filter((c) => c.custom) };
      return deliverFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name, 'application/json');
    }
    const people = new Map(this.persons().map((p) => [p.id, p.display_name]));
    const head = ['Medicine', 'Generic name', 'Brand', 'Manufacturer', 'Category', 'Active ingredients', 'Strength', 'Form', 'Uses', 'Minimum age', 'Maximum age', 'Age restrictions', 'Prescription required', 'OTC', 'Schedule', 'Side effects', 'Contraindications', 'Allergy warnings', 'Pregnancy warnings', 'Interactions', 'Storage', 'Verification', 'Source', 'Notes', 'Archived', 'Quantity', 'Unit', 'Purchased', 'Expires', 'Batch', 'Location', 'For', 'Pack status'];
    const rows: string[][] = [head];
    for (const m of this.every()) {
      const facts = [m.medicine_name, m.generic_name, m.brand_name, m.manufacturer, this.categoryName(m.category_id), m.active_ingredients, m.strength, m.dosage_form, m.uses, `${m.min_age ?? ''}`, `${m.max_age ?? ''}`, m.age_restrictions, m.prescription_required, m.otc_status, m.drug_schedule, m.side_effects, m.contraindications, m.allergy_warnings, m.pregnancy_warnings, m.drug_interactions, m.storage_instructions, this.verification(m).label, m.source_reference, m.personal_notes, m.archived_at ? 'yes' : ''];
      const packs = this.store.medicineStock.items().filter((s) => s.medicine_id === m.id && !s.deleted_at);
      if (!packs.length) rows.push([...facts, ...Array<string>(8).fill('')]);
      for (const s of packs) rows.push([...facts, `${s.quantity}`, s.unit, s.purchase_date ?? '', s.expiry_date ?? '', s.batch_number, s.storage_location, s.family_member_id ? (people.get(s.family_member_id) ?? '') : '', stockStatus(s, this.today())]);
    }
    return deliverFile(csvBlob(rows), name, 'text/csv');
  }

  /** Deletes every medicine record, pack, source, reminder, photo and custom category of this user. */
  async deleteAll(): Promise<void> {
    this.needOnline();
    await this.load(true);
    for (const m of this.every()) await this.delete(m.id);
    for (const c of this.categories().filter((x) => x.custom)) await this.deleteCategory(c.id);
  }

  private needOnline(): void {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new DataError('You are offline. Connect to the internet to do this.', 'offline');
  }
}
