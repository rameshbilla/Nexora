import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, OnInit, signal, viewChild, ViewEncapsulation } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { displayTitle, sanitizeNoteHtml } from '../../../shared/domain/notes';
import { Note } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { NoteFilesComponent } from '../components/note-files.component';
import { NoteSheetComponent } from '../components/note-sheet.component';
import { NOTE_BODY_CSS, noteBg, toggleCheckAt } from '../components/note-styles';
import { NoteAction, NoteActions, NoteWhenPipe } from '../note-actions';
import { NotesService } from '../notes.service';

/**
 * Read a note: formatted text (checklist items can be ticked here), details, word count,
 * attachments and every action. Edit opens the editor.
 */
@Component({
  selector: 'nx-note-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, NoteFilesComponent, NoteSheetComponent, NoteWhenPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: `
    <ion-content [style.--background]="bg()">
      <nx-back-header [title]="note() ? 'Note' : ''" fallback="/notes">
        @if (note(); as n) {
          @if (!n.trashed_at) {
            <button class="nx-icon-btn" type="button" (click)="act('pin')" [attr.aria-label]="n.is_pinned ? 'Unpin' : 'Pin'" [attr.aria-pressed]="n.is_pinned"><ion-icon [name]="n.is_pinned ? 'pin' : 'pin-outline'"></ion-icon></button>
            <button class="nx-icon-btn" type="button" (click)="act('favorite')" [attr.aria-label]="n.is_favorite ? 'Remove from favorites' : 'Add to favorites'" [attr.aria-pressed]="n.is_favorite"><ion-icon [name]="n.is_favorite ? 'star' : 'star-outline'" [class.nx-note-fav]="n.is_favorite"></ion-icon></button>
            <button class="nx-icon-btn" type="button" (click)="act('share')" aria-label="Share note"><ion-icon name="share-social-outline"></ion-icon></button>
          }
          <button class="nx-icon-btn" type="button" (click)="menu.set(true)" aria-label="More actions"><ion-icon name="ellipsis-vertical"></ion-icon></button>
        }
      </nx-back-header>

      <main class="nx-page nd">
        @if (svc.loading() && !note()) {
          <nx-skeleton-list [count]="3" />
        } @else if (note(); as n) {
          @if (n.trashed_at) {
            <div class="nx-banner"><ion-icon name="trash-outline"></ion-icon><span style="flex:1">This note is in Trash.</span>
              <button class="nx-btn sm" type="button" (click)="act('restore')">Restore</button></div>
          } @else if (n.is_archived) {
            <div class="nx-banner"><ion-icon name="archive-outline"></ion-icon><span style="flex:1">This note is archived.</span>
              <button class="nx-btn sm outline" type="button" (click)="act('unarchive')">Unarchive</button></div>
          }

          <h1 class="ttl" [class.untitled]="!n.title.trim()">{{ title() }}</h1>

          <div class="chips">
            @if (svc.folder(n.folder_id); as f) { <a class="chip" routerLink="/notes" [queryParams]="{ folder: f.id }"><ion-icon name="folder-outline"></ion-icon>{{ f.name }}</a> }
            @if (svc.folder(n.category_id); as c) { <a class="chip" routerLink="/notes" [queryParams]="{ category: c.id }"><ion-icon name="pricetag-outline"></ion-icon>{{ c.name }}</a> }
            @for (t of n.tags; track t) { <a class="chip" routerLink="/notes" [queryParams]="{ tag: t }">#{{ t }}</a> }
            @if (n.reminder_at) { <span class="chip rem" [class.past]="reminderPast()"><ion-icon name="alarm-outline"></ion-icon>{{ n.reminder_at | noteWhen }}</span> }
          </div>

          @if (n.content) {
            <article #body class="nx-note-body content" [innerHTML]="html()" (click)="tick($event)"></article>
          } @else {
            <p class="empty">No text yet.</p>
          }

          <dl class="nx-card info">
            <div><dt>Last modified</dt><dd>{{ n.edited_at | noteWhen }}</dd></div>
            <div><dt>Created</dt><dd>{{ n.created_at | noteWhen }}</dd></div>
            <div><dt>Words</dt><dd>{{ stats().words }}</dd></div>
            <div><dt>Characters</dt><dd>{{ stats().characters }}</dd></div>
          </dl>

          <section class="nx-card"><nx-note-files [noteId]="n.id" [readonly]="!!n.trashed_at" /></section>
        } @else {
          <nx-empty-state icon="document-text-outline" title="Note not found" text="It may have been deleted on another device.">
            <a class="nx-btn sm" routerLink="/notes">All notes</a>
          </nx-empty-state>
        }
      </main>

      @if (note(); as n) {
        @if (!n.trashed_at && !menu()) {
          <a slot="fixed" class="nd-fab" [routerLink]="['/notes', n.id, 'edit']" aria-label="Edit note"><ion-icon name="create-outline"></ion-icon></a>
        }
        @if (menu()) {
          <nx-note-sheet slot="fixed" [note]="n" (closed)="menu.set(false)" (duplicated)="openCopy($event)" (removed)="afterRemove()" />
        }
      }
    </ion-content>
  `,
  styles: `
    ${NOTE_BODY_CSS}
    .nd { padding-bottom: 100px; }
    .nd .ttl { margin: 4px 0 0; font: 600 24px/1.3 var(--nx-font-display); color: var(--nx-ink); overflow-wrap: anywhere; }
    .nd .ttl.untitled { color: var(--nx-muted); font-style: italic; font-weight: 500; }
    .nd .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .nd .chips:empty { display: none; }
    .nd .chip { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; padding: 4px 10px; border-radius: 999px; background: var(--nx-surface-2); color: var(--nx-primary); text-decoration: none; }
    .nd .chip.rem { color: var(--nx-ink); }
    .nd .chip.past { color: var(--nx-danger); }
    .nd .content { padding: 2px; }
    .nd .empty { color: var(--nx-muted); font-style: italic; }
    .nd .info { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; }
    .nd .info div { display: flex; flex-direction: column; gap: 2px; }
    .nd .info dt { font-size: 11.5px; color: var(--nx-muted); }
    .nd .info dd { margin: 0; font-size: 14px; font-weight: 500; }
    .nx-note-fav { color: var(--nx-warning); }
    .nd-fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 26px; box-shadow: var(--nx-shadow-hero); text-decoration: none; }
  `,
})
export class NoteDetailPage implements OnInit {
  readonly svc = inject(NotesService);
  private readonly actions = inject(NoteActions);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');

  readonly id = signal('');
  readonly menu = signal(false);
  readonly note = computed<Note | undefined>(() => this.svc.byId(this.id()));
  readonly title = computed(() => (this.note() ? displayTitle(this.note()!) : ''));
  readonly stats = computed(() => (this.note() ? this.svc.statsOf(this.note()!) : { words: 0, characters: 0 }));
  readonly bg = computed(() => noteBg(this.note()?.color ?? 'default'));
  readonly reminderPast = computed(() => !!this.note()?.reminder_at && this.note()!.reminder_at! < new Date().toISOString());
  /**
   * Cleaned with the notes allow-list first; Angular's own sanitiser would also strip the colours
   * and alignment the allow-list keeps, so the cleaned HTML is trusted as is.
   */
  readonly html = computed(() => this.sanitizer.bypassSecurityTrustHtml(sanitizeNoteHtml(this.note()?.content ?? '')));

  async ngOnInit(): Promise<void> {
    this.id.set(this.route.snapshot.paramMap.get('id') ?? '');
    await this.svc.load();
    const n = this.note();
    if (n && !n.trashed_at) void this.svc.markViewed(n);
  }

  ionViewWillEnter(): void {
    // Coming back from the editor: the note may have changed.
    void this.svc.load();
  }

  async act(a: NoteAction): Promise<void> {
    const n = this.note();
    if (n) await this.actions.run(a, n);
  }

  /** Ticks / unticks a checklist item and saves the note. */
  async tick(ev: MouseEvent): Promise<void> {
    const el = this.body()?.nativeElement;
    const n = this.note();
    if (!el || !n || n.trashed_at || !toggleCheckAt(ev, el)) return;
    try {
      await this.svc.update(n.id, { content: el.innerHTML });
    } catch (e) {
      await this.toast.error(e);
    }
  }

  openCopy(n: Note): void {
    void this.router.navigate(['/notes', n.id], { replaceUrl: true }).then(() => this.id.set(n.id));
  }

  afterRemove(): void {
    const n = this.note();
    // A deleted note has nothing left to show; a trashed / archived one stays readable here.
    if (!n) void this.router.navigate(['/notes'], { replaceUrl: true });
  }
}
