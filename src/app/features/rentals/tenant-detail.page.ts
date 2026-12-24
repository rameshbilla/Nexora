import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { paymentCounts } from '../../shared/domain/rentals';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { phoneDigits } from './rental-labels';
import { RentalsService } from './rentals.service';

/** One tenant: contact, ID (last 4 only), emergency contact, every agreement they were part of and what they paid. */
@Component({
  selector: 'nx-rental-tenant-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Tenant" fallback="/rentals/tenants">
        @if (t(); as x) { <a class="nx-icon-btn" [routerLink]="['/rentals/tenant', x.id, 'edit']" aria-label="Edit tenant"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (t(); as x) {
          <section class="nx-card head">
            <span class="av">{{ initials() }}</span>
            <h1>{{ x.full_name }}</h1>
            @if (x.occupation) { <span class="nx-muted">{{ x.occupation }}</span> }
            @if (x.mobile_number) {
              <div class="btns">
                <a class="nx-btn sm" [href]="'tel:' + x.mobile_number"><ion-icon name="call-outline"></ion-icon> Call</a>
                <a class="nx-btn sm outline" [href]="'https://wa.me/' + digits(x.mobile_number)" target="_blank" rel="noopener"><ion-icon name="logo-whatsapp"></ion-icon> WhatsApp</a>
              </div>
            }
          </section>

          <div class="rn-stats three">
            <div><b>{{ history().length }}</b><span>Agreements</span></div>
            <div class="ok"><b>{{ paid() | inr }}</b><span>Paid in all</span></div>
            <div><b>{{ payments().length }}</b><span>Payments</span></div>
          </div>

          <section class="nx-card">
            <dl class="nx-kv">
              <dt>Mobile</dt><dd>{{ x.mobile_number || '—' }}</dd>
              @if (x.alternate_mobile) { <dt>Alternate</dt><dd>{{ x.alternate_mobile }}</dd> }
              @if (x.email) { <dt>Email</dt><dd>{{ x.email }}</dd> }
              @if (x.id_proof_type) { <dt>{{ x.id_proof_type }}</dt><dd>•••• {{ x.id_proof_last4 }}</dd> }
              @if (x.emergency_contact_name) { <dt>Emergency</dt><dd>{{ x.emergency_contact_name }} {{ x.emergency_contact_mobile }}</dd> }
            </dl>
            @if (x.permanent_address) { <p class="addr"><span class="nx-muted">Permanent address</span><br />{{ x.permanent_address }}</p> }
            @if (x.notes) { <p class="addr">{{ x.notes }}</p> }
          </section>

          <div class="nx-section-head"><h2>Stays</h2></div>
          <div class="nx-list">
            @for (h of history(); track h.link.id) {
              <a class="nx-row" [routerLink]="['/rentals/agreement', h.link.agreement_id]">
                <span class="nx-tile" [class.green]="!h.link.occupancy_end && h.agreement?.status === 'active'" [class.violet]="h.link.occupancy_end || h.agreement?.status !== 'active'"><ion-icon name="home-outline"></ion-icon></span>
                <span class="body"><span class="title">{{ h.unit ? svc.unitLabel(h.unit.id) : 'Unit' }}</span>
                  <span class="sub">{{ h.link.occupancy_start | shortDate }} – {{ h.link.occupancy_end ? (h.link.occupancy_end | shortDate) : 'now' }}@if (h.link.is_primary) { · primary }</span></span>
                <span class="trail">{{ h.agreement?.monthly_rent | inr }}</span>
              </a>
            } @empty { <nx-empty-state icon="home-outline" title="Not on an agreement yet" /> }
          </div>
        } @else if (!svc.loading()) {
          <nx-empty-state icon="person-outline" title="Tenant not found" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; }
    .head h1 { margin: 6px 0 0; font: 700 20px var(--nx-font-display); }
    .av { width: 72px; height: 72px; border-radius: 50%; background: var(--nx-hero-gradient); color: #fff; display: grid; place-items: center; font: 700 24px var(--nx-font-display); }
    .btns { display: flex; gap: 8px; margin-top: 8px; }
    .three { grid-template-columns: repeat(3, 1fr); }
    .three > div { cursor: default; }
    .addr { margin: 12px 0 0; font-size: 13.5px; line-height: 1.5; white-space: pre-line; }
  `,
})
export class RentalTenantDetailPage implements OnInit {
  protected readonly svc = inject(RentalsService);
  private readonly store = inject(DataStore);
  readonly id = input.required<string>();
  protected readonly digits = phoneDigits;

  protected readonly t = computed(() => this.svc.tenant(this.id()));
  protected readonly history = computed(() => this.svc.tenantHistory(this.id()));
  protected readonly payments = computed(() => this.store.rentPayments.items().filter(p => p.tenant_id === this.id() && paymentCounts(p)));
  protected readonly paid = computed(() => this.payments().reduce((s, p) => s + p.amount, 0));
  protected readonly initials = computed(() => (this.t()?.full_name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase());

  ngOnInit(): void {
    void this.svc.load();
  }
}
