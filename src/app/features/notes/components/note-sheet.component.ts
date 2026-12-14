import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { displayTitle, fromLocalInput, NOTE_COLORS, reminderError, toLocalInput } from '../../../shared/domain/notes';
import { Note, NoteColor } from '../../../shared/models/domain';
import { NoteAction, NoteActions, NoteWhenPipe } from '../note-actions';
import { NotesService } from '../notes.service';
import { noteBg } from './note-styles';

/**
 * Bottom sheet with every action for one note (the ⋮ menu): colour, pin, favorite, archive,
 * duplicate, share, copy, folder, category, reminder and Trash. In Trash: restore or delete.
 */
@Component({
  selector: 'nx-note-sheet',
  imports: [IonIcon, NoteWhenPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="back" (click)="closed.emit()" aria-hidden="true"></div>
    <section class="sheet" role="dialog" aria-modal="true" [attr.aria-label]="'Actions for ' + title()" (keydown.escape)="closed.emit()">
      <div class="grab" aria-hidden="true"></div>
      <header>
        <b>{{ title() }}</b>
        <button class="nx-icon-btn" type="button" (click)="closed.emit()" aria-label="Close"><ion-icon name="close"></ion-icon></button>
      </header>

      @if (note().trashed_at) {
        <p class="hint">In Trash since {{ note().trashed_at | noteWhen }}.</p>
        <div class="acts">
          <button type="button" (click)="act('restore')" [disabled]="busy()"><ion-icon name="refresh-outline"></ion-icon><span>Restore</span></button>
          <button type="button" (click)="act('copy')" [disabled]="busy()"><ion-icon name="copy-outline"></ion-icon><span>Copy text</span></button>
        </div>
        @if (confirmDelete()) {
          <div class="confirm" role="alertdialog" aria-label="Confirm delete">
            <p>Delete this note for good? Its attachments are deleted too. This cannot be undone.</p>
            <div class="nx-grid-2">
              <button class="nx-btn danger sm" type="button" (click)="act('delete')" [disabled]="busy()">{{ busy() ? 'Deleting…' : 'Delete forever' }}</button>
              <button class="nx-btn outline sm" type="button" (click)="confirmDelete.set(false)">Cancel</button>
            </div>
          </div>
        } @else {
          <button class="row danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete forever</button>
        }
      } @else {
        <div class="colors" role="radiogroup" aria-label="Note colour">
          @for (c of colors; track c.key) {
            <button type="button" role="radio" [attr.aria-checked]="note().color === c.key" [attr.aria-label]="c.label" [class.on]="note().color === c.key" [style.background]="bg(c.key)" (click)="color(c.key)">
              @if (note().color === c.key) { <ion-icon name="checkmark"></ion-icon> }
            </button>
          }
        </div>

        <div class="acts">
          <button type="button" (click)="act('pin')" [disabled]="busy() || note().is_archived"><ion-icon [name]="note().is_pinned ? 'pin' : 'pin-outline'"></ion-icon><span>{{ note().is_pinned ? 'Unpin' : 'Pin' }}</span></button>
          <button type="button" (click)="act('favorite')" [disabled]="busy()"><ion-icon [name]="note().is_favorite ? 'star' : 'star-outline'"></ion-icon><span>{{ note().is_favorite ? 'Unfavorite' : 'Favorite' }}</span></button>
          <button type="button" (click)="act(note().is_archived ? 'unarchive' : 'archive')" [disabled]="busy()"><ion-icon name="archive-outline"></ion-icon><span>{{ note().is_archived ? 'Unarchive' : 'Archive' }}</span></button>
          <button type="button" (click)="act('duplicate')" [disabled]="busy()"><ion-icon name="albums-outline"></ion-icon><span>Duplicate</span></button>
          <button type="button" (click)="act('share')" [disabled]="busy()"><ion-icon name="share-social-outline"></ion-icon><span>Share</span></button>
          <button type="button" (click)="act('copy')" [disabled]="busy()"><ion-icon name="copy-outline"></ion-icon><span>Copy text</span></button>
        </div>

        <div class="nx-grid-2 sel">
          <label class="nx-field"><span class="lbl"><ion-icon name="folder-outline"></ion-icon> Folder</span>
            <select [value]="note().folder_id ?? ''" (change)="move('folder_id', $any($event.target).value)">
              <option value="">No folder</option>
              @for (f of svc.folders(); track f.id) { <option [value]="f.id">{{ f.name }}</option> }
            </select>
          </label>
          <label class="nx-field"><span class="lbl"><ion-icon name="pricetag-outline"></ion-icon> Category</span>
            <select [value]="note().category_id ?? ''" (change)="move('category_id', $any($event.target).value)">
              <option value="">No category</option>
              @for (f of svc.categories(); track f.id) { <option [value]="f.id">{{ f.name }}</option> }
            </select>
          </label>
        </div>

        <div class="rem">
          <span class="lbl"><ion-icon name="alarm-outline"></ion-icon> Reminder
            @if (note().reminder_at) { <em>· {{ note().reminder_at | noteWhen }}</em> }</span>
          <div class="rrow">
            <input type="datetime-local" [value]="when()" [min]="minWhen" (input)="when.set($any($event.target).value); remErr.set(null)" aria-label="Reminder date and time" />
            <button class="nx-btn sm" type="button" (click)="setReminder()" [disabled]="busy() || !when()">Set</button>
            @if (note().reminder_at) { <button class="nx-btn outline sm" type="button" (click)="clearReminder()" [disabled]="busy()">Clear</button> }
          </div>
          @if (remErr()) { <span class="err" role="alert">{{ remErr() }}</span> }
        </div>

        <button class="row danger" type="button" (click)="act('trash')" [disabled]="busy()"><ion-icon name="trash-outline"></ion-icon> Move to Trash</button>
      }
    </section>
  `,
  styles: `
    :host { position: fixed; inset: 0; z-index: 900; display: flex; flex-direction: column; justify-content: flex-end; }
    .back { position: absolute; inset: 0; background: rgba(12, 10, 30, .45); animation: fade .15s ease-out; }
    .sheet { position: relative; max-height: 88vh; overflow-y: auto; background: var(--nx-surface); color: var(--nx-ink); border-radius: 22px 22px 0 0; padding: 8px 16px calc(18px + env(safe-area-inset-bottom, 0px)); display: flex; flex-direction: column; gap: 12px; animation: up .2s ease-out; width: 100%; max-width: 640px; margin: 0 auto; }
    @keyframes up { from { transform: translateY(40px); opacity: .4; } }
    @keyframes fade { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .sheet, .back { animation: none; } }
    .grab { width: 40px; height: 4px; border-radius: 2px; background: var(--nx-line); margin: 2px auto 0; }
    header { display: flex; align-items: center; gap: 8px; }
    header b { flex: 1; min-width: 0; font: 600 16px var(--nx-font-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .hint { margin: 0; color: var(--nx-muted); font-size: 13px; }
    .colors { display: flex; gap: 10px; overflow-x: auto; scrollbar-width: none; padding: 2px; }
    .colors button { flex: none; width: 34px; height: 34px; border-radius: 50%; border: 1.5px solid var(--nx-line); display: grid; place-items: center; color: var(--nx-primary); cursor: pointer; }
    .colors button.on { border: 2px solid var(--nx-primary); }
    .acts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .acts button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 12px 4px; border: 1px solid var(--nx-line); border-radius: 14px; background: var(--nx-surface); color: var(--nx-ink); font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .acts button ion-icon { font-size: 21px; color: var(--nx-primary); }
    .acts button:disabled { opacity: .5; }
    .sel .nx-field select { padding: 10px 12px; font-size: 14px; }
    .lbl { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--nx-muted); }
    .lbl em { font-style: normal; font-weight: 500; color: var(--nx-primary); }
    .rem { display: flex; flex-direction: column; gap: 6px; }
    .rrow { display: flex; gap: 8px; align-items: center; }
    .rrow input { flex: 1; min-width: 0; font: 400 14px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 10px; color-scheme: light dark; }
    .rrow .nx-btn { flex: none; }
    .err { color: var(--nx-danger); font-size: 12px; }
    .row { display: flex; align-items: center; justify-content: center; gap: 8px; border: 1px solid var(--nx-line); border-radius: 14px; background: none; padding: 12px; font: 600 14px var(--nx-font-body); cursor: pointer; color: var(--nx-ink); }
    .row.danger { color: var(--nx-danger); border-color: var(--nx-danger-soft); background: var(--nx-danger-soft); }
    .confirm { background: var(--nx-danger-soft); border-radius: 14px; padding: 12px; }
    .confirm p { margin: 0 0 10px; font-size: 13.5px; }
  `,
})
export class NoteSheetComponent implements OnInit {
  readonly svc = inject(NotesService);
  private readonly actions = inject(NoteActions);
  private readonly toast = inject(ToastService);

  readonly note = input.required<Note>();
  readonly closed = output<void>();
  /** A copy was made (the page may open it). */
  readonly duplicated = output<Note>();
  /** The note left the current screen's list (Trash, archive, delete). */
  readonly removed = output<void>();

  readonly colors = NOTE_COLORS;
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly title = computed(() => displayTitle(this.note()));
  readonly when = signal('');
  readonly remErr = signal<string | null>(null);
  readonly minWhen = toLocalInput(new Date().toISOString());

  ngOnInit(): void {
    this.when.set(toLocalInput(this.note().reminder_at));
  }

  bg(c: NoteColor): string {
    return noteBg(c);
  }

  async act(a: NoteAction): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    const n = this.note();
    try {
      const res = await this.actions.run(a, n);
      if (a === 'duplicate' && res) this.duplicated.emit(res);
      if (a === 'trash' || a === 'delete' || a === 'archive' || a === 'restore' || a === 'unarchive') this.removed.emit();
      if (a !== 'pin' && a !== 'favorite') this.closed.emit();
    } finally {
      this.busy.set(false);
    }
  }

  async color(c: NoteColor): Promise<void> {
    try {
      await this.svc.setColor(this.note(), c);
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async move(field: 'folder_id' | 'category_id', id: string): Promise<void> {
    try {
      await this.svc.update(this.note().id, { [field]: id || null });
      await this.toast.show(field === 'folder_id' ? (id ? 'Moved to folder' : 'Removed from folder') : id ? 'Category set' : 'Category removed', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async setReminder(): Promise<void> {
    const at = fromLocalInput(this.when());
    const err = reminderError(at);
    if (err) return void this.remErr.set(err);
    this.busy.set(true);
    try {
      await this.svc.setReminder(this.note(), at);
      await this.toast.show(`Reminder set for ${new Date(at!).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async clearReminder(): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.setReminder(this.note(), null);
      this.when.set('');
      await this.toast.show('Reminder removed', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
