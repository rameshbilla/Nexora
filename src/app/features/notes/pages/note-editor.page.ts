import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { fromLocalInput, htmlToText, NOTE_COLORS, NOTE_TAGS_MAX, NOTE_TITLE_MAX, noteError, normaliseTags, reminderError, textStats, toLocalInput } from '../../../shared/domain/notes';
import { Note, NoteColor } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { NoteFilesComponent } from '../components/note-files.component';
import { noteBg } from '../components/note-styles';
import { RichEditorComponent } from '../components/rich-editor.component';
import { NoteWhenPipe } from '../note-actions';
import { NotesService } from '../notes.service';

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/** Wait after the last key press before saving. */
const AUTOSAVE_MS = 1000;

/**
 * Create / edit a note. Saves automatically a second after typing stops, when leaving the screen
 * and when the app goes to the background; the Save button saves at once. A new note is created
 * on its first save, and only once (saves run one after another). An empty new note is not kept.
 */
@Component({
  selector: 'nx-note-editor',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, RichEditorComponent, NoteFilesComponent, NoteWhenPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content [style.--background]="bg()">
      <nx-back-header [title]="noteId() ? 'Edit note' : 'New note'" [fallback]="noteId() ? '/notes/' + noteId() : '/notes'">
        <span class="status" [class.err]="state() === 'error'" aria-live="polite">
          @switch (state()) {
            @case ('saving') { <ion-icon name="sync-outline" class="spin"></ion-icon> Saving… }
            @case ('saved') { <ion-icon [name]="online() ? 'cloud-done-outline' : 'cloud-offline-outline'"></ion-icon> {{ online() ? 'Saved' : 'Saved on phone' }} }
            @case ('dirty') { Unsaved }
            @case ('error') { <ion-icon name="alert-circle-outline"></ion-icon> Not saved }
          }
        </span>
        <button class="nx-icon-btn save" type="button" (click)="saveNow()" [disabled]="state() === 'saving'" aria-label="Save now"><ion-icon name="checkmark"></ion-icon></button>
      </nx-back-header>

      <main class="nx-page">
        @if (missing()) {
          <nx-empty-state icon="document-text-outline" title="Note not found" text="It may have been deleted on another device." />
        } @else if (ready()) {
          @if (errorMsg()) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ errorMsg() }}</span></div> }

          <input class="title" type="text" placeholder="Title" [attr.maxlength]="titleMax" [value]="title()" (input)="setTitle($any($event.target).value)" (keydown.enter)="$event.preventDefault(); editor()?.focus()" aria-label="Note title" />

          <nx-rich-editor [value]="initialHtml()" placeholder="Start writing your note…" (changed)="setHtml($event)" />

          <div class="meta">
            <span>{{ stats().words }} {{ stats().words === 1 ? 'word' : 'words' }} · {{ stats().characters }} characters</span>
            @if (note(); as n) { <span>Last modified {{ n.edited_at | noteWhen }}</span> }
          </div>

          <details class="nx-card more" [open]="!noteId() && !!(folderId() || categoryId() || tags().length)">
            <summary><ion-icon name="options-outline"></ion-icon> Colour, folder, tags & reminder</summary>
            <div class="nx-form">
              <div class="colors" role="radiogroup" aria-label="Note colour">
                @for (c of colors; track c.key) {
                  <button type="button" role="radio" [attr.aria-checked]="color() === c.key" [attr.aria-label]="c.label" [class.on]="color() === c.key" [style.background]="bgOf(c.key)" (click)="setColor(c.key)">
                    @if (color() === c.key) { <ion-icon name="checkmark"></ion-icon> }
                  </button>
                }
              </div>
              <div class="nx-grid-2">
                <label class="nx-field"><span>Folder</span>
                  <select [value]="folderId() ?? ''" (change)="folderId.set($any($event.target).value || null); touch()">
                    <option value="">No folder</option>
                    @for (f of svc.folders(); track f.id) { <option [value]="f.id">{{ f.name }}</option> }
                  </select>
                </label>
                <label class="nx-field"><span>Category</span>
                  <select [value]="categoryId() ?? ''" (change)="categoryId.set($any($event.target).value || null); touch()">
                    <option value="">No category</option>
                    @for (f of svc.categories(); track f.id) { <option [value]="f.id">{{ f.name }}</option> }
                  </select>
                </label>
              </div>
              <div class="nx-field">
                <label for="tag-in">Tags</label>
                <div class="tags">
                  @for (t of tags(); track t) {
                    <span class="tag">#{{ t }}<button type="button" (click)="removeTag(t)" [attr.aria-label]="'Remove tag ' + t"><ion-icon name="close"></ion-icon></button></span>
                  }
                  @if (tags().length < tagsMax) {
                    <input id="tag-in" type="text" placeholder="Add tag, press Enter" [value]="tagDraft()" (input)="tagDraft.set($any($event.target).value)" (keydown.enter)="$event.preventDefault(); addTag()" (keydown.,)="$event.preventDefault(); addTag()" (blur)="addTag()" list="nx-note-tags" />
                    <datalist id="nx-note-tags">@for (t of svc.tags(); track t.tag) { <option [value]="t.tag"></option> }</datalist>
                  }
                </div>
              </div>
              <div class="nx-field">
                <label for="rem-in">Reminder</label>
                <div class="rrow">
                  <input id="rem-in" type="datetime-local" [value]="reminder()" [min]="minWhen" (input)="reminder.set($any($event.target).value); remErr.set(null)" />
                  <button class="nx-btn sm" type="button" (click)="saveReminder()" [disabled]="!reminder() || busy()">Set</button>
                  @if (note()?.reminder_at) { <button class="nx-btn outline sm" type="button" (click)="clearReminder()" [disabled]="busy()">Clear</button> }
                </div>
                @if (remErr()) { <span class="err" role="alert">{{ remErr() }}</span> }
                @else if (note()?.reminder_at) { <span class="hint">Reminds you {{ note()!.reminder_at | noteWhen }}</span> }
              </div>
            </div>
          </details>

          <section class="nx-card files">
            <nx-note-files [noteId]="noteId()" [ensureNote]="ensureNote" />
          </section>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .status { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--nx-muted); white-space: nowrap; }
    .status.err { color: var(--nx-danger); }
    .spin { animation: spin 1s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
    .save { background: var(--nx-primary); color: var(--nx-primary-contrast); }
    .title { width: 100%; border: 0; outline: none; background: none; color: var(--nx-ink); font: 600 22px/1.3 var(--nx-font-display); padding: 4px 2px; }
    .title::placeholder { color: var(--nx-muted); font-weight: 500; }
    .meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; font-size: 12px; color: var(--nx-muted); padding: 0 2px; }
    .more summary { display: flex; align-items: center; gap: 8px; font: 600 14px var(--nx-font-body); cursor: pointer; list-style: none; }
    .more summary::-webkit-details-marker { display: none; }
    .more[open] summary { margin-bottom: 14px; }
    .colors { display: flex; gap: 10px; flex-wrap: wrap; }
    .colors button { width: 34px; height: 34px; border-radius: 50%; border: 1.5px solid var(--nx-line); display: grid; place-items: center; color: var(--nx-primary); cursor: pointer; }
    .colors button.on { border: 2px solid var(--nx-primary); }
    .nx-field select { padding: 10px 12px; font-size: 14px; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 6px 8px; background: var(--nx-surface); }
    .tags input { flex: 1; min-width: 120px; border: 0 !important; padding: 6px 4px !important; font-size: 14px !important; background: none !important; }
    .tag { display: inline-flex; align-items: center; gap: 2px; padding: 3px 4px 3px 10px; border-radius: 999px; background: var(--nx-primary-soft); color: var(--nx-primary); font-size: 13px; }
    .tag button { border: 0; background: none; color: inherit; display: grid; place-items: center; width: 20px; height: 20px; cursor: pointer; }
    .rrow { display: flex; gap: 8px; align-items: center; }
    .rrow input { flex: 1; min-width: 0; color-scheme: light dark; }
    .rrow .nx-btn { flex: none; }
    .hint { font-size: 12px; color: var(--nx-muted); }
    .err { color: var(--nx-danger); font-size: 12px; }
    main { padding-bottom: 40px; }
  `,
})
export class NoteEditorPage implements OnInit {
  readonly svc = inject(NotesService);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  readonly editor = viewChild(RichEditorComponent);

  readonly colors = NOTE_COLORS;
  readonly titleMax = NOTE_TITLE_MAX;
  readonly tagsMax = NOTE_TAGS_MAX;
  readonly minWhen = toLocalInput(new Date().toISOString());

  readonly noteId = signal<string | null>(null);
  readonly ready = signal(false);
  readonly missing = signal(false);
  readonly title = signal('');
  readonly html = signal('');
  readonly initialHtml = signal('');
  readonly tags = signal<string[]>([]);
  readonly tagDraft = signal('');
  readonly color = signal<NoteColor>('default');
  readonly folderId = signal<string | null>(null);
  readonly categoryId = signal<string | null>(null);
  readonly reminder = signal('');
  readonly remErr = signal<string | null>(null);
  readonly busy = signal(false);
  readonly state = signal<SaveState>('idle');
  readonly errorMsg = signal<string | null>(null);
  readonly online = signal(navigator.onLine);

  readonly note = computed<Note | undefined>(() => (this.noteId() ? this.svc.byId(this.noteId()!) : undefined));
  readonly bg = computed(() => noteBg(this.color()));
  readonly stats = computed(() => textStats([this.title(), htmlToText(this.html())].filter(Boolean).join('\n')));

  /** Edits made / edits saved: a save is needed while they differ. */
  private version = 0;
  private savedVersion = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Saves run one after another, so a new note is never created twice. */
  private chain: Promise<void> = Promise.resolve();

  /** Gives the attachments box a note id, creating the note first when it is new. */
  readonly ensureNote = async (): Promise<string> => {
    if (this.timer) clearTimeout(this.timer);
    // In the same queue as autosave, so the note is created once.
    const run = this.chain.then(async () => {
      await this.doSave();
      if (this.noteId()) return;
      const v = this.version;
      this.adopt(await this.svc.create(this.input()));
      this.savedVersion = v;
      this.state.set('saved');
    });
    this.chain = run.catch(() => undefined);
    await run;
    return this.noteId()!;
  };

  constructor() {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void this.save();
    };
    const onNet = () => this.online.set(navigator.onLine);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
      // Last chance: keep what was typed.
      void this.save();
    });
  }

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    await this.svc.load();
    if (id) {
      const n = this.svc.byId(id);
      if (!n) {
        this.missing.set(true);
        return;
      }
      this.noteId.set(n.id);
      this.title.set(n.title);
      this.html.set(n.content);
      this.initialHtml.set(n.content);
      this.tags.set([...n.tags]);
      this.color.set(n.color);
      this.folderId.set(n.folder_id);
      this.categoryId.set(n.category_id);
      this.reminder.set(toLocalInput(n.reminder_at));
      void this.svc.markViewed(n);
    } else {
      const q = this.route.snapshot.queryParamMap;
      const folder = q.get('folder');
      const category = q.get('category');
      if (folder && this.svc.folder(folder)?.kind === 'folder') this.folderId.set(folder);
      if (category && this.svc.folder(category)?.kind === 'category') this.categoryId.set(category);
      if (q.get('tag')) this.tags.set(normaliseTags([q.get('tag')!]));
    }
    this.ready.set(true);
    // "Voice note" from the list: open with the mic already listening.
    const voice = !id && this.route.snapshot.queryParamMap.get('voice') === '1';
    if (!id)
      setTimeout(() => {
        this.editor()?.focus();
        if (voice && this.editor()?.voiceOk) void this.editor()?.toggleVoice();
      }, 250);
  }

  ionViewWillLeave(): void {
    void this.save();
  }

  // ---------------------------------------------------------------- edits

  setTitle(v: string): void {
    this.title.set(v);
    this.touch();
  }

  setHtml(v: string): void {
    this.html.set(v);
    this.touch();
  }

  setColor(c: NoteColor): void {
    this.color.set(c);
    this.touch();
  }

  addTag(): void {
    const next = normaliseTags([...this.tags(), ...this.tagDraft().split(',')]);
    this.tagDraft.set('');
    if (next.length !== this.tags().length) {
      this.tags.set(next);
      this.touch();
    }
  }

  removeTag(t: string): void {
    this.tags.set(this.tags().filter((x) => x !== t));
    this.touch();
  }

  /** Marks the note changed and schedules an autosave. */
  touch(): void {
    this.version++;
    this.state.set('dirty');
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), AUTOSAVE_MS);
  }

  // ---------------------------------------------------------------- saving

  private input() {
    return { title: this.title(), content: this.html(), tags: this.tags(), color: this.color(), folder_id: this.folderId(), category_id: this.categoryId() };
  }

  private isBlank(): boolean {
    return !this.title().trim() && !htmlToText(this.html()).trim() && !this.tags().length;
  }

  /** From now on, saves update this note instead of creating another. */
  private adopt(n: Note): void {
    this.noteId.set(n.id);
  }

  save(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.chain = this.chain.then(() => this.doSave()).catch(() => undefined);
    return this.chain;
  }

  private async doSave(): Promise<void> {
    if (this.version === this.savedVersion) return;
    const v = this.version;
    const input = this.input();
    const err = noteError(input);
    if (err) {
      this.state.set('error');
      this.errorMsg.set(err);
      return;
    }
    if (!this.noteId() && this.isBlank()) {
      // Nothing written yet: do not create an empty note.
      this.savedVersion = v;
      this.state.set('idle');
      return;
    }
    this.state.set('saving');
    try {
      if (this.noteId()) await this.svc.update(this.noteId()!, input);
      else this.adopt(await this.svc.create(input));
      this.savedVersion = v;
      this.errorMsg.set(null);
      this.state.set(this.version === this.savedVersion ? 'saved' : 'dirty');
    } catch (e) {
      this.state.set('error');
      this.errorMsg.set(e instanceof Error && e.name === 'DataError' ? e.message : 'Could not save. Your text is still here; try again.');
    }
  }

  async saveNow(): Promise<void> {
    if (!this.noteId() && this.isBlank()) {
      await this.toast.show('Write something first.', 'info');
      return;
    }
    await this.save();
    if (this.state() === 'error') await this.toast.show(this.errorMsg() ?? 'Could not save.', 'error');
    else await this.toast.show(this.online() ? 'Note saved' : 'Saved on this phone. It will sync when you are online.', 'success');
  }

  // ---------------------------------------------------------------- reminder

  async saveReminder(): Promise<void> {
    const at = fromLocalInput(this.reminder());
    const err = reminderError(at);
    if (err) return void this.remErr.set(err);
    this.busy.set(true);
    try {
      const id = await this.ensureNote();
      await this.svc.setReminder(this.svc.byId(id)!, at);
      await this.toast.show('Reminder set', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async clearReminder(): Promise<void> {
    const n = this.note();
    if (!n) return;
    this.busy.set(true);
    try {
      await this.svc.setReminder(n, null);
      this.reminder.set('');
      await this.toast.show('Reminder removed', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  bgOf(c: NoteColor): string {
    return noteBg(c);
  }
}
