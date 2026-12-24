import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { parseRupees } from '../../shared/domain/money';
import { UnitStatus } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { rupeesInput, UNIT_STATUSES } from './rental-labels';
import { RentalsService } from './rentals.service';

const num = (v: string): number | null => (v.trim() === '' || isNaN(+v) ? null : +v);

/** Add or edit a unit: code, floor, rooms, area, expected rent and deposit, status. */
@Component({
  selector: 'nx-unit-form',
  imports: [IonContent, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="existing() ? 'Edit unit' : 'New unit'" fallback="/rentals" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="nx-field"><label for="uf-prop">Property</label>
            <select id="uf-prop" [value]="propertyId()" (change)="propertyId.set($any($event.target).value)">
              <option value="">Choose…</option>
              @for (p of svc.properties(); track p.id) { <option [value]="p.id" [selected]="p.id === propertyId()">{{ p.property_name }}</option> }
            </select></div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="uf-code">Unit code</label><input id="uf-code" maxlength="30" [value]="code()" (input)="code.set($any($event.target).value)" placeholder="e.g. F2, 101" /></div>
            <div class="nx-field"><label for="uf-house">House / door no.</label><input id="uf-house" maxlength="30" [value]="house()" (input)="house.set($any($event.target).value)" /></div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="uf-floor">Floor</label><input id="uf-floor" inputmode="numeric" [value]="floor()" (input)="floor.set($any($event.target).value)" placeholder="0 = ground" /></div>
            <div class="nx-field"><label for="uf-area">Area (sq ft)</label><input id="uf-area" inputmode="numeric" [value]="area()" (input)="area.set($any($event.target).value)" /></div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="uf-bed">Bedrooms</label><input id="uf-bed" inputmode="numeric" [value]="beds()" (input)="beds.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="uf-bath">Bathrooms</label><input id="uf-bath" inputmode="numeric" [value]="baths()" (input)="baths.set($any($event.target).value)" /></div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="uf-rent">Expected rent (₹)</label><input id="uf-rent" inputmode="decimal" [value]="rent()" (input)="rent.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="uf-dep">Expected deposit (₹)</label><input id="uf-dep" inputmode="decimal" [value]="deposit()" (input)="deposit.set($any($event.target).value)" /></div>
          </div>
          <fieldset class="rn-group"><legend>Status</legend>
            <div class="rn-chips wrap" role="radiogroup" aria-label="Unit status">
              @for (s of statuses; track s.key) {
                <button type="button" role="radio" [class.on]="status() === s.key" [attr.aria-checked]="status() === s.key" (click)="status.set(s.key)">{{ s.label }}</button>
              }
            </div>
            <p class="hint">Starting an agreement marks the unit occupied; ending it marks it vacant.</p>
          </fieldset>
          <div class="nx-field"><label for="uf-from">Available from (optional)</label><input id="uf-from" type="date" [value]="from()" (change)="from.set($any($event.target).value)" /></div>
          <div class="nx-field"><label for="uf-notes">Notes (optional)</label><textarea id="uf-notes" rows="3" maxlength="2000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>
          @if (error(); as e) { <p class="err" role="alert">{{ e }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : existing() ? 'Save changes' : 'Add unit' }}</button>
        </form>
      </main>
    </ion-content>
  `,
})
export class UnitFormPage {
  protected readonly svc = inject(RentalsService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);

  readonly id = input<string>();
  /** ?property= when adding from a property. */
  readonly property = input<string>();
  protected readonly statuses = UNIT_STATUSES;
  protected readonly existing = computed(() => (this.id() ? this.svc.unit(this.id()!) : undefined));

  protected readonly propertyId = signal('');
  protected readonly code = signal('');
  protected readonly house = signal('');
  protected readonly floor = signal('');
  protected readonly area = signal('');
  protected readonly beds = signal('');
  protected readonly baths = signal('');
  protected readonly rent = signal('');
  protected readonly deposit = signal('');
  protected readonly status = signal<UnitStatus>('vacant');
  protected readonly from = signal('');
  protected readonly notes = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private filled = false;

  constructor() {
    void this.svc.load();
    effect(() => {
      const p = this.property();
      if (p && !this.propertyId()) this.propertyId.set(p);
    });
    effect(() => {
      const u = this.existing();
      if (!u || this.filled) return;
      this.filled = true;
      this.propertyId.set(u.property_id);
      this.code.set(u.unit_code);
      this.house.set(u.house_number);
      this.floor.set(u.floor_number == null ? '' : String(u.floor_number));
      this.area.set(u.area_sqft == null ? '' : String(u.area_sqft));
      this.beds.set(u.bedrooms == null ? '' : String(u.bedrooms));
      this.baths.set(u.bathrooms == null ? '' : String(u.bathrooms));
      this.rent.set(rupeesInput(u.expected_rent));
      this.deposit.set(rupeesInput(u.expected_deposit));
      this.status.set(u.occupancy_status);
      this.from.set(u.available_from ?? '');
      this.notes.set(u.notes);
    });
  }

  protected async save(): Promise<void> {
    if (!this.propertyId()) return this.error.set('Choose the property.');
    if (!this.code().trim()) return this.error.set('Enter a unit code.');
    const dup = this.svc.unitsOf(this.propertyId()).some(u => u.id !== this.id() && u.unit_code.trim().toLowerCase() === this.code().trim().toLowerCase());
    if (dup) return this.error.set('This property already has a unit with that code.');
    this.error.set(null);
    this.busy.set(true);
    try {
      const u = await this.svc.saveUnit(this.id() ?? null, {
        property_id: this.propertyId(), unit_code: this.code().trim(), house_number: this.house().trim(),
        floor_number: num(this.floor()), bedrooms: num(this.beds()), bathrooms: num(this.baths()), area_sqft: num(this.area()),
        expected_rent: parseRupees(this.rent()) ?? 0, expected_deposit: parseRupees(this.deposit()) ?? 0,
        occupancy_status: this.status(), available_from: this.from() || null, notes: this.notes().trim(),
      });
      void this.toast.show(this.id() ? 'Unit saved' : 'Unit added', 'success');
      void this.nav.navigateBack(['/rentals/unit', u.id]);
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
