import { ChangeDetectionStrategy, Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { voiceSupported } from '../../../core/native/speech';
import { ToastService } from '../../../core/ui/toast.service';
import { displayTitle, NOTE_COLORS, NOTE_SORTS, NOTE_TRASH_DAYS, NOTE_VIEWS, NoteSort, NoteViewKey } from '../../../shared/domain/notes';
import { Note, NoteColor } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { NoteCardComponent } from '../components/note-card.component';
import { NoteSheetComponent } from '../components/note-sheet.component';
import { noteAccent, noteBg } from '../components/note-styles';
import { NotesService } from '../notes.service';

const VIEW_KEYS = Object.keys(NOTE_VIEWS) as NoteViewKey[];

/**
 * Notes home: search, sort, All / Pinned / Favorites / Archived / Trash, quick filters by folder,
 * category, tag and colour, recently viewed notes, and the notes as a grid or a list.
 * The Archived, Favorites and Trash screens are this page opened on that view.
 */
@Component({
  selector: 'nx-notes',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, NoteCardComponent, NoteSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header [title]="view() === 'all' ? 'Notes' : views[view()].label" [fallback]="view() === 'all' ? '/tabs/home' : '/notes'">
        <a class="nx-icon-btn" routerLink="/notes/reminders" aria-label="Note reminders">
          <ion-icon name="alarm-outline"></ion-icon>
          @if (svc.counts().reminders) { <span class="dot"></span> }
        </a>
        <a class="nx-icon-btn" routerLink="/notes/organize" aria-label="Folders, categories and tags"><ion-icon name="folder-open-outline"></ion-icon></a>
        <button class="nx-icon-btn" type="button" (click)="toggleLayout()" [attr.aria-label]="grid() ? 'Show as list' : 'Show as grid'"><ion-icon [name]="grid() ? 'list-outline' : 'grid-outline'"></ion-icon></button>
      </nx-back-header>

      <main class="nx-page">
        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state>
        }

        <div class="search">
          <div class="nx-field q">
            <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
            <input type="search" placeholder="Search titles, text and tags" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search notes" />
          </div>
          <div class="nx-field s">
            <select [value]="sort()" (change)="setSort($any($event.target).value)" aria-label="Sort notes">
              @for (s of sorts; track s[0]) { <option [value]="s[0]">{{ s[1] }}</option> }
            </select>
          </div>
        </div>

        <nav class="nx-segment views" aria-label="Note lists">
          @for (v of viewKeys; track v) {
            <button type="button" [class.active]="view() === v" [attr.aria-current]="view() === v ? 'page' : null" (click)="view.set(v)">
              <ion-icon [name]="views[v].icon" aria-hidden="true"></ion-icon>{{ v === 'all' ? 'All' : views[v].label }}<span class="n">{{ svc.counts()[v] }}</span>
            </button>
          }
        </nav>

        @if (hasFilters() && view() !== 'trash') {
          <div class="filters" aria-label="Quick filters">
            @for (f of svc.folders(); track f.id) {
              <button type="button" class="chip" [class.on]="folderId() === f.id" (click)="folderId.set(folderId() === f.id ? null : f.id)" [attr.aria-pressed]="folderId() === f.id">
                <ion-icon name="folder-outline" [style.color]="'var(--nx-tile-' + f.color + ')'"></ion-icon>{{ f.name }}</button>
            }
            @for (c of svc.categories(); track c.id) {
              <button type="button" class="chip" [class.on]="categoryId() === c.id" (click)="categoryId.set(categoryId() === c.id ? null : c.id)" [attr.aria-pressed]="categoryId() === c.id">
                <ion-icon name="pricetag-outline" [style.color]="'var(--nx-tile-' + c.color + ')'"></ion-icon>{{ c.name }}</button>
            }
            @for (t of svc.tags().slice(0, 15); track t.tag) {
              <button type="button" class="chip" [class.on]="tag() === t.tag" (click)="tag.set(tag() === t.tag ? null : t.tag)" [attr.aria-pressed]="tag() === t.tag">#{{ t.tag }}</button>
            }
            @for (c of usedColors(); track c) {
              <button type="button" class="chip dot" [class.on]="color() === c" (click)="color.set(color() === c ? null : c)" [attr.aria-pressed]="color() === c" [attr.aria-label]="'Colour ' + colorLabel(c)">
                <i [style.background]="bg(c)" [style.border-color]="accent(c)"></i></button>
            }
          </div>
        }

        @if (!filtering() && view() === 'all' && svc.recent().length > 1) {
          <div class="nx-section-head"><h2>Recently viewed</h2></div>
          <div class="recent">
            @for (n of svc.recent(); track n.id) {
              <a class="rc" [routerLink]="['/notes', n.id]" [style.background]="bg(n.color)"><ion-icon name="time-outline"></ion-icon><span>{{ titleOf(n) }}</span></a>
            }
          </div>
        }

        <div class="nx-section-head">
          <h2>{{ heading() }}</h2>
          @if (filtering()) {
            <button class="link" type="button" (click)="clear()">Clear filters</button>
          } @else {
            <span class="nx-muted small" aria-live="polite">{{ list().length }} {{ list().length === 1 ? 'note' : 'notes' }}</span>
          }
        </div>
        @if (filtering()) { <p class="nx-muted small found" aria-live="polite">{{ list().length }} of {{ svc.counts()[view()] }} shown</p> }

        @if (view() === 'trash' && svc.counts().trash) {
          <div class="nx-banner trash">
            <ion-icon name="information-circle-outline" aria-hidden="true"></ion-icon>
            <span>Notes in Trash are deleted for good after {{ trashDays }} days.</span>
            @if (confirmEmpty()) {
              <span class="confirm" role="alertdialog">Delete all {{ svc.counts().trash }}?
                <button type="button" class="danger" (click)="emptyTrash()" [disabled]="busy()">{{ busy() ? 'Deleting…' : 'Delete' }}</button>
                <button type="button" (click)="confirmEmpty.set(false)">Cancel</button></span>
            } @else {
              <button type="button" class="danger" (click)="confirmEmpty.set(true)">Empty Trash</button>
            }
          </div>
        }

        @if (svc.loading()) {
          <nx-skeleton-list [count]="5" />
        } @else {
          <div class="notes" [class.grid]="grid()">
            @for (n of list(); track n.id) {
              <nx-note-card [note]="n" [compact]="!grid()" (menu)="menuFor.set($event.id)" />
            } @empty {
              @if (filtering()) {
                <nx-empty-state icon="search-outline" title="No matching notes" text="Try another word or clear the filters." />
              } @else {
                <nx-empty-state [icon]="views[view()].icon" [title]="views[view()].empty" [text]="views[view()].emptyText">
                  @if (view() === 'all') { <a class="nx-btn sm" routerLink="/notes/new"><ion-icon name="add"></ion-icon> New note</a> }
                </nx-empty-state>
              }
            }
          </div>
        }
      </main>

      @if (view() !== 'trash') {
        @if (voiceOk) {
          <a slot="fixed" class="fab voice" [routerLink]="['/notes/new']" [queryParams]="voiceParams()" aria-label="New voice note"><ion-icon name="mic-outline"></ion-icon></a>
        }
        <a slot="fixed" class="fab" [routerLink]="['/notes/new']" [queryParams]="newParams()" aria-label="New note"><ion-icon name="add"></ion-icon></a>
      }
      @if (menuNote(); as n) {
        <nx-note-sheet slot="fixed" [note]="n" (closed)="menuFor.set(null)" (duplicated)="open($event)" />
      }
    </ion-content>
  `,
  styles: `
    .search { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
    .search .q { position: relative; }
    .search .q ion-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); font-size: 17px; pointer-events: none; }
    .search .q input { padding: 10px 12px 10px 36px; font-size: 14px; }
    .search .s select { padding: 10px 8px; font-size: 13px; max-width: 150px; }
    .views button { display: inline-flex; align-items: center; gap: 6px; flex: none; padding: 8px 14px; font-size: 13.5px; }
    .views button ion-icon { font-size: 15px; }
    .views .n { font-size: 11.5px; min-width: 20px; padding: 1px 6px; border-radius: 999px; background: var(--nx-surface); color: var(--nx-muted); }
    .views button.active .n { background: rgba(255, 255, 255, .25); color: inherit; }
    .filters, .recent { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
    .filters::-webkit-scrollbar, .recent::-webkit-scrollbar { display: none; }
    .chip { flex: none; display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chip.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .chip.dot { padding: 6px 8px; }
    .chip.dot i { width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid; display: block; }
    .rc { flex: none; display: inline-flex; align-items: center; gap: 6px; max-width: 190px; padding: 8px 12px; border-radius: 14px; border: 1px solid var(--nx-line); color: var(--nx-ink); text-decoration: none; font-size: 13px; }
    .rc ion-icon { color: var(--nx-primary); flex: none; }
    .rc span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .small { font-size: 12px; }
    .found { margin: -6px 0 0; }
    .link { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .notes { display: flex; flex-direction: column; }
    .notes.grid { display: block; columns: 2; column-gap: 10px; }
    @media (min-width: 720px) { .notes.grid { columns: 3; } }
    @media (max-width: 330px) { .notes.grid { columns: 1; } }
    .notes nx-empty-state { column-span: all; }
    .trash { flex-wrap: wrap; align-items: center; }
    .trash span { flex: 1; min-width: 180px; }
    .trash button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .trash .danger { color: var(--nx-danger); border-color: var(--nx-danger); }
    .trash .confirm { display: inline-flex; gap: 6px; align-items: center; flex: none; min-width: 0; font-size: 13px; }
    .fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 28px; box-shadow: var(--nx-shadow-hero); text-decoration: none; }
    .fab:active { transform: scale(.96); }
    .fab.voice { right: 25px; bottom: calc(92px + env(safe-area-inset-bottom, 0px)); width: 44px; height: 44px; border-radius: 14px; font-size: 21px; background: var(--nx-surface); color: var(--nx-primary); border: 1px solid var(--nx-line); box-shadow: var(--nx-shadow-card); }
    main { padding-bottom: 150px; }
    .nx-icon-btn { position: relative; }
  `,
})
export class NotesPage implements OnInit {
  readonly svc = inject(NotesService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly views = NOTE_VIEWS;
  readonly viewKeys = VIEW_KEYS;
  readonly sorts = Object.entries(NOTE_SORTS) as Array<[NoteSort, string]>;
  readonly trashDays = NOTE_TRASH_DAYS;

  readonly view = signal<NoteViewKey>('all');
  readonly query = signal('');
  readonly sort = signal<NoteSort>((localStorage.getItem('nx.notes.sort') as NoteSort) in NOTE_SORTS ? (localStorage.getItem('nx.notes.sort') as NoteSort) : 'edited');
  readonly grid = signal(localStorage.getItem('nx.notes.layout') !== 'list');
  readonly folderId = signal<string | null>(null);
  readonly categoryId = signal<string | null>(null);
  readonly tag = signal<string | null>(null);
  readonly color = signal<NoteColor | null>(null);
  readonly menuFor = signal<string | null>(null);
  readonly confirmEmpty = signal(false);
  readonly busy = signal(false);

  /** The note whose ⋮ menu is open (live, so the sheet shows changes straight away). */
  readonly menuNote = computed(() => (this.menuFor() ? (this.svc.byId(this.menuFor()!) ?? null) : null));
  readonly filtering = computed(() => !!this.query().trim() || !!this.folderId() || !!this.categoryId() || !!this.tag() || !!this.color());
  readonly hasFilters = computed(() => !!(this.svc.folders().length || this.svc.categories().length || this.svc.tags().length || this.usedColors().length));
  readonly usedColors = computed(() => NOTE_COLORS.map((c) => c.key).filter((k) => k !== 'default' && this.svc.notes().some((n) => n.color === k && !n.trashed_at)));
  readonly list = computed(() =>
    this.svc.list({ view: this.view(), query: this.query(), folderId: this.folderId(), categoryId: this.categoryId(), tag: this.tag(), color: this.color() }, this.sort()),
  );
  readonly heading = computed(() => {
    const f = this.svc.folder(this.folderId() ?? this.categoryId());
    if (f) return f.name;
    if (this.tag()) return `#${this.tag()}`;
    return this.view() === 'all' ? 'All notes' : NOTE_VIEWS[this.view()].label;
  });
  /** A new note starts in the folder / category / tag being looked at. */
  readonly voiceOk = voiceSupported();
  readonly voiceParams = computed(() => ({ ...this.newParams(), voice: 1 }));
  readonly newParams = computed(() => ({ folder: this.folderId() ?? undefined, category: this.categoryId() ?? undefined, tag: this.tag() ?? undefined }));

  constructor() {
    // A filter whose folder was deleted would hide everything: drop it.
    effect(() => {
      if (this.folderId() && !this.svc.folder(this.folderId())) this.folderId.set(null);
      if (this.categoryId() && !this.svc.folder(this.categoryId())) this.categoryId.set(null);
    });
  }

  ngOnInit(): void {
    const v = this.route.snapshot.data['view'] as NoteViewKey | undefined;
    if (v && VIEW_KEYS.includes(v)) this.view.set(v);
    const q = this.route.snapshot.queryParamMap;
    if (q.get('folder')) this.folderId.set(q.get('folder'));
    if (q.get('category')) this.categoryId.set(q.get('category'));
    if (q.get('tag')) this.tag.set(q.get('tag'));
    void this.load();
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  load(force = false) {
    return this.svc.load(force);
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }

  setSort(s: NoteSort): void {
    this.sort.set(s);
    localStorage.setItem('nx.notes.sort', s);
  }

  toggleLayout(): void {
    this.grid.set(!this.grid());
    localStorage.setItem('nx.notes.layout', this.grid() ? 'grid' : 'list');
  }

  clear(): void {
    this.query.set('');
    this.folderId.set(null);
    this.categoryId.set(null);
    this.tag.set(null);
    this.color.set(null);
  }

  open(n: Note): void {
    void this.router.navigate(['/notes', n.id]);
  }

  titleOf(n: Note): string {
    return displayTitle(n);
  }

  bg(c: NoteColor): string {
    return noteBg(c);
  }

  accent(c: NoteColor): string {
    return noteAccent(c);
  }

  colorLabel(c: NoteColor): string {
    return NOTE_COLORS.find((x) => x.key === c)?.label ?? c;
  }

  async emptyTrash(): Promise<void> {
    this.busy.set(true);
    try {
      const n = await this.svc.emptyTrash();
      await this.toast.show(`${n} ${n === 1 ? 'note' : 'notes'} deleted for good`, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
      this.confirmEmpty.set(false);
    }
  }
}
