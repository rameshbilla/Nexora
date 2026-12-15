import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { FOLDER_COLORS, NOTE_FOLDER_NAME_MAX, NOTE_TAG_MAX } from '../../../shared/domain/notes';
import { NoteFolder, NoteFolderKind, TileColor } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent } from '../../../shared/ui/empty-state.component';
import { NotesService } from '../notes.service';

interface Draft {
  name: string;
  color: TileColor;
}

/** Create, rename, recolour and delete note folders and categories; rename or remove tags. */
@Component({
  selector: 'nx-notes-organize',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Organize notes" fallback="/notes" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e" /> }

        <nav class="nx-segment" aria-label="What to organize">
          <button type="button" [class.active]="tab() === 'folder'" (click)="switch('folder')">Folders</button>
          <button type="button" [class.active]="tab() === 'category'" (click)="switch('category')">Categories</button>
          <button type="button" [class.active]="tab() === 'tags'" (click)="switch('tags')">Tags</button>
        </nav>

        @if (tab() !== 'tags') {
          <form class="nx-card add" (submit)="$event.preventDefault(); create()">
            <label class="nx-field"><span>New {{ tab() }}</span>
              <input type="text" [attr.maxlength]="nameMax" [placeholder]="tab() === 'folder' ? 'e.g. Work, Home, Study' : 'e.g. Ideas, Recipes, Meetings'" [value]="draft().name" (input)="patchDraft({ name: $any($event.target).value })" />
            </label>
            <div class="colors" role="radiogroup" aria-label="Colour">
              @for (c of colors; track c) {
                <button type="button" role="radio" [attr.aria-checked]="draft().color === c" [attr.aria-label]="c" [class.on]="draft().color === c" [style.background]="'var(--nx-tile-' + c + ')'" (click)="patchDraft({ color: c })"></button>
              }
            </div>
            @if (err()) { <span class="err" role="alert">{{ err() }}</span> }
            <button class="nx-btn sm" type="submit" [disabled]="busy()"><ion-icon name="add"></ion-icon> Add {{ tab() }}</button>
          </form>

          <div class="nx-list">
            @for (f of list(); track f.id) {
              <div class="item">
                @if (editId() === f.id) {
                  <form class="edit" (submit)="$event.preventDefault(); rename(f)">
                    <div class="nx-field"><input type="text" [attr.maxlength]="nameMax" [value]="edit().name" (input)="edit.set({ name: $any($event.target).value, color: edit().color })" [attr.aria-label]="'New name for ' + f.name" /></div>
                    <div class="colors">
                      @for (c of colors; track c) {
                        <button type="button" [attr.aria-label]="c" [class.on]="edit().color === c" [style.background]="'var(--nx-tile-' + c + ')'" (click)="edit.set({ name: edit().name, color: c })"></button>
                      }
                    </div>
                    @if (err()) { <span class="err" role="alert">{{ err() }}</span> }
                    <div class="nx-grid-2"><button class="nx-btn sm" type="submit" [disabled]="busy()">Save</button><button class="nx-btn sm outline" type="button" (click)="editId.set(null)">Cancel</button></div>
                  </form>
                } @else {
                  <a class="nx-row" routerLink="/notes" [queryParams]="tab() === 'folder' ? { folder: f.id } : { category: f.id }">
                    <span [class]="'nx-tile ' + f.color"><ion-icon [name]="tab() === 'folder' ? 'folder-outline' : 'pricetag-outline'"></ion-icon></span>
                    <span class="body"><span class="title">{{ f.name }}</span><span class="sub">{{ svc.notesIn(f) }} {{ svc.notesIn(f) === 1 ? 'note' : 'notes' }}</span></span>
                  </a>
                  <div class="acts">
                    <button type="button" (click)="startEdit(f)" [attr.aria-label]="'Rename ' + f.name"><ion-icon name="create-outline"></ion-icon></button>
                    @if (confirmId() === f.id) {
                      <span class="confirm" role="alertdialog">Delete? Notes stay.
                        <button type="button" class="danger" (click)="remove(f)" [disabled]="busy()">Delete</button>
                        <button type="button" (click)="confirmId.set(null)">Cancel</button></span>
                    } @else {
                      <button type="button" class="danger" (click)="confirmId.set(f.id)" [attr.aria-label]="'Delete ' + f.name"><ion-icon name="trash-outline"></ion-icon></button>
                    }
                  </div>
                }
              </div>
            } @empty {
              <nx-empty-state [icon]="tab() === 'folder' ? 'folder-open-outline' : 'pricetags-outline'" [title]="tab() === 'folder' ? 'No folders yet' : 'No categories yet'"
                [text]="tab() === 'folder' ? 'Folders group notes by place or project.' : 'Categories group notes by kind, across folders.'" />
            }
          </div>
        } @else {
          <p class="nx-muted small">Add tags while editing a note. Rename or remove a tag here and every note that has it changes.</p>
          <div class="nx-list">
            @for (t of svc.tags(); track t.tag) {
              <div class="item">
                @if (editTag() === t.tag) {
                  <form class="edit" (submit)="$event.preventDefault(); renameTag(t.tag)">
                    <div class="nx-field"><input type="text" [attr.maxlength]="tagMax" [value]="tagName()" (input)="tagName.set($any($event.target).value)" [attr.aria-label]="'New name for ' + t.tag" /></div>
                    <div class="nx-grid-2"><button class="nx-btn sm" type="submit" [disabled]="busy()">Save</button><button class="nx-btn sm outline" type="button" (click)="editTag.set(null)">Cancel</button></div>
                  </form>
                } @else {
                  <a class="nx-row" routerLink="/notes" [queryParams]="{ tag: t.tag }">
                    <span class="nx-tile violet"><ion-icon name="pricetag-outline"></ion-icon></span>
                    <span class="body"><span class="title">#{{ t.tag }}</span><span class="sub">{{ t.count }} {{ t.count === 1 ? 'note' : 'notes' }}</span></span>
                  </a>
                  <div class="acts">
                    <button type="button" (click)="editTag.set(t.tag); tagName.set(t.tag)" [attr.aria-label]="'Rename tag ' + t.tag"><ion-icon name="create-outline"></ion-icon></button>
                    @if (confirmId() === 'tag:' + t.tag) {
                      <span class="confirm" role="alertdialog">Remove from {{ t.count }}?
                        <button type="button" class="danger" (click)="removeTag(t.tag)" [disabled]="busy()">Remove</button>
                        <button type="button" (click)="confirmId.set(null)">Cancel</button></span>
                    } @else {
                      <button type="button" class="danger" (click)="confirmId.set('tag:' + t.tag)" [attr.aria-label]="'Remove tag ' + t.tag"><ion-icon name="trash-outline"></ion-icon></button>
                    }
                  </div>
                }
              </div>
            } @empty {
              <nx-empty-state icon="pricetags-outline" title="No tags yet" text="Tags like #work or #ideas help you find notes fast." />
            }
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .add { display: flex; flex-direction: column; gap: 12px; }
    .add .nx-btn { align-self: flex-start; }
    .colors { display: flex; gap: 10px; flex-wrap: wrap; }
    .colors button { width: 28px; height: 28px; border-radius: 50%; border: 2px solid var(--nx-surface); box-shadow: 0 0 0 1px var(--nx-line); cursor: pointer; }
    .colors button.on { box-shadow: 0 0 0 2px var(--nx-primary); }
    .err { color: var(--nx-danger); font-size: 12px; }
    .item { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    .item .nx-row { flex: 1; min-width: 0; }
    .acts { display: flex; align-items: center; gap: 2px; }
    .acts > button { width: 36px; height: 36px; border: 0; border-radius: 50%; background: none; color: var(--nx-muted); display: grid; place-items: center; font-size: 18px; cursor: pointer; }
    .acts .danger { color: var(--nx-danger); }
    .confirm { display: inline-flex; gap: 4px; align-items: center; font-size: 12.5px; }
    .confirm button { border: 1px solid var(--nx-line); background: var(--nx-surface); border-radius: 999px; padding: 4px 10px; font: 500 12px var(--nx-font-body); color: var(--nx-ink); cursor: pointer; }
    .confirm .danger { color: var(--nx-danger); border-color: var(--nx-danger); }
    .edit { flex: 1; display: flex; flex-direction: column; gap: 10px; padding: 10px; }
    .edit input { padding: 10px 12px; font-size: 14px; }
    .small { font-size: 12.5px; margin: 0; }
  `,
})
export class NotesOrganizePage implements OnInit {
  readonly svc = inject(NotesService);
  private readonly toast = inject(ToastService);

  readonly colors = FOLDER_COLORS;
  readonly nameMax = NOTE_FOLDER_NAME_MAX;
  readonly tagMax = NOTE_TAG_MAX;
  readonly tab = signal<NoteFolderKind | 'tags'>('folder');
  readonly draft = signal<Draft>({ name: '', color: 'violet' });
  readonly edit = signal<Draft>({ name: '', color: 'violet' });
  readonly editId = signal<string | null>(null);
  readonly editTag = signal<string | null>(null);
  readonly tagName = signal('');
  readonly confirmId = signal<string | null>(null);
  readonly err = signal<string | null>(null);
  readonly busy = signal(false);

  ngOnInit(): void {
    void this.svc.load();
  }

  list(): NoteFolder[] {
    return this.tab() === 'folder' ? this.svc.folders() : this.svc.categories();
  }

  switch(t: NoteFolderKind | 'tags'): void {
    this.tab.set(t);
    this.err.set(null);
    this.editId.set(null);
    this.editTag.set(null);
    this.confirmId.set(null);
  }

  patchDraft(p: Partial<Draft>): void {
    this.draft.set({ ...this.draft(), ...p });
    this.err.set(null);
  }

  private async run(fn: () => Promise<unknown>, ok: string): Promise<boolean> {
    this.busy.set(true);
    this.err.set(null);
    try {
      await fn();
      await this.toast.show(ok, 'success');
      return true;
    } catch (e) {
      if (e instanceof Error && e.name === 'DataError' && (e as { code?: string }).code === 'validation') this.err.set(e.message);
      else await this.toast.error(e);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async create(): Promise<void> {
    const kind = this.tab() as NoteFolderKind;
    const { name, color } = this.draft();
    if (await this.run(() => this.svc.addFolder(kind, name, color), `${kind === 'folder' ? 'Folder' : 'Category'} added`)) this.draft.set({ name: '', color });
  }

  startEdit(f: NoteFolder): void {
    this.err.set(null);
    this.editId.set(f.id);
    this.edit.set({ name: f.name, color: f.color });
  }

  async rename(f: NoteFolder): Promise<void> {
    if (await this.run(() => this.svc.renameFolder(f, this.edit().name, this.edit().color), 'Saved')) this.editId.set(null);
  }

  async remove(f: NoteFolder): Promise<void> {
    await this.run(() => this.svc.deleteFolder(f), `${f.kind === 'folder' ? 'Folder' : 'Category'} deleted`);
    this.confirmId.set(null);
  }

  async renameTag(from: string): Promise<void> {
    if (await this.run(() => this.svc.renameTag(from, this.tagName()), 'Tag renamed')) this.editTag.set(null);
  }

  async removeTag(tag: string): Promise<void> {
    await this.run(() => this.svc.removeTag(tag), 'Tag removed');
    this.confirmId.set(null);
  }
}
