import { firstImage, ThumbSource } from '../../shared/ui/thumb.component';
import { computed, inject, Injectable } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import {
  copyTitle,
  countNotes,
  expiredTrash,
  filterNotes,
  folderNameError,
  htmlToText,
  normaliseTags,
  NoteFilters,
  noteError,
  NoteSort,
  noteShareText,
  recentlyViewed,
  reminderError,
  sanitizeNoteHtml,
  sortNotes,
  tagCounts,
  textStats,
  TextStats,
} from '../../shared/domain/notes';
import { extensionFor, uploadError } from '../../shared/domain/warranty';
import { IsoDateTime, NewRow, Note, NoteAttachment, NoteColor, NoteFolder, NoteFolderKind, StoredDocument, TileColor } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';
import { sha256Hex } from '../policies/policies.service';

const BUCKET = 'note-attachments' as const;

/** What a note editor saves. Missing fields keep their stored value (or the default for a new note). */
export interface NoteInput {
  title?: string;
  content?: string;
  folder_id?: string | null;
  category_id?: string | null;
  tags?: string[];
  color?: NoteColor;
}

/** A note's file: the link row plus the stored file. */
export interface NoteFile {
  link: NoteAttachment;
  doc: StoredDocument;
}

interface TextCache {
  title: string;
  content: string;
  text: string;
  stats: TextStats;
}

/**
 * Notes for the signed-in user. Rows are protected by RLS (each user sees only their own notes);
 * the gateway keeps an encrypted copy on the phone and queues edits made offline.
 */
@Injectable({ providedIn: 'root' })
export class NotesService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly auth = inject(AuthService);
  private readonly calendar = inject(CalendarService);

  readonly loading = computed(() => this.store.notes.loading());
  readonly error = computed(() => this.store.notes.error() ?? this.store.noteFolders.error());
  readonly notes = computed(() => this.store.notes.items().filter((n) => !n.deleted_at));
  readonly folders = computed(() => this.store.noteFolders.items().filter((f) => !f.deleted_at && f.kind === 'folder'));
  readonly categories = computed(() => this.store.noteFolders.items().filter((f) => !f.deleted_at && f.kind === 'category'));
  private readonly allFolders = computed(() => this.store.noteFolders.items().filter((f) => !f.deleted_at));
  private readonly links = computed(() => this.store.noteAttachments.items().filter((l) => !l.deleted_at));
  private readonly docsById = computed(() => new Map(this.store.documents.items().filter((d) => !d.deleted_at).map((d) => [d.id, d] as const)));

  readonly counts = computed(() => countNotes(this.notes()));
  readonly recent = computed(() => recentlyViewed(this.notes()));
  readonly tags = computed(() => tagCounts(this.notes()));
  /** Attachment count per note id. */
  readonly fileCounts = computed(() => {
    const docs = this.docsById();
    const m = new Map<string, number>();
    for (const l of this.links()) if (docs.has(l.document_id)) m.set(l.note_id, (m.get(l.note_id) ?? 0) + 1);
    return m;
  });
  /** Notes with a reminder, soonest first. */
  readonly withReminders = computed(() =>
    this.notes()
      .filter((n) => n.reminder_at && !n.trashed_at)
      .sort((a, b) => a.reminder_at!.localeCompare(b.reminder_at!)),
  );

  /** Plain text of each note, parsed once per version of the note (search stays fast while typing). */
  private readonly textCache = new Map<string, TextCache>();

  private loaded = false;

  load(force = false): Promise<unknown> {
    const first = !this.loaded;
    this.loaded = true;
    return Promise.all([
      this.store.notes.load(force),
      this.store.noteFolders.load(force),
      this.store.noteAttachments.load(force),
      this.store.documents.load(force),
    ]).then(() => (first ? this.purgeExpiredTrash().catch(() => 0) : 0));
  }

  byId(id: string): Note | undefined {
    return this.notes().find((n) => n.id === id);
  }

  folder(id: string | null): NoteFolder | undefined {
    return id ? this.allFolders().find((f) => f.id === id) : undefined;
  }

  textOf(n: Note): string {
    return this.cached(n).text;
  }

  statsOf(n: Note): TextStats {
    return this.cached(n).stats;
  }

  private cached(n: Note): TextCache {
    const hit = this.textCache.get(n.id);
    if (hit && hit.content === n.content && hit.title === n.title) return hit;
    const text = htmlToText(n.content);
    const entry = { title: n.title, content: n.content, text, stats: textStats([n.title, text].filter(Boolean).join('\n')) };
    this.textCache.set(n.id, entry);
    return entry;
  }

  list(filters: NoteFilters, sort: NoteSort): Note[] {
    return sortNotes(
      filterNotes(this.notes(), filters, (n) => this.textOf(n)),
      sort,
      filters.view,
    );
  }

  // ---------------------------------------------------------------- create / edit

  private clean(input: NoteInput): Partial<NewRow<'notes'>> {
    const out: Partial<NewRow<'notes'>> = {};
    if (input.title !== undefined) out.title = input.title.replace(/[\r\n]+/g, ' ');
    if (input.content !== undefined) out.content = sanitizeNoteHtml(input.content);
    const err = noteError({ title: out.title ?? '', content: out.content ?? '' });
    if (err) throw new DataError(err, 'validation');
    if (input.tags !== undefined) out.tags = normaliseTags(input.tags);
    if (input.color !== undefined) out.color = input.color;
    if (input.folder_id !== undefined) out.folder_id = this.checkRef(input.folder_id, 'folder');
    if (input.category_id !== undefined) out.category_id = this.checkRef(input.category_id, 'category');
    return out;
  }

  private checkRef(id: string | null, kind: NoteFolderKind): string | null {
    if (!id) return null;
    const f = this.folder(id);
    if (!f || f.kind !== kind) throw new DataError(kind === 'folder' ? 'That folder no longer exists.' : 'That category no longer exists.', 'not_found');
    return id;
  }

  async create(input: NoteInput = {}): Promise<Note> {
    const c = this.clean(input);
    return this.store.notes.add({
      title: c.title ?? '',
      content: c.content ?? '',
      folder_id: c.folder_id ?? null,
      category_id: c.category_id ?? null,
      tags: c.tags ?? [],
      color: c.color ?? 'default',
      is_pinned: false,
      is_favorite: false,
      is_archived: false,
      trashed_at: null,
      reminder_at: null,
      last_viewed_at: new Date().toISOString(),
      edited_at: new Date().toISOString(),
    });
  }

  /** Saves edits. "Last modified" moves only when the title or text actually changed. */
  async update(id: string, input: NoteInput): Promise<Note> {
    const cur = this.byId(id);
    if (!cur) throw new DataError('That note no longer exists.', 'not_found');
    const patch = this.clean(input);
    const textChanged = (patch.title !== undefined && patch.title !== cur.title) || (patch.content !== undefined && patch.content !== cur.content);
    if (textChanged) patch.edited_at = new Date().toISOString();
    return this.patch(id, patch);
  }

  private patch(id: string, patch: Partial<NewRow<'notes'>>): Promise<Note> {
    return this.store.notes.patch(id, patch);
  }

  togglePin(n: Note) {
    return this.patch(n.id, { is_pinned: !n.is_pinned });
  }

  toggleFavorite(n: Note) {
    return this.patch(n.id, { is_favorite: !n.is_favorite });
  }

  setArchived(n: Note, archived: boolean) {
    return this.patch(n.id, { is_archived: archived, is_pinned: archived ? false : n.is_pinned });
  }

  setColor(n: Note, color: NoteColor) {
    return this.patch(n.id, { color });
  }

  /** Remembers when a note was opened (for "Recently viewed"); at most once a minute per note. */
  async markViewed(n: Note): Promise<void> {
    if (n.last_viewed_at && Date.now() - Date.parse(n.last_viewed_at) < 60_000) return;
    await this.patch(n.id, { last_viewed_at: new Date().toISOString() }).catch(() => undefined);
  }

  /** Copies a note (title, text, folder, tags, colour and files); not pinned, no reminder. */
  async duplicate(n: Note): Promise<Note> {
    const copy = await this.store.notes.add({
      title: copyTitle(n.title),
      content: n.content,
      folder_id: n.folder_id,
      category_id: n.category_id,
      tags: [...n.tags],
      color: n.color,
      is_pinned: false,
      is_favorite: false,
      is_archived: false,
      trashed_at: null,
      reminder_at: null,
      last_viewed_at: null,
      edited_at: new Date().toISOString(),
    });
    for (const f of this.filesOf(n.id)) await this.store.noteAttachments.add({ note_id: copy.id, document_id: f.doc.id });
    return copy;
  }

  // ---------------------------------------------------------------- trash

  async trash(n: Note): Promise<void> {
    await this.patch(n.id, { trashed_at: new Date().toISOString(), is_pinned: false });
    if (n.reminder_at) await this.afterReminderChange();
  }

  async restore(n: Note): Promise<void> {
    await this.patch(n.id, { trashed_at: null });
    if (n.reminder_at) await this.afterReminderChange();
  }

  /** Deletes a note for good, with files that no other note uses. */
  async deleteForever(n: Note): Promise<void> {
    const files = this.filesOf(n.id);
    await this.gateway.deleteRow('notes', n.id);
    this.store.notes.drop([n.id]);
    this.store.noteAttachments.drop(files.map((f) => f.link.id));
    this.textCache.delete(n.id);
    for (const f of files) await this.removeStored(f.doc).catch(() => undefined);
    if (n.reminder_at) await this.afterReminderChange();
  }

  /** Empties Trash. Returns how many notes were deleted. */
  async emptyTrash(): Promise<number> {
    const trashed = this.notes().filter((n) => n.trashed_at);
    for (const n of trashed) await this.deleteForever(n);
    return trashed.length;
  }

  /** Deletes notes that have been in Trash longer than the keep period (run once per session). */
  async purgeExpiredTrash(): Promise<number> {
    const ids = new Set(expiredTrash(this.notes()));
    const old = this.notes().filter((n) => ids.has(n.id));
    for (const n of old) await this.deleteForever(n);
    return old.length;
  }

  // ---------------------------------------------------------------- reminders

  async setReminder(n: Note, at: IsoDateTime | null): Promise<Note> {
    if (at) {
      const err = reminderError(at);
      if (err) throw new DataError(err, 'validation');
    }
    const saved = await this.patch(n.id, { reminder_at: at });
    await this.afterReminderChange();
    return saved;
  }

  /** Rebuilds phone notifications (idempotent; reminders are kept by a stable key). */
  private async afterReminderChange(): Promise<void> {
    await this.calendar.scheduleNotifications().catch(() => 0);
  }

  // ---------------------------------------------------------------- share / copy

  shareText(n: Note): string {
    return noteShareText(n.title, this.textOf(n));
  }

  // ---------------------------------------------------------------- folders, categories, tags

  async addFolder(kind: NoteFolderKind, name: string, color: TileColor): Promise<NoteFolder> {
    const err = folderNameError(name, kind, this.allFolders());
    if (err) throw new DataError(err, 'validation');
    return this.store.noteFolders.add({ kind, name: name.trim(), color });
  }

  async renameFolder(f: NoteFolder, name: string, color: TileColor = f.color): Promise<NoteFolder> {
    const err = folderNameError(name, f.kind, this.allFolders(), f.id);
    if (err) throw new DataError(err, 'validation');
    return this.store.noteFolders.patch(f.id, { name: name.trim(), color });
  }

  /** Deletes a folder or category. Its notes are kept; they just leave it. */
  async deleteFolder(f: NoteFolder): Promise<void> {
    await this.gateway.deleteRow('note_folders', f.id);
    this.store.noteFolders.drop([f.id]);
    // The database clears folder_id / category_id; reload so the notes match.
    await this.store.notes.load(true);
  }

  notesIn(f: NoteFolder): number {
    return this.notes().filter((n) => !n.trashed_at && (f.kind === 'folder' ? n.folder_id === f.id : n.category_id === f.id)).length;
  }

  /** Renames a tag on every note that has it (or merges it into an existing tag). */
  async renameTag(from: string, to: string): Promise<number> {
    const [clean] = normaliseTags([to]);
    if (!clean) throw new DataError('Enter a tag name.', 'validation');
    const key = from.toLowerCase();
    let changed = 0;
    for (const n of this.notes().filter((x) => x.tags.some((t) => t.toLowerCase() === key))) {
      await this.patch(n.id, { tags: normaliseTags(n.tags.map((t) => (t.toLowerCase() === key ? clean : t))) });
      changed++;
    }
    return changed;
  }

  async removeTag(tag: string): Promise<number> {
    const key = tag.toLowerCase();
    let changed = 0;
    for (const n of this.notes().filter((x) => x.tags.some((t) => t.toLowerCase() === key))) {
      await this.patch(n.id, { tags: n.tags.filter((t) => t.toLowerCase() !== key) });
      changed++;
    }
    return changed;
  }

  // ---------------------------------------------------------------- attachments

  /** The note's first attached image, for list thumbnails. */
  photoOf(noteId: string): ThumbSource | null {
    const doc = firstImage(this.filesOf(noteId).map((x) => ({ doc: x.doc, at: x.link.created_at })));
    return doc ? { doc } : null;
  }

  filesOf(noteId: string): NoteFile[] {
    const byId = this.docsById();
    return this.links()
      .filter((l) => l.note_id === noteId)
      .map((link) => ({ link, doc: byId.get(link.document_id)! }))
      .filter((x) => !!x.doc)
      .sort((a, b) => a.link.created_at.localeCompare(b.link.created_at));
  }

  /** Adds files to a note (PDF or image, 15 MB each). Returns how many were added. */
  async attach(noteId: string, files: readonly File[]): Promise<number> {
    let added = 0;
    for (const file of files) {
      const doc = await this.storeFile(file);
      if (this.links().some((l) => l.note_id === noteId && l.document_id === doc.id)) continue;
      await this.store.noteAttachments.add({ note_id: noteId, document_id: doc.id });
      added++;
    }
    return added;
  }

  async removeFile(f: NoteFile): Promise<void> {
    await this.gateway.deleteRow('note_attachments', f.link.id);
    this.store.noteAttachments.drop([f.link.id]);
    await this.removeStored(f.doc);
  }

  /** Short-lived private link to view (or download) a file. */
  fileUrl(doc: StoredDocument, download = false): Promise<string> {
    return this.gateway.signedUrl(doc.bucket, doc.storage_path, download ? doc.file_name : undefined);
  }

  /** Stores a file in the private notes bucket; the same bytes already in the vault are reused. */
  private async storeFile(file: File): Promise<StoredDocument> {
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
      return await this.store.documents.add({ bucket: BUCKET, storage_path: path, file_name: file.name.slice(0, 120), mime_type: file.type, size_bytes: file.size, sha256: sha, doc_type: 'note', extraction_status: 'none' });
    } catch (e) {
      await this.gateway.removeFile(BUCKET, path).catch(() => undefined);
      if (e instanceof DataError && e.code === 'conflict') throw new DataError(`${file.name} was uploaded and deleted before. Rename or re-save the file and try again.`, 'conflict', e);
      throw e;
    }
  }

  /** Deletes a stored file unless another note still uses it or it belongs to another vault folder. */
  private async removeStored(doc: StoredDocument): Promise<void> {
    if (doc.bucket !== BUCKET || this.links().some((l) => l.document_id === doc.id)) return;
    await this.gateway.removeFile(BUCKET, doc.storage_path);
    await this.gateway.deleteRow('documents', doc.id);
    this.store.documents.drop([doc.id]);
  }
}
