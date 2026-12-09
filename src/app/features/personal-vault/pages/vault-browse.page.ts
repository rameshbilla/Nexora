import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { CATEGORY_KEYS, ENTITY_TYPES, EXPIRY_LABEL, ExpiryState, NO_VAULT_FILTERS, PROVIDERS, VAULT_CATEGORIES, VaultFilters } from '../../../shared/domain/personal-vault';
import { VaultCategoryKey, VaultProvider } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { VaultDocRowComponent } from '../components/vault-doc-row.component';
import { VaultService } from '../vault.service';

/** All documents, or one category / folder, with search, filters and sorting. */
@Component({
  selector: 'nx-vault-browse',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, VaultDocRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="title()" fallback="/vault">
        <a class="nx-icon-btn add" routerLink="/vault/doc/new" [queryParams]="newParams()" aria-label="Add document"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        <div class="search">
          <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
          <input type="search" placeholder="Title, holder, number, authority, vehicle, institution…" [value]="f().query" (input)="set({ query: $any($event.target).value })" aria-label="Search documents" />
          <button type="button" class="fbtn" [class.on]="showFilters() || active()" (click)="showFilters.set(!showFilters())" [attr.aria-expanded]="showFilters()" aria-label="Filters"><ion-icon name="options-outline"></ion-icon></button>
        </div>

        @if (showFilters()) {
          <section class="nx-card filters" aria-label="Filters">
            <label>Category<select [value]="f().category" (change)="set({ category: $any($event.target).value })">
              <option value="all">All</option>
              @for (k of keys; track k) { <option [value]="k">{{ cats[k].label }}</option> }
              @for (c of svc.categories(); track c.id) { <option [value]="'custom:' + c.id">{{ c.name }}</option> }
            </select></label>
            <label>Person<select [value]="f().personId" (change)="set({ personId: $any($event.target).value })">
              <option value="all">Everyone</option>
              @for (p of svc.persons(); track p.id) { <option [value]="p.id">{{ p.display_name }}</option> }
            </select></label>
            <label>Expiry<select [value]="f().expiry" (change)="set({ expiry: $any($event.target).value })">
              <option value="all">Any</option>
              @for (e of expiries; track e[0]) { <option [value]="e[0]">{{ e[1] }}</option> }
            </select></label>
            <label>File in<select [value]="f().provider" (change)="set({ provider: $any($event.target).value })">
              <option value="all">Anywhere</option>
              @for (p of providers; track p[0]) { <option [value]="p[0]">{{ p[1].label }}</option> }
              <option value="none">No file linked</option>
            </select></label>
            @if (svc.tags().length) {
              <label>Tag<select [value]="f().tagId" (change)="set({ tagId: $any($event.target).value })">
                <option value="all">Any</option>
                @for (t of svc.tags(); track t.id) { <option [value]="t.id">{{ t.name }}</option> }
              </select></label>
            }
            <label>Sort<select [value]="f().sort" (change)="set({ sort: $any($event.target).value })">
              <option value="recent">Recently added</option><option value="accessed">Recently opened</option><option value="expiry">Expiry date</option><option value="title">Name</option>
            </select></label>
            <label class="chk"><input type="checkbox" [checked]="f().favourites" (change)="set({ favourites: $any($event.target).checked })" /> Favourites &amp; important only</label>
            @if (active()) { <button class="nx-btn sm outline" type="button" (click)="reset()">Clear filters</button> }
          </section>
        }

        @if (entityType(); as et) {
          <div class="nx-section-head"><h2>{{ entityMeta(et).plural }}</h2><a [routerLink]="['/vault/group/new']" [queryParams]="{ type: et }">+ Add</a></div>
          <div class="groups">
            @for (g of svc.entitiesOf(et); track g.id) {
              <a class="nx-card grp" [routerLink]="['/vault/group', g.id]">
                <ion-icon [name]="entityMeta(et).icon"></ion-icon>
                <span><b>{{ g.title }}</b><small>{{ svc.docsOfEntity(g.id).length }} document{{ svc.docsOfEntity(g.id).length === 1 ? '' : 's' }}</small></span>
              </a>
            } @empty {
              <p class="nx-muted small">Add a {{ entityMeta(et).label.toLowerCase() }} to keep all its documents together.</p>
            }
          </div>
          <div class="nx-section-head"><h2>Documents</h2></div>
        }

        <div class="nx-list">
          @for (d of list(); track d.id) {
            <nx-vault-doc-row [doc]="d" />
          } @empty {
            @if (active() || f().query) {
              <nx-empty-state icon="search-outline" title="No matching documents" text="Try another word or clear the filters." />
            } @else {
              <nx-empty-state icon="document-lock-outline" title="Nothing here yet" text="Add a document: pick it from your phone or Drive, or just note its details.">
                <a class="nx-btn sm" routerLink="/vault/doc/new" [queryParams]="newParams()"><ion-icon name="add"></ion-icon> Add document</a>
              </nx-empty-state>
            }
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .add { background: var(--nx-primary); color: var(--nx-primary-contrast); }
    .search { display: flex; align-items: center; gap: 8px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); border-radius: 14px; padding: 0 6px 0 12px; }
    .search > ion-icon { color: var(--nx-muted); font-size: 18px; }
    .search input { flex: 1; border: 0; background: none; padding: 12px 0; font: 400 15px var(--nx-font-body); color: var(--nx-ink); outline: none; min-width: 0; }
    .fbtn { border: 0; background: none; color: var(--nx-muted); width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; font-size: 19px; cursor: pointer; }
    .fbtn.on { color: var(--nx-primary); background: var(--nx-primary-soft); }
    .filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .filters label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: var(--nx-muted); }
    .filters select { border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px; font: 400 13.5px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); }
    .filters .chk { flex-direction: row; align-items: center; gap: 8px; font-size: 13px; color: var(--nx-ink); font-weight: 500; }
    .groups { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .grp { display: flex; gap: 10px; align-items: center; text-decoration: none; color: inherit; padding: 12px; min-width: 0; }
    .grp ion-icon { font-size: 22px; color: var(--nx-primary); flex: none; }
    .grp span { display: flex; flex-direction: column; min-width: 0; }
    .grp b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .grp small { font-size: 11.5px; color: var(--nx-muted); }
    .small { font-size: 12.5px; grid-column: 1 / -1; }
  `,
})
export class VaultBrowsePage implements OnInit {
  readonly svc = inject(VaultService);
  private readonly route = inject(ActivatedRoute);
  readonly keys = CATEGORY_KEYS;
  readonly cats = VAULT_CATEGORIES;
  readonly expiries = Object.entries(EXPIRY_LABEL) as Array<[ExpiryState, string]>;
  readonly providers = Object.entries(PROVIDERS) as Array<[VaultProvider, (typeof PROVIDERS)[VaultProvider]]>;
  readonly f = signal<VaultFilters>({ ...NO_VAULT_FILTERS });
  readonly showFilters = signal(false);
  readonly list = computed(() => this.svc.filtered(this.f()));
  readonly active = computed(() => {
    const f = this.f();
    return f.personId !== 'all' || f.provider !== 'all' || f.expiry !== 'all' || f.tagId !== 'all' || f.favourites || f.sort !== 'recent';
  });
  readonly title = computed(() => {
    const c = this.f().category;
    if (c === 'all') return this.f().favourites ? 'Favourites & important' : 'All documents';
    if (c.startsWith('custom:')) return this.svc.categories().find((x) => x.id === c.slice(7))?.name ?? 'Folder';
    return `${VAULT_CATEGORIES[c as VaultCategoryKey].label} documents`;
  });
  readonly entityType = computed(() => {
    const c = this.f().category;
    return c !== 'all' && !c.startsWith('custom:') ? (VAULT_CATEGORIES[c as VaultCategoryKey].entity ?? null) : null;
  });
  readonly newParams = computed(() => {
    const c = this.f().category;
    return c === 'all' ? {} : c.startsWith('custom:') ? { category: 'other', folder: c.slice(7) } : { category: c };
  });

  ngOnInit(): void {
    void this.svc.load();
    const q = this.route.snapshot.queryParamMap;
    const cat = q.get('category') ?? 'all';
    this.f.set({
      ...NO_VAULT_FILTERS,
      query: q.get('q') ?? '',
      category: (cat === 'all' || cat.startsWith('custom:') || cat in VAULT_CATEGORIES ? cat : 'all') as VaultFilters['category'],
      personId: q.get('person') ?? 'all',
      expiry: (q.get('expiry') as VaultFilters['expiry']) ?? 'all',
      provider: (q.get('provider') as VaultFilters['provider']) ?? 'all',
      tagId: q.get('tag') ?? 'all',
      favourites: q.get('favourites') === '1',
      sort: q.get('expiry') ? 'expiry' : 'recent',
    });
  }

  set(patch: Partial<VaultFilters>): void {
    this.f.set({ ...this.f(), ...patch });
  }

  reset(): void {
    this.f.set({ ...NO_VAULT_FILTERS, category: this.f().category, query: this.f().query });
  }

  entityMeta(t: keyof typeof ENTITY_TYPES) {
    return ENTITY_TYPES[t];
  }
}
