import { ThumbComponent } from '../../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { deliverFile } from '../../../core/native/file-export';
import { ToastService } from '../../../core/ui/toast.service';
import { STATUS_LABEL, StatusFilter, leftLabel, WARRANTY_CATEGORIES, WarrantyStatus, WarrantyView } from '../../../shared/domain/warranty';
import { WarrantyCategory } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../../shared/ui/pipes';
import { WarrantyService } from '../warranty.service';
import { warrantyReportPdf } from '../warranty-report';

/** Warranties home: totals, what ends soon, recently added, and the searchable product list. */
@Component({
  selector: 'nx-warranties',
  imports: [ThumbComponent, IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Warranties" fallback="/tabs/profile">
        <button class="nx-icon-btn" type="button" (click)="exportPdf()" [disabled]="exporting() || !svc.views().length" aria-label="Download warranty report (PDF)"><ion-icon name="download-outline"></ion-icon></button>
        <a class="nx-icon-btn add" routerLink="/warranties/new" aria-label="Add product"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>

      <main class="nx-page">
        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state>
        }

        <section class="stats" aria-label="Warranty totals">
          <button type="button" class="nx-card st" [class.on]="status() === 'all'" (click)="pick('all')"><b>{{ svc.summary().total }}</b><span>Products</span></button>
          <button type="button" class="nx-card st ok" [class.on]="status() === 'active'" (click)="pick('active')"><b>{{ svc.summary().active }}</b><span>Active</span></button>
          <button type="button" class="nx-card st warn" [class.on]="status() === 'expiring'" (click)="pick('expiring')"><b>{{ svc.summary().expiring }}</b><span>Expiring soon</span></button>
          <button type="button" class="nx-card st bad" [class.on]="status() === 'expired'" (click)="pick('expired')"><b>{{ svc.summary().expired }}</b><span>Expired</span></button>
          <div class="nx-card st"><b>{{ svc.summary().documents }}</b><span>Documents</span></div>
          <div class="nx-card st"><b class="sm">{{ svc.summary().coveredValue | inr }}</b><span>Value covered</span></div>
        </section>

        @if (svc.upcoming().length && !filtering()) {
          <div class="nx-section-head"><h2>Upcoming deadlines</h2><span class="nx-muted small">Next 90 days</span></div>
          <div class="nx-list">
            @for (v of svc.upcoming().slice(0, 5); track v.product.id) {
              <a class="nx-row" [routerLink]="['/warranties', v.product.id]">
                <nx-thumb [src]="svc.photoOf(v.product.id)"><span [class]="'nx-tile ' + (v.status === 'expiring' ? 'orange' : 'blue')"><ion-icon name="hourglass-outline"></ion-icon></span></nx-thumb>
                <span class="body"><span class="title">{{ v.product.name }}</span><span class="sub">Cover ends {{ v.end! | longDate }}</span></span>
                <span class="nx-pill" [class.warn]="v.status === 'expiring'" [class.info]="v.status === 'active'">{{ left(v) }}</span>
              </a>
            }
          </div>
        }

        @if (svc.recent().length > 1 && !filtering()) {
          <div class="nx-section-head"><h2>Recently added</h2></div>
          <div class="nx-chips recent">
            @for (v of svc.recent(); track v.product.id) {
              <a class="chip" [routerLink]="['/warranties', v.product.id]"><ion-icon [name]="cat(v.product.category).icon"></ion-icon>{{ v.product.name }}</a>
            }
          </div>
        }

        <div class="nx-section-head"><h2>{{ status() === 'all' ? 'All products' : statusLabel[status()] }}</h2>
          @if (filtering()) { <button class="link" type="button" (click)="clear()">Clear filters</button> }
        </div>
        <div class="search">
          <div class="nx-field q"><input type="search" placeholder="Search name, brand, model, serial, invoice…" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search products" /></div>
          <div class="nx-field c"><select [value]="category()" (change)="category.set($any($event.target).value)" aria-label="Category">
            <option value="all">All categories</option>
            @for (c of categories; track c[0]) { <option [value]="c[0]">{{ c[1].label }}</option> }
          </select></div>
        </div>

        @if (svc.loading()) {
          <nx-skeleton-list />
        } @else {
          <div class="nx-list">
            @for (v of list(); track v.product.id) {
              <a class="nx-row" [routerLink]="['/warranties', v.product.id]">
                <nx-thumb [src]="svc.photoOf(v.product.id)"><span [class]="'nx-tile ' + cat(v.product.category).color"><ion-icon [name]="cat(v.product.category).icon"></ion-icon></span></nx-thumb>
                <span class="body"><span class="title">{{ v.product.name }}</span>
                  <span class="sub">{{ sub(v) }}</span></span>
                <span class="trail st">
                  <span class="nx-pill" [class.ok]="v.status === 'active'" [class.warn]="v.status === 'expiring'" [class.bad]="v.status === 'expired'">{{ statusLabel[v.status] }}</span>
                  <small class="nx-muted">{{ left(v) }}</small>
                </span>
              </a>
            } @empty {
              @if (filtering()) {
                <nx-empty-state icon="search-outline" title="No matches" text="Try another word or clear the filters." />
              } @else {
                <nx-empty-state icon="shield-half-outline" title="No products yet" text="Add a product, or scan its invoice, to track its warranty and keep the bills safe.">
                  <a class="nx-btn sm" routerLink="/warranties/new"><ion-icon name="add"></ion-icon> Add product</a>
                </nx-empty-state>
              }
            }
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .add { background: var(--nx-primary); color: var(--nx-primary-contrast); }
    .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    @media (min-width: 720px) { .stats { grid-template-columns: repeat(6, minmax(0, 1fr)); } }
    .st { display: flex; flex-direction: column; gap: 2px; padding: 12px; text-align: left; border: 1.5px solid transparent; font: inherit; color: inherit; }
    button.st { cursor: pointer; }
    .st b { font-family: var(--nx-font-display); font-size: 22px; font-variant-numeric: tabular-nums; }
    .st b.sm { font-size: 15px; padding: 5px 0 3px; }
    .st span { font-size: 12px; color: var(--nx-muted); }
    .st.ok b { color: var(--nx-success); } .st.warn b { color: var(--nx-warning); } .st.bad b { color: var(--nx-danger); }
    .st.on { border-color: var(--nx-primary); }
    .small { font-size: 12px; }
    .recent .chip { flex: none; display: inline-flex; gap: 6px; align-items: center; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font-size: 12.5px; text-decoration: none; max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .recent .chip ion-icon { color: var(--nx-primary); flex: none; }
    .search { display: grid; grid-template-columns: minmax(0, 1fr) 150px; gap: 8px; }
    .search input, .search select { padding: 10px 12px; font-size: 14px; }
    .st.trail, .trail.st { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
    .trail small { font-size: 11px; }
    .link { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
  `,
})
export class WarrantiesPage implements OnInit {
  readonly svc = inject(WarrantyService);
  private readonly toast = inject(ToastService);
  readonly statusLabel = { all: 'All products', ...STATUS_LABEL } as Record<StatusFilter, string>;
  readonly categories = Object.entries(WARRANTY_CATEGORIES) as Array<[WarrantyCategory, (typeof WARRANTY_CATEGORIES)[WarrantyCategory]]>;
  readonly query = signal('');
  readonly status = signal<StatusFilter>('all');
  readonly category = signal<'all' | WarrantyCategory>('all');
  readonly exporting = signal(false);
  readonly filtering = computed(() => !!this.query().trim() || this.status() !== 'all' || this.category() !== 'all');
  /** Ending soonest first; expired and undated at the end. */
  readonly list = computed(() => {
    const rank: Record<WarrantyStatus, number> = { expiring: 0, active: 1, expired: 2, none: 3 };
    return this.svc
      .filtered({ query: this.query(), status: this.status(), category: this.category() })
      .sort((a, b) => rank[a.status] - rank[b.status] || (a.status === 'expired' ? (b.end ?? '').localeCompare(a.end ?? '') : (a.end ?? '').localeCompare(b.end ?? '')) || a.product.name.localeCompare(b.product.name));
  });

  ngOnInit(): void {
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

  pick(s: StatusFilter): void {
    this.status.set(this.status() === s ? 'all' : s);
  }

  clear(): void {
    this.query.set('');
    this.status.set('all');
    this.category.set('all');
  }

  cat(c: WarrantyCategory) {
    return WARRANTY_CATEGORIES[c] ?? WARRANTY_CATEGORIES.other;
  }

  left(v: WarrantyView): string {
    return leftLabel(v.end);
  }

  sub(v: WarrantyView): string {
    const p = v.product;
    return [p.brand, p.model_number].filter(Boolean).join(' · ') || this.cat(p.category).label;
  }

  async exportPdf(): Promise<void> {
    this.exporting.set(true);
    try {
      await deliverFile(await warrantyReportPdf(this.svc.views(), this.svc.summary()), 'nexora-warranties.pdf', 'application/pdf');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.exporting.set(false);
    }
  }
}
