import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { displayTitle } from '../../../shared/domain/notes';
import { Note } from '../../../shared/models/domain';
import { NoteWhenPipe } from '../note-actions';
import { NotesService } from '../notes.service';
import { noteAccent, noteBg } from './note-styles';

/** One note in the list or grid: colour, title, preview, tags, dates and a ⋮ menu. */
@Component({
  selector: 'nx-note-card',
  imports: [IonIcon, RouterLink, NoteWhenPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="card" [class.compact]="compact()" [style.background]="bg()" [style.border-color]="accent()">
      <a class="hit" [routerLink]="['/notes', note().id]" [attr.aria-label]="'Open ' + title()"></a>
      <header>
        <h3 [class.untitled]="!note().title.trim()">{{ title() }}</h3>
        <span class="flags">
          @if (note().is_pinned) { <ion-icon name="pin" class="pin" aria-label="Pinned"></ion-icon> }
          @if (note().is_favorite) { <ion-icon name="star" class="fav" aria-label="Favorite"></ion-icon> }
        </span>
        <button class="more" type="button" (click)="menu.emit(note())" [attr.aria-label]="'Actions for ' + title()"><ion-icon name="ellipsis-vertical"></ion-icon></button>
      </header>
      @if (preview()) { <p class="pv">{{ preview() }}</p> }
      @if (folderName() || note().tags.length) {
        <div class="chips">
          @if (folderName(); as f) { <span class="chip f"><ion-icon name="folder-outline"></ion-icon>{{ f }}</span> }
          @for (t of note().tags.slice(0, 3); track t) { <span class="chip">#{{ t }}</span> }
          @if (note().tags.length > 3) { <span class="chip">+{{ note().tags.length - 3 }}</span> }
        </div>
      }
      <footer>
        <span title="Last modified">{{ note().edited_at | noteWhen }}</span>
        @if (!compact()) { <span class="created" title="Created">Created {{ note().created_at | noteWhen: false }}</span> }
        <span class="icons">
          @if (note().reminder_at && !note().trashed_at) { <ion-icon name="alarm-outline" [class.past]="reminderPast()" [attr.aria-label]="'Reminder ' + (note().reminder_at | noteWhen)"></ion-icon> }
          @if (files()) { <span class="att"><ion-icon name="attach-outline"></ion-icon>{{ files() }}</span> }
        </span>
      </footer>
    </article>
  `,
  styles: `
    :host { display: block; break-inside: avoid; margin-bottom: 10px; }
    .card { position: relative; border: 1px solid; border-radius: var(--nx-radius-card); padding: 12px 12px 10px 14px; box-shadow: var(--nx-shadow-card); display: flex; flex-direction: column; gap: 6px; color: var(--nx-ink); }
    .hit { position: absolute; inset: 0; border-radius: inherit; z-index: 0; }
    .hit:focus-visible { outline: 2px solid var(--nx-primary); outline-offset: 2px; }
    header { display: flex; align-items: flex-start; gap: 6px; }
    h3 { flex: 1; min-width: 0; margin: 2px 0 0; font: 600 15px/1.35 var(--nx-font-display); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
    h3.untitled { color: var(--nx-muted); font-style: italic; font-weight: 500; }
    .flags { display: flex; gap: 4px; padding-top: 4px; }
    .pin { color: var(--nx-primary); font-size: 15px; }
    .fav { color: var(--nx-warning); font-size: 15px; }
    .more { position: relative; z-index: 1; flex: none; width: 30px; height: 30px; margin: -4px -6px 0 0; border: 0; border-radius: 50%; background: none; color: var(--nx-muted); display: grid; place-items: center; font-size: 18px; cursor: pointer; }
    .more:active { background: var(--nx-surface-2); }
    .pv { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--nx-muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical; white-space: pre-line; overflow-wrap: anywhere; }
    .compact .pv { -webkit-line-clamp: 2; }
    .chips { display: flex; flex-wrap: wrap; gap: 4px; }
    .chip { display: inline-flex; align-items: center; gap: 3px; font-size: 11.5px; padding: 2px 8px; border-radius: 999px; background: var(--nx-surface-2); color: var(--nx-primary); max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chip.f { color: var(--nx-ink); }
    footer { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--nx-muted); flex-wrap: wrap; }
    footer .created { opacity: .85; }
    footer .icons { margin-left: auto; display: inline-flex; gap: 8px; align-items: center; font-size: 14px; }
    footer .past { color: var(--nx-danger); }
    .att { display: inline-flex; align-items: center; gap: 2px; font-size: 11.5px; }
  `,
})
export class NoteCardComponent {
  private readonly svc = inject(NotesService);
  readonly note = input.required<Note>();
  /** List layout: shorter preview, one line of dates. */
  readonly compact = input(false);
  readonly menu = output<Note>();

  readonly title = computed(() => displayTitle(this.note()));
  /** Keeps line breaks (lists read as lists) but not blank lines. */
  readonly preview = computed(() => {
    const max = this.compact() ? 140 : 260;
    const t = this.svc.textOf(this.note()).replace(/\n{2,}/g, '\n').replace(/^\[x\] /gm, '☑ ').replace(/^\[ \] /gm, '☐ ');
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
  });
  readonly folderName = computed(() => this.svc.folder(this.note().folder_id)?.name ?? '');
  readonly files = computed(() => this.svc.fileCounts().get(this.note().id) ?? 0);
  readonly bg = computed(() => noteBg(this.note().color));
  readonly accent = computed(() => (this.note().color === 'default' ? 'var(--nx-line)' : noteAccent(this.note().color)));
  readonly reminderPast = computed(() => !!this.note().reminder_at && this.note().reminder_at! < new Date().toISOString());
}
