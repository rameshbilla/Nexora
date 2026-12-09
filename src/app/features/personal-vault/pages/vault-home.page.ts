import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { daysBetween, fromIsoDate } from '../../../shared/domain/dates';
import { CATEGORY_KEYS, expiryText, VAULT_CATEGORIES } from '../../../shared/domain/personal-vault';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { LongDatePipe } from '../../../shared/ui/pipes';
import { VaultDocRowComponent } from '../components/vault-doc-row.component';
import { VaultService } from '../vault.service';

/** Personal Vault dashboard: categories, what expires soon, what needs fixing, recent and favourite documents. */
@Component({
  selector: 'nx-vault-home',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, ErrorStateComponent, SkeletonListComponent, LongDatePipe, VaultDocRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Personal Vault" fallback="/tabs/profile">
        <a class="nx-icon-btn fav" [routerLink]="['/vault/browse']" [queryParams]="{ favourites: 1 }" [attr.aria-label]="'Favourites and important, ' + svc.important().length">
          <ion-icon [name]="svc.important().length ? 'star' : 'star-outline'"></ion-icon>
          @if (svc.important().length) { <span class="badge">{{ svc.important().length }}</span> }
        </a>
        <a class="nx-icon-btn" routerLink="/vault/settings" aria-label="Vault settings"><ion-icon name="settings-outline"></ion-icon></a>
        <a class="nx-icon-btn add" routerLink="/vault/doc/new" aria-label="Add document"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load(true)">Retry</button></nx-error-state>
        }

        <form class="search" (submit)="$event.preventDefault(); search(q.value)" role="search">
          <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
          <input #q type="search" placeholder="Search documents, people, vehicles, numbers…" aria-label="Search the vault" enterkeyhint="search" />
        </form>

        <a class="nx-card me" routerLink="/vault/people">
          <span class="nx-tile violet"><ion-icon name="person-circle-outline"></ion-icon></span>
          <span class="body"><b>Personal information</b><small>{{ peopleLine() }}</small></span>
          <ion-icon name="chevron-forward" class="nx-muted"></ion-icon>
        </a>

        <section class="cats" aria-label="Categories">
          @for (k of keys; track k) {
            <a class="nx-card cat" [routerLink]="['/vault/browse']" [queryParams]="{ category: k }">
              <span [class]="'nx-tile ' + meta[k].color"><ion-icon [name]="meta[k].icon"></ion-icon></span>
              <b>{{ meta[k].label }}</b><small>{{ svc.counts()[k] }} document{{ svc.counts()[k] === 1 ? '' : 's' }}</small>
            </a>
          }
          @for (c of svc.categories(); track c.id) {
            <a class="nx-card cat" [routerLink]="['/vault/browse']" [queryParams]="{ category: 'custom:' + c.id }">
              <span class="nx-tile amber"><ion-icon [name]="c.icon"></ion-icon></span>
              <b>{{ c.name }}</b><small>Folder</small>
            </a>
          }
        </section>

        <section class="stats">
          <a class="nx-card st" routerLink="/vault/browse"><b>{{ svc.documents().length }}</b><span>Documents</span></a>
          <a class="nx-card st warn" [routerLink]="['/vault/browse']" [queryParams]="{ expiry: 'expiring' }"><b>{{ svc.expiringCount() }}</b><span>Expiring soon</span></a>
          <a class="nx-card st bad" [routerLink]="['/vault/browse']" [queryParams]="{ expiry: 'expired' }"><b>{{ svc.expiredCount() }}</b><span>Expired</span></a>
        </section>

        @if (svc.loading()) { <nx-skeleton-list /> }

        @if (upcoming().length) {
          <div class="nx-section-head"><h2>Upcoming expiries</h2><span class="nx-muted small">Next 90 days</span></div>
          <div class="nx-list">
            @for (u of upcoming(); track u.key) {
              <a class="nx-row" [routerLink]="u.link">
                <span class="nx-tile" [class]="'nx-tile ' + (u.days <= 30 ? 'orange' : 'blue')"><ion-icon name="hourglass-outline"></ion-icon></span>
                <span class="body"><span class="title">{{ u.title }}</span><span class="sub">{{ u.kind }}{{ u.person ? ' · ' + u.person : '' }} · {{ u.date | longDate }}</span></span>
                <span class="nx-pill" [class.warn]="u.days <= 30" [class.info]="u.days > 30">{{ u.left }}</span>
              </a>
            }
          </div>
        }

        @if (svc.attention().broken.length) {
          <div class="nx-section-head"><h2>Needs attention</h2></div>
          <div class="nx-banner warn"><ion-icon name="alert-circle-outline"></ion-icon><span>These files can't be opened from this phone any more (moved, deleted or access removed). Open each one to relink it.</span></div>
          <div class="nx-list">@for (d of svc.attention().broken; track d.id) { <nx-vault-doc-row [doc]="d" /> }</div>
        }

        @if (svc.documents().length) {
          <div class="nx-segment tabs" role="tablist" aria-label="Recent documents">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'opened'" [class.active]="tab() === 'opened'" (click)="tab.set('opened')">Recently opened</button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'added'" [class.active]="tab() === 'added'" (click)="tab.set('added')">Recently added</button>
          </div>
          <div class="nx-list" role="tabpanel">
            @if (tab() === 'opened') {
              @for (d of svc.recentlyAccessed(); track d.id) { <nx-vault-doc-row [doc]="d" /> }
              @empty { <p class="nx-muted small empty">Documents you open will show here.</p> }
            } @else {
              @for (d of svc.recentlyAdded(); track d.id) { <nx-vault-doc-row [doc]="d" /> }
            }
          </div>
          <a class="see-all" routerLink="/vault/browse">See all documents <ion-icon name="chevron-forward"></ion-icon></a>
        } @else if (!svc.loading()) {
          <div class="nx-card intro">
            <h3><ion-icon name="document-lock-outline"></ion-icon> Your documents, organised, left where they are</h3>
            <p>Add your Aadhaar, PAN, certificates, property papers, RC and insurance. Nexora keeps a private index and a link to each file on your phone or in Google Drive. It never uploads, copies, moves or changes your files.</p>
            <a class="nx-btn sm" routerLink="/vault/doc/new"><ion-icon name="add"></ion-icon> Add your first document</a>
          </div>
        }
        @if (svc.attention().noFile.length) {
          <p class="nx-muted small foot"><a [routerLink]="['/vault/browse']" [queryParams]="{ provider: 'none' }">{{ svc.attention().noFile.length }} document{{ svc.attention().noFile.length === 1 ? ' has' : 's have' }} no file linked</a></p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .fav { position: relative; }
    .fav ion-icon[name='star'] { color: var(--nx-warning); }
    .badge { position: absolute; top: 2px; right: 0; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: var(--nx-warning); color: #fff; font: 600 10px/16px var(--nx-font-body); text-align: center; }
    .tabs { margin-top: 4px; }
    .empty { text-align: center; padding: 16px 0; margin: 0; }
    .see-all { display: flex; justify-content: center; align-items: center; gap: 4px; font-size: 13px; color: var(--nx-primary); text-decoration: none; }
    .add { background: var(--nx-primary); color: var(--nx-primary-contrast); }
    .search { display: flex; align-items: center; gap: 8px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); border-radius: 14px; padding: 0 12px; }
    .search ion-icon { color: var(--nx-muted); font-size: 18px; }
    .search input { flex: 1; border: 0; background: none; padding: 12px 0; font: 400 15px var(--nx-font-body); color: var(--nx-ink); outline: none; min-width: 0; }
    .me { display: flex; gap: 12px; align-items: center; text-decoration: none; color: inherit; }
    .me .body { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .me small { color: var(--nx-muted); font-size: 12.5px; }
    .cats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    @media (min-width: 720px) { .cats { grid-template-columns: repeat(6, minmax(0, 1fr)); } }
    .cat { display: flex; flex-direction: column; gap: 4px; padding: 12px; text-decoration: none; color: inherit; min-width: 0; }
    .cat b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cat small { font-size: 11.5px; color: var(--nx-muted); }
    .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .st { display: flex; flex-direction: column; padding: 12px; text-decoration: none; color: inherit; }
    .st b { font-family: var(--nx-font-display); font-size: 22px; }
    .st span { font-size: 12px; color: var(--nx-muted); }
    .st.warn b { color: var(--nx-warning); } .st.bad b { color: var(--nx-danger); }
    .small { font-size: 12px; }
    .intro h3 { display: flex; gap: 8px; align-items: center; font-size: 15px; margin: 0 0 6px; }
    .intro h3 ion-icon { color: var(--nx-primary); flex: none; }
    .intro p { font-size: 13px; color: var(--nx-muted); margin: 0 0 10px; }
    .foot { text-align: center; }
  `,
})
export class VaultHomePage implements OnInit {
  readonly svc = inject(VaultService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly keys = CATEGORY_KEYS;
  readonly meta = VAULT_CATEGORIES;
  /** Recently opened first, once anything has been opened. */
  readonly tab = linkedSignal<'opened' | 'added'>(() => (this.svc.recentlyAccessed().length ? 'opened' : 'added'));
  readonly peopleLine = computed(() => {
    const n = this.svc.persons().length;
    const self = this.svc.self();
    return !n ? 'Add your details and your family members' : `${self ? self.display_name : 'You'}${n > 1 ? ` and ${n - 1} family member${n === 2 ? '' : 's'}` : ''}`;
  });
  readonly upcoming = computed(() => {
    const today = new Date();
    return this.svc
      .deadlines()
      .map((d) => ({ ...d, days: daysBetween(today, fromIsoDate(d.date)), left: expiryText(d.date, today), person: d.personId ? (this.svc.personMap().get(d.personId)?.display_name ?? '') : '' }))
      .filter((d) => d.days >= 0 && d.days <= 90)
      .slice(0, 6);
  });

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    const bad = await this.svc.verifyAll().catch(() => 0);
    if (bad) await this.toast.show(`${bad} file${bad === 1 ? '' : 's'} can't be opened any more. See "Needs attention".`, 'info');
  }

  ionViewWillEnter(): void {
    void this.svc.load();
  }

  search(q: string): void {
    void this.router.navigate(['/vault/browse'], { queryParams: q.trim() ? { q: q.trim() } : {} });
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.load(true);
    await this.svc.verifyAll(true).catch(() => 0);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
