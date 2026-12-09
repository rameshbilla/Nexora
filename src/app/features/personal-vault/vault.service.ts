import { computed, inject, Injectable } from '@angular/core';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { DocRef, docRefAvailable, PickedRef, RefStatus } from '../../core/native/doc-ref';
import { shareText } from '../../core/native/file-export';
import { DataStore } from '../../core/state/data-store';
import {
  accessOf,
  CATEGORY_KEYS,
  deadlines,
  expiryState,
  filterDocuments,
  needsAttention,
  ParsedLink,
  SourceAccess,
  VaultFilters,
  VaultSearchContext,
} from '../../shared/domain/personal-vault';
import { NewRow, VaultCategoryKey, VaultDocument, VaultEntity, VaultEntityType, VaultPerson, VaultSource, VaultSourceStatus } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';
import { VaultRefsService } from './vault-refs.service';

export type DocInput = NewRow<'vault_documents'>;
export type EntityInput = NewRow<'vault_entities'>;
export type PersonInput = NewRow<'vault_persons'>;

/** Result of tapping a source. */
export type OpenResult = 'opened' | 'permission_required' | 'unavailable' | 'no_viewer' | 'elsewhere' | 'phone_only' | 'lost' | 'invalid';

const STATUS_OF: Record<RefStatus, VaultSourceStatus> = { available: 'available', permission_required: 'permission_required', unavailable: 'unavailable', no_viewer: 'available' };

/**
 * Personal Vault: an index of the user's documents and where each file lives. Files are never
 * uploaded or copied: phone files are opened through Android, cloud files through their links.
 * Deleting anything here never deletes the user's original file.
 */
@Injectable({ providedIn: 'root' })
export class VaultService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly calendar = inject(CalendarService);
  readonly refs = inject(VaultRefsService);
  private verifiedThisSession = false;

  readonly native = docRefAvailable();
  readonly loading = computed(() => this.store.vaultDocuments.loading());
  readonly error = computed(() => this.store.vaultDocuments.error());

  readonly documents = computed(() => this.store.vaultDocuments.items().filter((d) => !d.deleted_at));
  readonly persons = computed(() => this.store.vaultPersons.items().filter((p) => !p.deleted_at).sort((a, b) => (a.relationship === 'self' ? -1 : b.relationship === 'self' ? 1 : a.display_name.localeCompare(b.display_name))));
  readonly entities = computed(() => this.store.vaultEntities.items().filter((e) => !e.deleted_at));
  readonly categories = computed(() => this.store.vaultCategories.items().filter((c) => !c.deleted_at));
  readonly tags = computed(() => this.store.vaultTags.items().filter((t) => !t.deleted_at));
  readonly sources = computed(() => this.store.vaultSources.items().filter((s) => !s.deleted_at));
  private readonly docTags = computed(() => this.store.vaultDocTags.items().filter((t) => !t.deleted_at));
  readonly self = computed(() => this.persons().find((p) => p.relationship === 'self') ?? null);

  readonly personMap = computed(() => new Map(this.persons().map((p) => [p.id, p] as const)));
  readonly entityMap = computed(() => new Map(this.entities().map((e) => [e.id, e] as const)));
  readonly sourcesByDoc = computed(() => {
    const m = new Map<string, VaultSource[]>();
    for (const s of this.sources()) m.set(s.document_id, [...(m.get(s.document_id) ?? []), s]);
    return m;
  });
  readonly tagsByDoc = computed(() => {
    const m = new Map<string, string[]>();
    for (const t of this.docTags()) m.set(t.document_id, [...(m.get(t.document_id) ?? []), t.tag_id]);
    return m;
  });
  private readonly ctx = computed<VaultSearchContext>(() => ({
    persons: this.personMap(),
    entities: this.entityMap(),
    sourcesByDoc: this.sourcesByDoc(),
    tagsByDoc: this.tagsByDoc(),
    tagNames: new Map(this.tags().map((t) => [t.id, t.name] as const)),
    categoryNames: new Map(this.categories().map((c) => [c.id, c.name] as const)),
  }));

  readonly deadlines = computed(() => deadlines(this.documents(), this.entities()));
  readonly counts = computed(() => {
    const c = Object.fromEntries(CATEGORY_KEYS.map((k) => [k, 0])) as Record<VaultCategoryKey, number>;
    for (const d of this.documents()) c[d.category]++;
    return c;
  });
  readonly expiringCount = computed(() => this.documents().filter((d) => expiryState(d.expiry_date) === 'expiring').length);
  readonly expiredCount = computed(() => this.documents().filter((d) => expiryState(d.expiry_date) === 'expired').length);
  readonly important = computed(() => this.documents().filter((d) => d.is_important || d.is_favourite));
  readonly recentlyAdded = computed(() => [...this.documents()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6));
  readonly recentlyAccessed = computed(() => this.documents().filter((d) => d.last_accessed_at).sort((a, b) => b.last_accessed_at!.localeCompare(a.last_accessed_at!)).slice(0, 6));
  /** Documents whose file needs fixing on this phone, or that have no file linked yet. */
  readonly attention = computed(() => {
    const byDoc = this.sourcesByDoc();
    const broken = new Set<string>();
    for (const s of this.sources()) {
      const a = this.access(s);
      if (a === 'lost' || (a !== 'elsewhere' && a !== 'phone_only' && needsAttention(s))) broken.add(s.document_id);
    }
    return {
      broken: this.documents().filter((d) => broken.has(d.id)),
      noFile: this.documents().filter((d) => !(byDoc.get(d.id)?.length)),
    };
  });

  filtered(f: VaultFilters): VaultDocument[] {
    return filterDocuments(this.documents(), f, this.ctx());
  }

  async load(force = false): Promise<void> {
    await Promise.all([
      this.store.vaultPersons.load(force),
      this.store.vaultCategories.load(force),
      this.store.vaultTags.load(force),
      this.store.vaultEntities.load(force),
      this.store.vaultDocuments.load(force),
      this.store.vaultSources.load(force),
      this.store.vaultDocTags.load(force),
      this.refs.load(),
    ]);
  }

  doc(id: string): VaultDocument | undefined {
    return this.documents().find((d) => d.id === id);
  }

  sourcesOf(docId: string): VaultSource[] {
    return this.sourcesByDoc().get(docId) ?? [];
  }

  tagIdsOf(docId: string): string[] {
    return this.tagsByDoc().get(docId) ?? [];
  }

  docsOfEntity(entityId: string): VaultDocument[] {
    return this.documents().filter((d) => d.entity_id === entityId);
  }

  entitiesOf(type: VaultEntityType): VaultEntity[] {
    return this.entities().filter((e) => e.entity_type === type);
  }

  access(s: VaultSource): SourceAccess {
    return accessOf(s, { native: this.native, deviceId: this.refs.deviceIdSync(), hasLocalRef: (id) => this.refs.has(id) });
  }

  private async afterDatesChanged(): Promise<void> {
    await this.calendar.scheduleNotifications().catch(() => 0);
  }

  // ---------------------------------------------------------------- people

  async savePerson(id: string | null, row: PersonInput): Promise<VaultPerson> {
    return id ? this.store.vaultPersons.patch(id, row) : this.store.vaultPersons.add(row);
  }

  /** Documents of a deleted person stay (they just lose the holder). */
  async deletePerson(id: string): Promise<void> {
    await this.gateway.deleteRow('vault_persons', id);
    this.store.vaultPersons.drop([id]);
    await Promise.all([this.store.vaultDocuments.load(true), this.store.vaultEntities.load(true)]);
  }

  // ---------------------------------------------------------------- folders and tags

  addCategory(name: string, icon = 'folder-outline') {
    return this.store.vaultCategories.add({ name: name.trim().slice(0, 40), icon });
  }

  renameCategory(id: string, name: string) {
    return this.store.vaultCategories.patch(id, { name: name.trim().slice(0, 40) });
  }

  async deleteCategory(id: string): Promise<void> {
    await this.gateway.deleteRow('vault_categories', id);
    this.store.vaultCategories.drop([id]);
    await this.store.vaultDocuments.load(true);
  }

  /** Finds a tag by name (any case) or creates it. */
  async tagByName(name: string) {
    const n = name.trim().slice(0, 30);
    if (!n) throw new DataError('Enter a tag name.', 'validation');
    return this.tags().find((t) => t.name.toLowerCase() === n.toLowerCase()) ?? this.store.vaultTags.add({ name: n });
  }

  async deleteTag(id: string): Promise<void> {
    await this.gateway.deleteRow('vault_tags', id);
    this.store.vaultTags.drop([id]);
    await this.store.vaultDocTags.load(true);
  }

  /** Makes the document's tags exactly `tagIds`. */
  async setTags(docId: string, tagIds: readonly string[]): Promise<void> {
    const current = this.docTags().filter((t) => t.document_id === docId);
    for (const t of current.filter((x) => !tagIds.includes(x.tag_id))) {
      await this.gateway.deleteRow('vault_document_tags', t.id);
      this.store.vaultDocTags.drop([t.id]);
    }
    for (const id of tagIds.filter((x) => !current.some((c) => c.tag_id === x))) await this.store.vaultDocTags.add({ document_id: docId, tag_id: id });
  }

  // ---------------------------------------------------------------- groups

  saveEntity(id: string | null, row: EntityInput): Promise<VaultEntity> {
    const p = id ? this.store.vaultEntities.patch(id, row) : this.store.vaultEntities.add(row);
    return p.then(async (e) => (await this.afterDatesChanged(), e));
  }

  /** Removes the group; its documents stay in the vault. */
  async deleteEntity(id: string): Promise<void> {
    await this.gateway.deleteRow('vault_entities', id);
    this.store.vaultEntities.drop([id]);
    await this.store.vaultDocuments.load(true);
    await this.afterDatesChanged();
  }

  // ---------------------------------------------------------------- documents

  async saveDocument(id: string | null, row: DocInput): Promise<VaultDocument> {
    const saved = id ? await this.store.vaultDocuments.patch(id, row) : await this.store.vaultDocuments.add(row);
    await this.afterDatesChanged();
    return saved;
  }

  toggleFavourite(d: VaultDocument) {
    return this.store.vaultDocuments.patch(d.id, { is_favourite: !d.is_favourite });
  }

  /** Deletes the record and its file references. The original files are not touched. */
  async deleteDocument(id: string): Promise<void> {
    for (const s of this.sourcesOf(id)) await this.refs.remove(s.id);
    await this.gateway.deleteRow('vault_documents', id);
    this.store.vaultDocuments.drop([id]);
    this.store.vaultSources.drop(this.store.vaultSources.items().filter((s) => s.document_id === id).map((s) => s.id));
    this.store.vaultDocTags.drop(this.store.vaultDocTags.items().filter((t) => t.document_id === id).map((t) => t.id));
    await this.afterDatesChanged();
  }

  // ---------------------------------------------------------------- sources

  /** References files picked on this phone. The URI stays on the phone; the server gets the name and type. */
  async addDeviceSources(docId: string, picked: readonly PickedRef[]): Promise<number> {
    const dev = await this.refs.deviceInfo();
    let added = 0;
    for (const p of picked) {
      const row = await this.store.vaultSources.add({
        document_id: docId,
        source_type: 'device',
        provider: p.provider,
        label: '',
        device_id: dev.id,
        device_label: dev.label.slice(0, 60),
        web_url: null,
        provider_file_id: null,
        file_name: (p.name ?? 'File').slice(0, 200),
        mime_type: (p.mimeType ?? '').slice(0, 100),
        size_bytes: p.size,
        // Not persisted: works until the app restarts, then asks to relink.
        permission_status: p.persisted ? 'available' : 'not_verified',
        last_verified_at: new Date().toISOString(),
        last_accessed_at: null,
      });
      try {
        await this.refs.set(row.id, p.uri);
      } catch (e) {
        await this.gateway.deleteRow('vault_document_sources', row.id).catch(() => undefined);
        this.store.vaultSources.drop([row.id]);
        throw e;
      }
      added++;
    }
    return added;
  }

  addLinkSource(docId: string, link: ParsedLink, label = '') {
    return this.store.vaultSources.add({
      document_id: docId,
      source_type: link.sourceType,
      provider: link.provider,
      label: label.trim().slice(0, 60),
      device_id: null,
      device_label: '',
      web_url: link.url,
      provider_file_id: link.fileId,
      file_name: '',
      mime_type: '',
      size_bytes: null,
      permission_status: 'not_verified',
      last_verified_at: null,
      last_accessed_at: null,
    });
  }

  /**
   * Opens a source with whatever app handles it: Android viewers for phone files, the browser
   * or the provider's app for links. Records the access; records a changed status.
   */
  async open(s: VaultSource): Promise<OpenResult> {
    const access = this.access(s);
    const now = new Date().toISOString();
    if (access === 'link') {
      if (!s.web_url || !/^https:\/\//.test(s.web_url)) return 'invalid';
      window.open(s.web_url, '_blank', 'noopener,noreferrer');
      await this.touch(s, { last_accessed_at: now });
      return 'opened';
    }
    if (access !== 'here') return access;
    const uri = this.refs.get(s.id)!;
    const { status } = await DocRef.open({ uri, mimeType: s.mime_type || undefined }).catch(() => ({ status: 'unavailable' as RefStatus }));
    await this.touch(s, { permission_status: STATUS_OF[status], last_verified_at: now, ...(status === 'available' ? { last_accessed_at: now } : {}) });
    return status === 'available' ? 'opened' : status;
  }

  /**
   * Shares a document's files: phone files through Android's share sheet (the other app gets
   * read access to the original, nothing is copied) and cloud/web files as their links. Only
   * the title goes with them, never the document number. Files on another phone are skipped.
   */
  async share(doc: VaultDocument, only?: VaultSource): Promise<{ result: 'shared' | 'copied' | 'nothing'; skipped: number }> {
    const list = only ? [only] : this.sourcesOf(doc.id);
    const uris: string[] = [];
    const links: string[] = [];
    let skipped = 0;
    for (const s of list) {
      const a = this.access(s);
      if (a === 'link' && s.web_url && /^https:\/\//.test(s.web_url)) links.push(s.web_url);
      else if (a === 'here' && this.refs.get(s.id)) uris.push(this.refs.get(s.id)!);
      else skipped++;
    }
    const text = links.length ? `${doc.title}\n${links.join('\n')}` : '';
    if (uris.length && this.native) {
      const r = await DocRef.share({ uris, text: text || undefined, title: doc.title });
      return { result: r.shared || text ? 'shared' : 'nothing', skipped: skipped + r.skipped };
    }
    if (!text) return { result: 'nothing', skipped: skipped + uris.length };
    return { result: await shareText(doc.title, text), skipped };
  }

  /** Re-checks a phone file (permission still held, file still there). Never downloads it. */
  async check(s: VaultSource): Promise<VaultSourceStatus> {
    if (this.access(s) !== 'here') return s.permission_status;
    const { status } = await DocRef.check({ uri: this.refs.get(s.id)! }).catch(() => ({ status: 'unavailable' as RefStatus }));
    const next = STATUS_OF[status];
    await this.touch(s, { permission_status: next, last_verified_at: new Date().toISOString() });
    return next;
  }

  /** Checks this phone's files once per app session, when the vault opens. */
  async verifyAll(force = false): Promise<number> {
    if (!this.native || (this.verifiedThisSession && !force)) return 0;
    this.verifiedThisSession = true;
    let bad = 0;
    for (const s of this.sources().filter((x) => this.access(x) === 'here')) if (needsAttention({ ...s, permission_status: await this.check(s) })) bad++;
    return bad;
  }

  /** Points an existing source at a newly picked file (the user's explicit choice). */
  async relink(s: VaultSource, p: PickedRef): Promise<void> {
    const dev = await this.refs.deviceInfo();
    await this.refs.remove(s.id);
    await this.refs.set(s.id, p.uri);
    await this.store.vaultSources.patch(s.id, {
      source_type: 'device',
      provider: p.provider,
      device_id: dev.id,
      device_label: dev.label.slice(0, 60),
      web_url: null,
      provider_file_id: null,
      file_name: (p.name ?? 'File').slice(0, 200),
      mime_type: (p.mimeType ?? '').slice(0, 100),
      size_bytes: p.size,
      permission_status: p.persisted ? 'available' : 'not_verified',
      last_verified_at: new Date().toISOString(),
    });
  }

  /** Changes a link (relinking a cloud / web source). */
  relinkLink(s: VaultSource, link: ParsedLink) {
    return this.store.vaultSources.patch(s.id, { source_type: link.sourceType, provider: link.provider, web_url: link.url, provider_file_id: link.fileId, device_id: null, device_label: '', permission_status: 'not_verified', last_verified_at: null });
  }

  /** Removes the reference only. The file stays where it is. */
  async removeSource(s: VaultSource): Promise<void> {
    await this.refs.remove(s.id);
    await this.gateway.deleteRow('vault_document_sources', s.id);
    this.store.vaultSources.drop([s.id]);
  }

  /** Saves source and document access info only when something changed. */
  private async touch(s: VaultSource, patch: Partial<NewRow<'vault_document_sources'>>): Promise<void> {
    const changed = Object.entries(patch).some(([k, v]) => k !== 'last_verified_at' && (s as unknown as Record<string, unknown>)[k] !== v);
    if (changed) await this.store.vaultSources.patch(s.id, patch).catch(() => undefined);
    if (patch.last_accessed_at) await this.store.vaultDocuments.patch(s.document_id, { last_accessed_at: patch.last_accessed_at }).catch(() => undefined);
  }
}
