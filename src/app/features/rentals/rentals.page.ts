import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DueState, DUE_STATE_LABEL } from '../../shared/domain/rentals';
import { parseRupees } from '../../shared/domain/money';
import { RentalPropertyType, UnitStatus } from '../../shared/models/domain';
import { CustomersService } from '../customers/customers.service';
import { PortalService } from '../portal/portal.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CountUpComponent } from '../../shared/ui/count-up.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { HouseArtComponent } from './house-art.component';
import { DUE_TONE, PROPERTY_TYPES, UNIT_STATUSES, unitStatus } from './rental-labels';
import { RentalsService } from './rentals.service';

const BEDS = [0, 1, 2, 3, 4] as const;

/** Rental Manager home: this month's rent, properties and units with search and filters, and rent to collect. */
@Component({
  selector: 'nx-rentals',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, CountUpComponent, EmptyStateComponent, SkeletonListComponent, HouseArtComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Rental Manager" fallback="/tabs/home">
        <a class="nx-icon-btn" routerLink="/rentals/tenants" aria-label="Tenants"><ion-icon name="people-outline"></ion-icon></a>
        <a class="nx-icon-btn" routerLink="/rentals/property/new" aria-label="Add property"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>

      <main class="nx-page">
        @if (portal.overview().tenant) {
          <a class="nx-banner info" routerLink="/portal/rent" style="text-decoration:none;color:inherit"><ion-icon name="home-outline"></ion-icon><span style="flex:1"><b>The rent you pay</b> is in My rent &amp; loans</span><ion-icon name="chevron-forward"></ion-icon></a>
        }
        @if (customers.isOwner() && svc.properties().length) {
          <a class="nx-banner info" routerLink="/customers" style="text-decoration:none;color:inherit"><ion-icon name="person-add-outline"></ion-icon><span style="flex:1"><b>Customers</b>: give tenants their own login</span><ion-icon name="chevron-forward"></ion-icon></a>
        }
        @if (svc.loading()) {
          <nx-skeleton-list />
        } @else if (!svc.properties().length) {
          <section class="rn-card intro">
            <div class="cover"><nx-house-art type="independent_house" seed="welcome" /></div>
            <div class="body">
              <h3>Manage your rentals</h3>
              <p class="nx-muted small">Add a property, its units and tenants. Nexora creates each month's rent, tracks part payments and advances, and keeps every past tenant on record.</p>
              <a class="nx-btn" routerLink="/rentals/property/new"><ion-icon name="add"></ion-icon> Add your first property</a>
            </div>
          </section>
        } @else {
          <div class="rn-search">
            <label><ion-icon name="search-outline" aria-hidden="true"></ion-icon>
              <input type="search" placeholder="Search property, unit, tenant…" aria-label="Search rentals" [value]="q()" (input)="q.set($any($event.target).value)" /></label>
            <button class="filter" type="button" (click)="filtersOpen.set(!filtersOpen())" [attr.aria-expanded]="filtersOpen()" aria-label="Filters">
              <ion-icon name="options-outline"></ion-icon>@if (filterCount()) { <i></i> }
            </button>
          </div>

          <div class="rn-chips" role="radiogroup" aria-label="Property type">
            <button type="button" role="radio" [class.on]="!type()" [attr.aria-checked]="!type()" (click)="type.set(null)">All</button>
            @for (t of usedTypes(); track t.key) {
              <button type="button" role="radio" [class.on]="type() === t.key" [attr.aria-checked]="type() === t.key" (click)="type.set(t.key)">{{ t.short }}</button>
            }
          </div>

          @if (filtersOpen()) {
            <section class="nx-card filters" aria-label="Filters">
              <div class="fh"><h2>Filters</h2><button type="button" class="link" (click)="resetFilters()">Reset</button></div>
              <fieldset class="rn-group"><legend>Unit status</legend>
                <div class="rn-chips wrap">
                  <button type="button" [class.on]="!status()" (click)="status.set(null)">Any</button>
                  @for (s of statuses; track s.key) { <button type="button" [class.on]="status() === s.key" (click)="status.set(s.key)">{{ s.label }}</button> }
                </div>
              </fieldset>
              <fieldset class="rn-group"><legend>Rent range (₹ / month)</legend>
                <div class="nx-grid-2">
                  <div class="nx-field"><label for="rf-min">Min</label><input id="rf-min" inputmode="numeric" [value]="minRent()" (input)="minRent.set($any($event.target).value)" placeholder="0" /></div>
                  <div class="nx-field"><label for="rf-max">Max</label><input id="rf-max" inputmode="numeric" [value]="maxRent()" (input)="maxRent.set($any($event.target).value)" placeholder="Any" /></div>
                </div>
              </fieldset>
              <fieldset class="rn-group"><legend>Bedrooms</legend>
                <div class="rn-chips wrap">
                  @for (b of beds; track b) { <button type="button" [class.on]="minBeds() === b" (click)="minBeds.set(b)">{{ b === 0 ? 'Any' : b === 4 ? '4+' : b }}</button> }
                </div>
              </fieldset>
              <fieldset class="rn-group"><legend>Bathrooms</legend>
                <div class="rn-chips wrap">
                  @for (b of [0, 1, 2, 3]; track b) { <button type="button" [class.on]="minBaths() === b" (click)="minBaths.set(b)">{{ b === 0 ? 'Any' : b === 3 ? '3+' : b }}</button> }
                </div>
              </fieldset>
              <button class="nx-btn" type="button" (click)="filtersOpen.set(false); view.set('units')">Show {{ units().length }} unit{{ units().length === 1 ? '' : 's' }}</button>
            </section>
          }

          <section class="rn-hero" aria-label="Rent this month">
            <ion-icon class="art" name="home" aria-hidden="true"></ion-icon>
            <div class="k">RENT COLLECTED THIS MONTH</div>
            <div class="v"><nx-count-up [value]="ov().collected" /></div>
            <div class="s">of {{ ov().expected | inr }} due · {{ ov().rate }}%</div>
            <div class="bar" role="progressbar" [attr.aria-valuenow]="ov().rate" aria-valuemin="0" aria-valuemax="100"><i [style.width.%]="ov().rate"></i></div>
            <div class="row">
              <span>Outstanding<b>{{ ov().outstanding | inr }}</b></span>
              <span>Overdue<b>{{ ov().overdue }}</b></span>
              <span>To verify<b>{{ pendingTotal() | inr }}</b></span>
            </div>
          </section>

          <div class="rn-stats">
            <button type="button" (click)="pickStatus(null)"><b>{{ ov().units }}</b><span>Units</span></button>
            <button type="button" class="ok" (click)="pickStatus('occupied')"><b>{{ ov().occupied }}</b><span>Occupied</span></button>
            <button type="button" class="warn" (click)="pickStatus('vacant')"><b>{{ ov().vacant }}</b><span>Vacant</span></button>
            <a [class.bad]="ov().pending.length" routerLink="/rentals/verify"><b>{{ ov().pending.length }}</b><span>To verify</span></a>
          </div>

          <div class="nx-segment" role="tablist">
            <button type="button" role="tab" [class.active]="view() === 'properties'" [attr.aria-selected]="view() === 'properties'" (click)="view.set('properties')">Properties</button>
            <button type="button" role="tab" [class.active]="view() === 'units'" [attr.aria-selected]="view() === 'units'" (click)="view.set('units')">Units</button>
          </div>
          @if (view() === 'units') { <a class="nx-btn sm outline" routerLink="/rentals/unit/new"><ion-icon name="add"></ion-icon> Add unit</a> }

          @if (view() === 'properties') {
            <div class="nx-list">
              @for (p of props(); track p.p.id) {
                <a class="rn-card" [routerLink]="['/rentals/property', p.p.id]">
                  <div class="cover">
                    <nx-house-art [type]="p.p.property_type" [seed]="p.p.id" />
                    <span class="tag">{{ p.p.status === 'archived' ? 'Archived' : p.vacant ? p.vacant + ' vacant' : p.units ? 'Fully let' : 'No units yet' }}</span>
                    @if (p.rent) { <span class="price">{{ p.rent | inr }}/mo</span> }
                  </div>
                  <div class="body">
                    <h3>{{ p.p.property_name }}</h3>
                    <span class="loc"><ion-icon name="location-outline"></ion-icon>{{ place(p.p) }}</span>
                    <div class="rn-meta">
                      <span><ion-icon name="layers-outline"></ion-icon>{{ p.units }} unit{{ p.units === 1 ? '' : 's' }}</span>
                      <span><ion-icon name="people-outline"></ion-icon>{{ p.occupied }} occupied</span>
                      @if (p.due) { <span class="nx-due">{{ p.due | inr }} outstanding</span> }
                    </div>
                  </div>
                </a>
              } @empty {
                <nx-empty-state icon="search-outline" title="No property matches" text="Try another search or type." />
              }
            </div>
          } @else {
            <div class="nx-list">
              @for (u of units(); track u.unit.id) {
                <a class="nx-row" [routerLink]="['/rentals/unit', u.unit.id]">
                  <span class="rn-thumb"><nx-house-art [type]="u.type" [seed]="u.unit.property_id" /></span>
                  <span class="body">
                    <span class="title">{{ u.unit.unit_code }} · {{ u.property }}</span>
                    <span class="sub">{{ u.tenant || specs(u.unit) }}</span>
                    <span class="nx-pill" [class]="st(u.unit.occupancy_status).tone" style="align-self:flex-start;margin-top:4px">{{ st(u.unit.occupancy_status).label }}</span>
                  </span>
                  <span class="trail">{{ u.rent | inr }}<br /><small class="nx-muted">/month</small></span>
                </a>
              } @empty {
                <nx-empty-state icon="search-outline" title="No unit matches" text="Change the filters or search." />
              }
            </div>
          }

          @if (ov().attention.length) {
            <div class="nx-section-head"><h2>Rent to collect</h2></div>
            <div class="nx-list">
              @for (d of ov().attention.slice(0, 6); track d.due.id) {
                <a class="nx-row" [routerLink]="['/rentals/agreement', d.agreement.id]">
                  <span class="nx-tile" [class.red]="d.state === 'overdue'" [class.amber]="d.state !== 'overdue'"><ion-icon name="cash-outline"></ion-icon></span>
                  <span class="body">
                    <span class="title">{{ svc.tenantNames(d.agreement.id) }}</span>
                    <span class="sub">{{ svc.unitLabel(d.agreement.unit_id) }} · due {{ d.due.due_date | shortDate }}</span>
                  </span>
                  <span class="trail">{{ d.outstanding | inr }}<br /><span class="nx-pill" [class]="tone(d.state)">{{ label(d.state) }}</span></span>
                </a>
              }
            </div>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .intro .body { display: flex; flex-direction: column; gap: 10px; }
    .intro .cover { height: 170px; }
    .filters { display: flex; flex-direction: column; gap: 16px; }
    .fh { display: flex; justify-content: space-between; align-items: center; }
    .fh h2 { margin: 0; font: 600 17px var(--nx-font-display); }
    .link { background: none; border: 0; color: var(--nx-primary); font-weight: 600; cursor: pointer; }
    .small { font-size: 13px; margin: 0; }
    .trail small { font: 500 11px var(--nx-font-body); }
    .trail .nx-pill { margin-top: 4px; }
  `,
})
export class RentalsPage implements OnInit {
  protected readonly svc = inject(RentalsService);
  protected readonly customers = inject(CustomersService);
  protected readonly portal = inject(PortalService);
  protected readonly statuses = UNIT_STATUSES;
  protected readonly beds = BEDS;

  protected readonly q = signal('');
  protected readonly type = signal<RentalPropertyType | null>(null);
  protected readonly status = signal<UnitStatus | null>(null);
  protected readonly minRent = signal('');
  protected readonly maxRent = signal('');
  protected readonly minBeds = signal(0);
  protected readonly minBaths = signal(0);
  protected readonly filtersOpen = signal(false);
  protected readonly view = signal<'properties' | 'units'>('properties');

  protected readonly ov = this.svc.overview;
  protected readonly pendingTotal = computed(() => this.ov().pending.reduce((s, p) => s + p.amount, 0));
  protected readonly filterCount = computed(() =>
    [this.status(), this.minRent(), this.maxRent(), this.minBeds(), this.minBaths()].filter(Boolean).length);

  protected readonly usedTypes = computed(() => {
    const used = new Set(this.svc.properties().map(p => p.property_type));
    return PROPERTY_TYPES.filter(t => used.has(t.key));
  });

  private readonly needle = computed(() => this.q().trim().toLowerCase());

  protected readonly props = computed(() => {
    const n = this.needle();
    const t = this.type();
    return this.svc.properties()
      .filter(p => !t || p.property_type === t)
      .filter(p => !n || [p.property_name, p.property_code, p.city, p.address].some(x => x.toLowerCase().includes(n))
        || this.svc.unitsOf(p.id).some(u => u.unit_code.toLowerCase().includes(n)))
      .sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived') || a.property_name.localeCompare(b.property_name))
      .map(p => {
        const units = this.svc.unitsOf(p.id);
        let rent = 0, due = 0;
        for (const u of units) {
          const a = this.svc.currentAgreement(u.id);
          rent += a?.status === 'active' ? a.monthly_rent : 0;
          if (a) due += this.svc.balance(a.id).outstanding;
        }
        return {
          p, units: units.length, rent, due,
          occupied: units.filter(u => u.occupancy_status === 'occupied').length,
          vacant: units.filter(u => u.occupancy_status === 'vacant').length,
        };
      });
  });

  protected readonly units = computed(() => {
    const n = this.needle();
    const t = this.type();
    const s = this.status();
    const min = parseRupees(this.minRent()) ?? 0;
    const max = parseRupees(this.maxRent());
    const props = new Map(this.svc.properties().map(p => [p.id, p]));
    return this.svc.units()
      .map(unit => {
        const p = props.get(unit.property_id);
        const a = this.svc.currentAgreement(unit.id);
        const rent = a?.status === 'active' ? a.monthly_rent : unit.expected_rent;
        return { unit, property: p?.property_name ?? '', type: p?.property_type ?? 'other', rent, tenant: a ? this.svc.tenantNames(a.id) : '' };
      })
      .filter(x => !t || x.type === t)
      .filter(x => !s || x.unit.occupancy_status === s)
      .filter(x => x.rent >= min && (max == null || x.rent <= max))
      .filter(x => (x.unit.bedrooms ?? 0) >= this.minBeds() && (x.unit.bathrooms ?? 0) >= this.minBaths())
      .filter(x => !n || [x.unit.unit_code, x.unit.house_number, x.property, x.tenant].some(v => v.toLowerCase().includes(n)))
      .sort((a, b) => a.property.localeCompare(b.property) || a.unit.unit_code.localeCompare(b.unit.unit_code, undefined, { numeric: true }));
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  protected pickStatus(s: UnitStatus | null): void {
    this.status.set(s);
    this.view.set('units');
  }

  protected resetFilters(): void {
    this.status.set(null);
    this.minRent.set('');
    this.maxRent.set('');
    this.minBeds.set(0);
    this.minBaths.set(0);
  }

  protected st = unitStatus;
  protected tone(s: DueState): string { return DUE_TONE[s]; }
  protected label(s: DueState): string { return DUE_STATE_LABEL[s]; }
  protected place(p: { city: string; address: string; state: string }): string {
    return [p.address, p.city].filter(Boolean).join(', ') || p.state || 'No address';
  }
  protected specs(u: { bedrooms: number | null; bathrooms: number | null; area_sqft: number | null }): string {
    return [u.bedrooms ? `${u.bedrooms} bed` : '', u.bathrooms ? `${u.bathrooms} bath` : '', u.area_sqft ? `${u.area_sqft} sq ft` : ''].filter(Boolean).join(' · ') || 'Vacant';
  }
}
