import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { shortDate } from '../../../shared/domain/dates';
import {
  applyLinkFilters,
  expiryInfo,
  isLinkSource,
  LINK_SORTS,
  LINK_SOURCE_KEYS,
  LINK_SOURCES,
  LinkFilters,
  LinkSort,
  NO_LINK_FILTERS,
  sortLinks,
} from '../../../shared/domain/smart-links';
import { SmartLink, SmartLinkSource } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { LinkCardComponent } from '../components/link-card.component';
import { LinkSheetComponent } from '../components/link-sheet.component';
import { QuickAddSheetComponent } from '../components/quick-add-sheet.component';
import { SmartLinksService } from '../smart-links.service';

type Special = 'all' | 'favorites' | 'important' | 'pinned' | 'recent' | 'expiring';
type View = Special | SmartLinkSource;

const SPECIAL: Record<Exclude<Special, 'all'>, { label: string; icon: string; empty: string; text: string }> = {
  favorites: { label: 'Favorites', icon: 'star-outline', empty: 'No favorites yet', text: 'Tap the star on any saved item to keep it here.' },
  important: { label: 'Important', icon: 'alert-circle-outline', empty: 'Nothing marked important', text: 'Mark an item Important from its ⋮ menu.' },
  pinned: { label: 'Pinned', icon: 'pin-outline', empty: 'No pinned items', text: 'Pinned items stay at the top of every list.' },
  recent: { label: 'Recently opened', icon: 'time-outline', empty: 'Nothing opened yet', text: 'Items you open show up here.' },
  expiring: { label: 'Expiring', icon: 'hourglass-outline', empty: 'No expiry dates', text: 'Add an expiry date to a policy, licence or subscription to get reminders.' },
};

const VIEWS: View[] = ['all', ...LINK_SOURCE_KEYS, 'favorites', 'important', 'pinned', 'recent', 'expiring'];

/**
 * Smart Links home: search, sort and filters over every saved item, sections by source and by
 * status (favorites, important, pinned, recently opened, expiring), list or grid, Quick Add.
 */
@Component({
  selector: 'nx-links',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, LinkCardComponent, LinkSheetComponent, QuickAddSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header [title]="view() === 'all' ? 'Smart Links' : labelOf(view())" [fallback]="'/tabs/home'">
        <a class="nx-icon-btn" routerLink="/links/quick-access" aria-label="My Quick Access on Home"><ion-icon name="home-outline"></ion-icon></a>
        <a class="nx-icon-btn" routerLink="/links/categories" aria-label="Categories"><ion-icon name="pricetags-outline"></ion-icon></a>
        <button class="nx-icon-btn" type="button" (click)="toggleLayout()" [attr.aria-label]="grid() ? 'Show as list' : 'Show as grid'"><ion-icon [name]="grid() ? 'list-outline' : 'grid-outline'"></ion-icon></button>
      </nx-back-header>

      <main class="nx-page">
        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load(true)">Retry</button></nx-error-state>
        }

        <div class="search">
          <div class="nx-field q">
            <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
            <input type="search" placeholder="Search title, tags, sender, website…" [value]="filters().query" (input)="set('query', $any($event.target).value)" aria-label="Search saved items" />
          </div>
          <button class="nx-icon-btn filt" type="button" [class.on]="showFilters() || extraFilters()" (click)="showFilters.set(!showFilters())" [attr.aria-expanded]="showFilters()" aria-label="Filters"><ion-icon name="options-outline"></ion-icon></button>
        </div>

        @if (showFilters()) {
          <section class="nx-card filters" aria-label="Filters">
            <div class="nx-grid-2">
              <label class="nx-field"><span class="lbl">Category</span>
                <select [value]="filters().categoryId" (change)="set('categoryId', $any($event.target).value)">
                  <option value="all">All categories</option>
                  @for (c of svc.categories(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }
                </select></label>
              <label class="nx-field"><span class="lbl">Sort</span>
                <select [value]="sort()" (change)="setSort($any($event.target).value)">
                  @for (s of sorts; track s[0]) { <option [value]="s[0]">{{ s[1] }}</option> }
                </select></label>
              <label class="nx-field"><span class="lbl">Added</span>
                <select [value]="filters().addedWithinDays ?? ''" (change)="set('addedWithinDays', $any($event.target).value ? +$any($event.target).value : null)">
                  <option value="">Any time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="365">Last year</option>
                </select></label>
              <label class="nx-field"><span class="lbl">Source</span>
                <select [value]="filters().source" (change)="set('source', $any($event.target).value)">
                  <option value="all">All sources</option>
                  @for (k of sourceKeys; track k) { <option [value]="k">{{ sources[k].label }}</option> }
                </select></label>
            </div>
            <div class="checks">
              <label><input type="checkbox" [checked]="filters().favorite" (change)="set('favorite', $any($event.target).checked)" /> Favorites</label>
              <label><input type="checkbox" [checked]="filters().important" (change)="set('important', $any($event.target).checked)" /> Important</label>
              <label><input type="checkbox" [checked]="filters().pinned" (change)="set('pinned', $any($event.target).checked)" /> Pinned</label>
              <label><input type="checkbox" [checked]="filters().accessed" (change)="set('accessed', $any($event.target).checked)" /> Opened before</label>
            </div>
            @if (extraFilters()) { <button class="link" type="button" (click)="clearFilters()">Clear filters</button> }
          </section>
        }

        <nav class="views" aria-label="Sections">
          @for (v of views; track v) {
            <button type="button" class="chip" [class.on]="view() === v" [attr.aria-current]="view() === v ? 'page' : null" (click)="setView(v)">
              <ion-icon [name]="iconOf(v)" aria-hidden="true"></ion-icon>{{ v === 'all' ? 'All' : labelOf(v) }}<span class="n">{{ countOf(v) }}</span>
            </button>
          }
        </nav>

        @if (view() === 'all' && !filtering() && svc.links().length) {
          <div class="tiles" aria-label="Saved items by source">
            @for (k of sourceKeys; track k) {
              <button type="button" class="tile nx-card" (click)="setView(k)">
                <span [class]="'nx-tile ' + sources[k].color" aria-hidden="true"><ion-icon [name]="sources[k].icon"></ion-icon></span>
                <b>{{ svc.counts()[k] }}</b><small>{{ sources[k].plural }}</small>
              </button>
            }
          </div>

          @if (soonExpiring().length) {
            <div class="nx-section-head"><h2>Expiring soon</h2><button class="link" type="button" (click)="setView('expiring')">See all</button></div>
            <div class="strip">
              @for (l of soonExpiring(); track l.id) {
                <a class="rc warn" [routerLink]="['/links', l.id]"><ion-icon name="hourglass-outline"></ion-icon><span><b>{{ l.title }}</b><small>{{ expiryLabel(l) }}</small></span></a>
              }
            </div>
          }
          @if (svc.recent().length) {
            <div class="nx-section-head"><h2>Recently opened</h2><button class="link" type="button" (click)="setView('recent')">See all</button></div>
            <div class="strip">
              @for (l of svc.recent().slice(0, 8); track l.id) {
                <button type="button" class="rc" (click)="open(l)"><ion-icon [name]="sources[l.source_type].icon"></ion-icon><span><b>{{ l.title }}</b><small>{{ when(l.last_accessed_at!) }}</small></span></button>
              }
            </div>
          }
        }

        <div class="nx-section-head">
          <h2>{{ heading() }}</h2>
          @if (view() === 'recent' && svc.recent().length) {
            @if (confirmClear()) {
              <span class="confirm" role="alertdialog">Clear history?
                <button type="button" class="danger" (click)="clearHistory()">Clear</button>
                <button type="button" (click)="confirmClear.set(false)">Cancel</button></span>
            } @else {
              <button class="link" type="button" (click)="confirmClear.set(true)">Clear history</button>
            }
          } @else {
            <span class="nx-muted small" aria-live="polite">{{ list().length }} {{ list().length === 1 ? 'item' : 'items' }}</span>
          }
        </div>

        @if (svc.loading()) {
          <nx-skeleton-list [count]="5" />
        } @else {
          <div class="items" [class.grid]="grid()">
            @for (l of list(); track l.id) {
              <div class="item">
                <nx-link-card [link]="l" [grid]="grid()" (opened)="open($event)" (menu)="menuFor.set($event.id)" />
                @if (view() === 'recent') { <p class="meta">Opened {{ when(l.last_accessed_at!) }} · {{ l.access_count }} time{{ l.access_count === 1 ? '' : 's' }}</p> }
              </div>
            } @empty {
              @if (filtering()) {
                <nx-empty-state icon="search-outline" title="Nothing matches" text="Try another word or clear the filters." />
              } @else if (view() === 'all') {
                <nx-empty-state icon="bookmarks-outline" title="Nothing saved yet" text="Save Drive files, important emails and messages, websites and documents here, and open them in one tap.">
                  <button class="nx-btn sm" type="button" (click)="adding.set(true)"><ion-icon name="add"></ion-icon> Quick add</button>
                </nx-empty-state>
              } @else {
                <nx-empty-state [icon]="iconOf(view())" [title]="emptyOf(view())" [text]="emptyTextOf(view())">
                  @if (isSource(view())) { <a class="nx-btn sm" routerLink="/links/new" [queryParams]="{ source: view() }"><ion-icon name="add"></ion-icon> Add</a> }
                </nx-empty-state>
              }
            }
          </div>
        }
      </main>

      <button slot="fixed" class="fab" type="button" (click)="adding.set(true)" aria-label="Quick add"><ion-icon name="add"></ion-icon></button>
      @if (adding()) { <nx-quick-add-sheet slot="fixed" (closed)="adding.set(false)" /> }
      @if (menuLink(); as l) { <nx-link-sheet slot="fixed" [link]="l" (closed)="menuFor.set(null)" /> }
    </ion-content>
  `,
  styles: `
    .search { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; }
    .search .q { position: relative; }
    .search .q ion-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); font-size: 17px; pointer-events: none; }
    .search .q input { padding: 10px 12px 10px 36px; font-size: 14px; }
    .filt.on { color: var(--nx-primary); background: var(--nx-primary-soft); }
    .filters { display: flex; flex-direction: column; gap: 10px; }
    .filters select { padding: 9px 10px; font-size: 13.5px; }
    .lbl { font-size: 12px; font-weight: 600; color: var(--nx-muted); }
    .checks { display: flex; flex-wrap: wrap; gap: 8px 16px; font-size: 13.5px; }
    .checks label { display: inline-flex; gap: 6px; align-items: center; }
    .views, .strip { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
    .views::-webkit-scrollbar, .strip::-webkit-scrollbar { display: none; }
    .chip { flex: none; display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .chip.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .chip .n { font-size: 11px; min-width: 18px; padding: 0 5px; border-radius: 999px; background: var(--nx-surface-2); color: var(--nx-muted); text-align: center; }
    .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .tile { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px; border: 0; text-align: left; font: inherit; color: inherit; cursor: pointer; min-width: 0; }
    .tile b { font-size: 18px; }
    .tile small { font-size: 11.5px; color: var(--nx-muted); line-height: 1.25; }
    .rc { flex: none; display: inline-flex; align-items: center; gap: 8px; max-width: 220px; padding: 8px 12px; border-radius: 14px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); text-decoration: none; font: inherit; cursor: pointer; text-align: left; }
    .rc ion-icon { color: var(--nx-primary); flex: none; font-size: 18px; }
    .rc.warn ion-icon { color: var(--nx-tile-amber); }
    .rc span { display: flex; flex-direction: column; min-width: 0; }
    .rc b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rc small { font-size: 11.5px; color: var(--nx-muted); }
    .small { font-size: 12px; }
    .link { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; align-self: flex-start; }
    .confirm { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; }
    .confirm button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 4px 10px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .confirm .danger { color: var(--nx-danger); border-color: var(--nx-danger); }
    .items { display: flex; flex-direction: column; gap: 8px; }
    .items.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    @media (min-width: 720px) { .items.grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
    .items.grid nx-empty-state { grid-column: 1 / -1; }
    .meta { margin: 4px 0 0 12px; font-size: 11.5px; color: var(--nx-muted); }
    .fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; border: 0; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 28px; box-shadow: var(--nx-shadow-hero); cursor: pointer; }
    .fab:active { transform: scale(.96); }
    main { padding-bottom: 110px; }
  `,
})
export class LinksPage implements OnInit {
  readonly svc = inject(SmartLinksService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly views = VIEWS;
  readonly sources = LINK_SOURCES;
  readonly sourceKeys = LINK_SOURCE_KEYS;
  readonly sorts = Object.entries(LINK_SORTS) as Array<[LinkSort, string]>;

  readonly view = signal<View>('all');
  readonly filters = signal<LinkFilters>(NO_LINK_FILTERS);
  readonly sort = signal<LinkSort>((localStorage.getItem('nx.links.sort') as LinkSort) in LINK_SORTS ? (localStorage.getItem('nx.links.sort') as LinkSort) : 'added');
  readonly grid = signal(localStorage.getItem('nx.links.layout') === 'grid');
  readonly showFilters = signal(false);
  readonly adding = signal(false);
  readonly menuFor = signal<string | null>(null);
  readonly confirmClear = signal(false);

  readonly menuLink = computed(() => (this.menuFor() ? (this.svc.link(this.menuFor()!) ?? null) : null));
  readonly extraFilters = computed(() => {
    const f = this.filters();
    return f.source !== 'all' || f.categoryId !== 'all' || f.favorite || f.important || f.pinned || f.accessed || f.addedWithinDays !== null;
  });
  readonly filtering = computed(() => this.extraFilters() || !!this.filters().query.trim());

  /** Items of the current section, filtered, then sorted (pinned first). */
  readonly list = computed<SmartLink[]>(() => {
    const v = this.view();
    let base = this.svc.links();
    if (isLinkSource(v)) base = base.filter((l) => l.source_type === v);
    else if (v === 'favorites') base = base.filter((l) => l.is_favorite);
    else if (v === 'important') base = base.filter((l) => l.is_important);
    else if (v === 'pinned') base = base.filter((l) => l.is_pinned);
    else if (v === 'recent') base = this.svc.recent();
    else if (v === 'expiring') base = this.svc.expiring();
    const filtered = applyLinkFilters(base, this.filters(), this.svc.textOf);
    // Recently opened and Expiring keep their own order.
    return v === 'recent' || v === 'expiring' ? filtered : sortLinks(filtered, this.sort());
  });

  /** Expired or expiring within 30 days. */
  readonly soonExpiring = computed(() => this.svc.expiring().filter((l) => (expiryInfo(l)?.days ?? 99) <= 30).slice(0, 8));

  readonly heading = computed(() => {
    if (this.filtering()) return 'Results';
    const v = this.view();
    return v === 'all' ? 'All saved items' : this.labelOf(v);
  });

  ngOnInit(): void {
    const v = this.route.snapshot.queryParamMap.get('view') as View | null;
    if (v && VIEWS.includes(v)) this.view.set(v);
    const q = this.route.snapshot.queryParamMap.get('q');
    if (q) this.set('query', q.slice(0, 100));
    void this.svc.load();
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }

  setView(v: View): void {
    this.view.set(v);
    this.confirmClear.set(false);
    void this.router.navigate([], { queryParams: { view: v === 'all' ? null : v }, replaceUrl: true });
  }

  set<K extends keyof LinkFilters>(key: K, value: LinkFilters[K]): void {
    this.filters.update((f) => ({ ...f, [key]: value }));
  }

  clearFilters(): void {
    this.filters.update((f) => ({ ...NO_LINK_FILTERS, query: f.query }));
  }

  setSort(s: LinkSort): void {
    this.sort.set(s);
    localStorage.setItem('nx.links.sort', s);
  }

  toggleLayout(): void {
    this.grid.update((g) => !g);
    localStorage.setItem('nx.links.layout', this.grid() ? 'grid' : 'list');
  }

  async open(l: SmartLink): Promise<void> {
    if (!(await this.svc.open(l))) await this.router.navigate(['/links', l.id]);
  }

  async clearHistory(): Promise<void> {
    try {
      const n = await this.svc.clearHistory();
      this.confirmClear.set(false);
      await this.toast.show(n ? 'History cleared. Your saved items are kept.' : 'Nothing to clear', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  isSource(v: View): v is SmartLinkSource {
    return isLinkSource(v);
  }
  labelOf(v: View): string {
    return isLinkSource(v) ? LINK_SOURCES[v].plural : v === 'all' ? 'All' : SPECIAL[v].label;
  }
  iconOf(v: View): string {
    return isLinkSource(v) ? LINK_SOURCES[v].icon : v === 'all' ? 'apps-outline' : SPECIAL[v].icon;
  }
  emptyOf(v: View): string {
    return isLinkSource(v) ? `No ${LINK_SOURCES[v].plural.toLowerCase()} yet` : v === 'all' ? '' : SPECIAL[v].empty;
  }
  emptyTextOf(v: View): string {
    return isLinkSource(v) ? LINK_SOURCES[v].hint : v === 'all' ? '' : SPECIAL[v].text;
  }
  countOf(v: View): number {
    const c = this.svc.counts();
    return v === 'all' ? c.all : c[v];
  }
  expiryLabel(l: SmartLink): string {
    return expiryInfo(l)?.label ?? '';
  }
  when(iso: string): string {
    return shortDate(iso);
  }
}
