import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { RentalUnit } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { HouseArtComponent } from './house-art.component';
import { typeLabel, unitStatus } from './rental-labels';
import { RentalsService } from './rentals.service';

/** One property: picture, address, unit counts, description and its units. */
@Component({
  selector: 'nx-property-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, HouseArtComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="p()?.property_name ?? 'Property'" fallback="/rentals">
        @if (p(); as prop) {
          <a class="nx-icon-btn" [routerLink]="['/rentals/property', prop.id, 'edit']" aria-label="Edit property"><ion-icon name="create-outline"></ion-icon></a>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (p(); as prop) {
          <div class="rn-cover">
            <nx-house-art [type]="prop.property_type" [seed]="prop.id" />
            <span class="tag nx-pill" [class.ok]="prop.status === 'active'">{{ prop.status === 'archived' ? 'Archived' : typeLabel(prop.property_type) }}</span>
          </div>

          <div class="rn-title">
            <div>
              <h1>{{ prop.property_name }}</h1>
              <span class="loc"><ion-icon name="location-outline"></ion-icon>{{ address() }}</span>
              @if (prop.property_code) { <span class="nx-muted code">Code {{ prop.property_code }}</span> }
            </div>
            <div class="amt">{{ stats().rent | inr }}<small>rent / month</small></div>
          </div>

          <div class="rn-features">
            <div><ion-icon name="layers-outline"></ion-icon><b>{{ units().length }}</b><span>Units</span></div>
            <div><ion-icon name="people-outline"></ion-icon><b>{{ stats().occupied }}</b><span>Occupied</span></div>
            <div><ion-icon name="key-outline"></ion-icon><b>{{ stats().vacant }}</b><span>Vacant</span></div>
          </div>

          @if (stats().due) {
            <p class="rn-note"><ion-icon name="alert-circle-outline"></ion-icon><span><b>{{ stats().due | inr }}</b> rent outstanding across this property.</span></p>
          }

          @if (prop.description) {
            <section><div class="nx-section-head"><h2>Description</h2></div><p class="desc">{{ prop.description }}</p></section>
          }

          <div class="nx-section-head"><h2>Units</h2><a [routerLink]="['/rentals/unit/new']" [queryParams]="{ property: prop.id }">+ Add unit</a></div>
          <div class="nx-list">
            @for (u of units(); track u.id) {
              <a class="nx-row" [routerLink]="['/rentals/unit', u.id]">
                <span class="nx-tile" [class.green]="u.occupancy_status === 'vacant'" [class.blue]="u.occupancy_status === 'occupied'"
                  [class.amber]="u.occupancy_status === 'reserved'" [class.red]="u.occupancy_status === 'maintenance'"><ion-icon name="home-outline"></ion-icon></span>
                <span class="body">
                  <span class="title">{{ u.unit_code }}@if (u.house_number) { · {{ u.house_number }} }</span>
                  <span class="sub">{{ tenantOf(u) || specs(u) }}</span>
                  <span class="nx-pill" [class]="st(u.occupancy_status).tone" style="align-self:flex-start;margin-top:4px">{{ st(u.occupancy_status).label }}</span>
                </span>
                <span class="trail">{{ rentOf(u) | inr }}<br /><small class="nx-muted">/month</small></span>
              </a>
            } @empty {
              <nx-empty-state icon="layers-outline" title="No units yet" text="Add each flat, floor, room or shop you let out.">
                <a class="nx-btn sm" [routerLink]="['/rentals/unit/new']" [queryParams]="{ property: prop.id }">Add unit</a>
              </nx-empty-state>
            }
          </div>
        } @else if (!svc.loading()) {
          <nx-empty-state icon="home-outline" title="Property not found" text="It may have been removed." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .code { display: block; font-size: 12px; margin-top: 2px; }
    .desc { margin: 6px 0 0; line-height: 1.55; color: var(--nx-ink); white-space: pre-line; }
    .trail small { font: 500 11px var(--nx-font-body); }
  `,
})
export class PropertyDetailPage implements OnInit {
  protected readonly svc = inject(RentalsService);
  readonly id = input.required<string>();

  protected readonly p = computed(() => this.svc.property(this.id()));
  protected readonly units = computed(() => this.svc.unitsOf(this.id()));
  protected readonly stats = computed(() => {
    let rent = 0, due = 0;
    for (const u of this.units()) {
      const a = this.svc.currentAgreement(u.id);
      if (a?.status === 'active') rent += a.monthly_rent;
      if (a) due += this.svc.balance(a.id).outstanding;
    }
    const n = (s: RentalUnit['occupancy_status']) => this.units().filter(u => u.occupancy_status === s).length;
    return { rent, due, occupied: n('occupied'), vacant: n('vacant') };
  });
  protected readonly address = computed(() => {
    const p = this.p();
    return p ? [p.address, p.city, p.state, p.pin_code].filter(Boolean).join(', ') || 'No address' : '';
  });

  protected readonly typeLabel = typeLabel;
  protected readonly st = unitStatus;

  ngOnInit(): void {
    void this.svc.load();
  }

  protected tenantOf(u: RentalUnit): string {
    const a = this.svc.currentAgreement(u.id);
    return a ? this.svc.tenantNames(a.id) : '';
  }

  protected rentOf(u: RentalUnit): number {
    const a = this.svc.currentAgreement(u.id);
    return a?.status === 'active' ? a.monthly_rent : u.expected_rent;
  }

  protected specs(u: RentalUnit): string {
    return [u.bedrooms ? `${u.bedrooms} bed` : '', u.bathrooms ? `${u.bathrooms} bath` : '', u.area_sqft ? `${u.area_sqft} sq ft` : '']
      .filter(Boolean).join(' · ') || 'No tenant';
  }
}
