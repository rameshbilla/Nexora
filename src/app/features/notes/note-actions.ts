import { inject, Injectable, Pipe, PipeTransform } from '@angular/core';
import { isShareCancel, shareText } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { displayTitle } from '../../shared/domain/notes';
import { Note } from '../../shared/models/domain';
import { NotesService } from './notes.service';

export type NoteAction = 'pin' | 'favorite' | 'archive' | 'unarchive' | 'duplicate' | 'share' | 'copy' | 'trash' | 'restore' | 'delete';

/**
 * Runs a note action with the right feedback (toast, Undo). Shared by the list, the sheet and
 * the note screen so every place behaves the same.
 */
@Injectable({ providedIn: 'root' })
export class NoteActions {
  private readonly svc = inject(NotesService);
  private readonly toast = inject(ToastService);

  /** Returns the new note for `duplicate`, otherwise nothing. Errors are shown, not thrown. */
  async run(action: NoteAction, n: Note): Promise<Note | void> {
    try {
      switch (action) {
        case 'pin':
          await this.svc.togglePin(n);
          return void (await this.toast.show(n.is_pinned ? 'Unpinned' : 'Pinned to the top', 'success'));
        case 'favorite':
          await this.svc.toggleFavorite(n);
          return void (await this.toast.show(n.is_favorite ? 'Removed from favorites' : 'Added to favorites', 'success'));
        case 'archive':
          await this.svc.setArchived(n, true);
          return void (await this.toast.withAction('Note archived', 'Undo', () => this.undo(() => this.svc.setArchived({ ...n, is_archived: true }, false).then(() => undefined))));
        case 'unarchive':
          await this.svc.setArchived(n, false);
          return void (await this.toast.show('Moved back to notes', 'success'));
        case 'duplicate': {
          const copy = await this.svc.duplicate(n);
          await this.toast.show('Copy created', 'success');
          return copy;
        }
        case 'share':
          try {
            if ((await shareText(displayTitle(n), this.svc.shareText(n))) === 'copied') await this.toast.show('Copied to clipboard', 'success');
          } catch (e) {
            if (!isShareCancel(e)) throw e;
          }
          return;
        case 'copy':
          await navigator.clipboard.writeText(this.svc.shareText(n));
          return void (await this.toast.show('Note copied', 'success'));
        case 'trash':
          await this.svc.trash(n);
          return void (await this.toast.withAction('Moved to Trash', 'Undo', () => this.undo(() => this.svc.restore(n))));
        case 'restore':
          await this.svc.restore(n);
          return void (await this.toast.show('Note restored', 'success'));
        case 'delete':
          await this.svc.deleteForever(n);
          return void (await this.toast.show('Note deleted for good', 'success'));
      }
    } catch (e) {
      await this.toast.error(e, 'Could not do that. Please try again.');
    }
  }

  private async undo(run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (e) {
      await this.toast.error(e);
    }
  }
}

/** "Today, 14:05", "Yesterday, 09:10", "12 Dec", "12 Dec 2025". */
export function noteWhen(iso: string | null | undefined, withTime = true, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  const time = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (diff === 0) return withTime ? `Today, ${time}` : 'Today';
  if (diff === 1) return withTime ? `Yesterday, ${time}` : 'Yesterday';
  if (diff === -1) return withTime ? `Tomorrow, ${time}` : 'Tomorrow';
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) };
  const date = d.toLocaleDateString('en-IN', opts);
  return withTime && Math.abs(diff) < 7 ? `${date}, ${time}` : date;
}

@Pipe({ name: 'noteWhen' })
export class NoteWhenPipe implements PipeTransform {
  transform(iso: string | null | undefined, withTime = true): string {
    return noteWhen(iso, withTime);
  }
}
