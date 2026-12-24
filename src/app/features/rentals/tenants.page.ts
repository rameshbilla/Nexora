import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { todayIso } from '../../shared/domain/day-math';
import { tenantsOn } from '../../shared/domain/rentals';
import { DataStore } from '../../core/state/data-store';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { RentalsService } from './rentals.service';

/** All tenants, current and past, with search. */
@Component({
  selector: 'nx-rental-tenants',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Tenants" fallback="/rentals">
        <a class="nx-icon-btn" routerLink="/rentals/tenant/new" aria-label="Add tenant"><ion-icon name="person-add-outline"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        <div class="rn-search">
          <label><ion-icon name="search-outline" aria-hidden="true"></ion-icon>
            <input type="search" placeholder="Search name or mobile" aria-label="Search tenants" [value]="q()" (input)="q.set($any($event.target).value)" /></label>
        </div>
        <div class="rn-chips">
          <button type="button" [class.on]="show() === 'current'" (click)="show.set('current')">Current ({{ counts().current }})</button>
          <button type="button" [class.on]="show() === 'past'" (click)="show.set('past')">Past ({{ counts().past }})</button>
          <button type="button" [class.on]="show() === 'all'" (click)="show.set('all')">All</button>
        </div>
        <div class="nx-list">
          @for (t of list(); track t.t.id) {
            <a class="nx-row" [routerLink]="['/rentals/tenant', t.t.id]">
              <span class="av">{{ initials(t.t.full_name) }}</span>
              <span class="body"><span class="title">{{ t.t.full_name }}</span><span class="sub">{{ t.where || 'Not on an agreement' }}@if (t.t.mobile_number) { · {{ t.t.mobile_number }} }</span></span>
              @if (t.current) { <span class="nx-pill ok">Current</span> } @else if (t.where) { <span class="nx-pill">Past</span> }
            </a>
          } @empty {
            <nx-empty-state icon="people-outline" title="No tenants here" text="Add tenants here or while starting an agreement." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `.av { width: 44px; height: 44px; border-radius: 50%; background: var(--nx-primary-soft); color: var(--nx-primary); display: grid; place-items: center; font: 700 15px var(--nx-font-display); flex: none; }`,
})
export class RentalTenantsPage implements OnInit {
  private readonly svc = inject(RentalsService);
  private readonly store = inject(DataStore);
  protected readonly q = signal('');
  protected readonly show = signal<'current' | 'past' | 'all'>('current');

  private readonly rows = computed(() => {
    const today = todayIso();
    const links = this.store.agreementTenants.items();
    const active = new Set(this.svc.agreements().filter(a => a.status === 'active').map(a => a.id));
    const current = new Set(tenantsOn(links.filter(l => active.has(l.agreement_id)), today).map(l => l.tenant_id));
    return this.svc.tenants().map(t => {
      const last = this.svc.tenantHistory(t.id)[0];
      return { t, current: current.has(t.id), where: last?.unit ? this.svc.unitLabel(last.unit.id) : '' };
    });
  });

  protected readonly counts = computed(() => ({ current: this.rows().filter(r => r.current).length, past: this.rows().filter(r => !r.current).length }));

  protected readonly list = computed(() => {
    const n = this.q().trim().toLowerCase();
    const s = this.show();
    return this.rows()
      .filter(r => s === 'all' || (s === 'current') === r.current)
      .filter(r => !n || r.t.full_name.toLowerCase().includes(n) || r.t.mobile_number.includes(n))
      .sort((a, b) => a.t.full_name.localeCompare(b.t.full_name));
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  protected initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  }
}
