import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { monthsBetween } from '../../shared/domain/rentals';
import { todayIso } from '../../shared/domain/day-math';
import { UnitStatus } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { HouseArtComponent } from './house-art.component';
import { phoneDigits, UNIT_STATUSES, unitStatus } from './rental-labels';
import { RentalsService } from './rentals.service';

/** One unit: picture, rent, rooms, the running agreement and tenants, past agreements, and a contact bar. */
@Component({
  selector: 'nx-unit-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, HouseArtComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="v()?.unit?.unit_code ?? 'Unit'" [fallback]="v() ? '/rentals/property/' + v()!.unit.property_id : '/rentals'">
        @if (v(); as x) {
          <a class="nx-icon-btn" [routerLink]="['/rentals/unit', x.unit.id, 'edit']" aria-label="Edit unit"><ion-icon name="create-outline"></ion-icon></a>
        }
      </nx-back-header>
      <main class="nx-page rn-has-bar">
        @if (v(); as x) {
          <div class="rn-cover">
            <nx-house-art [type]="prop()?.property_type ?? 'other'" [seed]="x.unit.property_id" />
            <span class="tag nx-pill" [class]="st(x.unit.occupancy_status).tone">{{ st(x.unit.occupancy_status).label }}</span>
          </div>

          <div class="rn-title">
            <div>
              <h1>{{ x.unit.unit_code }}@if (x.unit.house_number) { · {{ x.unit.house_number }} }</h1>
              <a class="loc" [routerLink]="['/rentals/property', x.unit.property_id]"><ion-icon name="location-outline"></ion-icon>{{ prop()?.property_name }}@if (prop()?.city) {, {{ prop()?.city }} }</a>
            </div>
            <div class="amt">{{ rent() | inr }}<small>/ {{ x.agreement?.billing_frequency === 'weekly' ? 'week' : 'month' }}</small></div>
          </div>

          <div class="rn-features">
            <div><ion-icon name="bed-outline"></ion-icon><b>{{ x.unit.bedrooms ?? '—' }}</b><span>Bedrooms</span></div>
            <div><ion-icon name="water-outline"></ion-icon><b>{{ x.unit.bathrooms ?? '—' }}</b><span>Bathrooms</span></div>
            <div><ion-icon name="resize-outline"></ion-icon><b>{{ x.unit.area_sqft ?? '—' }}</b><span>Sq ft</span></div>
          </div>

          @if (x.agreement; as a) {
            <a class="nx-card agr" [routerLink]="['/rentals/agreement', a.id]">
              <div class="ah">
                <b>{{ a.status === 'draft' ? 'Draft agreement' : 'Current agreement' }}</b>
                <span class="nx-pill" [class.ok]="a.status === 'active'" [class.warn]="a.status === 'draft'">{{ a.status === 'active' ? 'Active' : 'Draft' }}</span>
              </div>
              <span class="nx-muted small">Since {{ a.start_date | shortDate }}@if (a.end_date) { · till {{ a.end_date | shortDate }} } · {{ tenure(a.start_date) }}</span>
              <dl class="nx-kv">
                <dt>Outstanding</dt><dd [class.nx-due]="x.balance!.outstanding > 0">{{ x.balance!.outstanding | inr }}</dd>
                @if (x.balance!.unallocated) { <dt>Advance</dt><dd class="nx-in">{{ x.balance!.unallocated | inr }}</dd> }
                @if (x.balance!.pending) { <dt>Waiting to verify</dt><dd>{{ x.balance!.pending | inr }}</dd> }
                <dt>Deposit</dt><dd>{{ a.deposit_received | inr }} of {{ a.deposit_amount | inr }}</dd>
              </dl>
              <div class="people">
                @for (t of x.tenants; track t.link.id) {
                  <span class="chip"><span class="av">{{ initials(t.tenant?.full_name) }}</span>{{ t.tenant?.full_name }}@if (t.link.is_primary) { <small>★</small> }</span>
                }
              </div>
              <span class="go">Open agreement <ion-icon name="chevron-forward"></ion-icon></span>
            </a>
          } @else {
            <section class="nx-card free">
              <b>No tenant right now</b>
              <span class="nx-muted small">Expected {{ x.unit.expected_rent | inr }}/month · deposit {{ x.unit.expected_deposit | inr }}@if (x.unit.available_from) { · available {{ x.unit.available_from | shortDate }} }</span>
              <div class="rn-chips wrap" role="radiogroup" aria-label="Unit status">
                @for (s of statuses; track s.key) {
                  @if (s.key !== 'occupied') {
                    <button type="button" role="radio" [class.on]="x.unit.occupancy_status === s.key" [attr.aria-checked]="x.unit.occupancy_status === s.key" (click)="setStatus(s.key)">{{ s.label }}</button>
                  }
                }
              </div>
            </section>
          }

          @if (x.unit.notes) { <section><div class="nx-section-head"><h2>Notes</h2></div><p class="desc">{{ x.unit.notes }}</p></section> }

          @if (past().length) {
            <div class="nx-section-head"><h2>Past agreements</h2></div>
            <div class="nx-list">
              @for (a of past(); track a.id) {
                <a class="nx-row" [routerLink]="['/rentals/agreement', a.id]">
                  <span class="nx-tile violet"><ion-icon name="document-text-outline"></ion-icon></span>
                  <span class="body"><span class="title">{{ svc.tenantNamesEver(a.id) }}</span>
                    <span class="sub">{{ a.start_date | shortDate }} – {{ (a.ended_on ?? a.end_date) | shortDate }}@if (a.end_reason) { · {{ a.end_reason }} }</span></span>
                  <span class="trail">{{ a.monthly_rent | inr }}</span>
                </a>
              }
            </div>
          }

          <div class="rn-bar">
            @if (x.agreement; as a) {
              @if (contact(); as c) {
                <span class="who"><span class="av">{{ initials(c.full_name) }}</span><span><b>{{ c.full_name }}</b><small>Tenant</small></span></span>
                @if (c.mobile_number) {
                  <a class="round" [href]="'tel:' + c.mobile_number" aria-label="Call tenant"><ion-icon name="call-outline"></ion-icon></a>
                  <a class="round" [href]="'https://wa.me/' + digits(c.mobile_number)" target="_blank" rel="noopener" aria-label="WhatsApp tenant"><ion-icon name="logo-whatsapp"></ion-icon></a>
                }
              } @else {
                <span class="who"><span><b>{{ svc.tenantNames(a.id) }}</b><small>Tenant</small></span></span>
              }
              @if (a.status === 'active') {
                <a class="nx-btn" [routerLink]="['/rentals/payment/new']" [queryParams]="{ agreement: a.id }">Record rent</a>
              } @else {
                <a class="nx-btn" [routerLink]="['/rentals/agreement', a.id]">Open draft</a>
              }
            } @else {
              <span class="who"><span><b>{{ x.unit.expected_rent | inr }}/month</b><small>Ready to let</small></span></span>
              <a class="nx-btn" [routerLink]="['/rentals/agreement/new']" [queryParams]="{ unit: x.unit.id }"><ion-icon name="person-add-outline"></ion-icon> Start agreement</a>
            }
          </div>
        } @else if (!svc.loading()) {
          <nx-empty-state icon="home-outline" title="Unit not found" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .loc { text-decoration: none; }
    .agr { display: flex; flex-direction: column; gap: 10px; text-decoration: none; color: inherit; }
    .ah { display: flex; justify-content: space-between; align-items: center; }
    .small { font-size: 12.5px; }
    .people { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; background: var(--nx-surface-2); border-radius: 99px; padding: 3px 10px 3px 3px; font-size: 13px; }
    .chip small { color: var(--nx-warning); }
    .av { width: 26px; height: 26px; border-radius: 50%; background: var(--nx-primary-soft); color: var(--nx-primary); display: grid; place-items: center; font: 700 11px var(--nx-font-display); }
    .go { display: flex; align-items: center; gap: 4px; color: var(--nx-primary); font-weight: 600; font-size: 13px; }
    .free { display: flex; flex-direction: column; gap: 10px; }
    .desc { margin: 6px 0 0; line-height: 1.55; white-space: pre-line; }
  `,
})
export class UnitDetailPage implements OnInit {
  protected readonly svc = inject(RentalsService);
  private readonly toast = inject(ToastService);
  readonly id = input.required<string>();

  protected readonly statuses = UNIT_STATUSES;
  protected readonly st = unitStatus;
  protected readonly digits = phoneDigits;
  protected readonly v = computed(() => this.svc.unitView(this.id()));
  protected readonly prop = computed(() => { const u = this.v()?.unit; return u ? this.svc.property(u.property_id) : undefined; });
  protected readonly rent = computed(() => { const x = this.v(); return x?.agreement ? x.agreement.monthly_rent : x?.unit.expected_rent ?? 0; });
  protected readonly past = computed(() => this.svc.agreementsOf(this.id()).filter(a => a.status === 'ended'));
  /** The primary tenant who agreed to be contacted, else the first one who did. */
  protected readonly contact = computed(() => {
    const list = (this.v()?.tenants ?? []).filter(t => t.tenant && t.link.contact_permission);
    return (list.find(t => t.link.is_primary) ?? list[0])?.tenant;
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  protected tenure(from: string): string {
    const m = monthsBetween(from, todayIso());
    return m < 1 ? 'under a month' : m < 12 ? `${m} month${m === 1 ? '' : 's'}` : `${Math.floor(m / 12)} yr ${m % 12} mo`;
  }

  protected initials(name: string | undefined): string {
    return (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  }

  protected async setStatus(s: UnitStatus): Promise<void> {
    await this.svc.setUnitStatus(this.id(), s).catch((e) => this.toast.error(e));
  }
}
