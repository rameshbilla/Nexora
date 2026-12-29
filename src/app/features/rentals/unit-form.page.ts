import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal } from '@angular/core';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { parseRupees } from '../../shared/domain/money';
import { UnitStatus } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { rupeesInput, UNIT_STATUSES } from './rental-labels';
import { RentalsService } from './rentals.service';
import { parseCount, parseFloor, UnitErrors, unitErrors, UnitInput } from './unit-input';

/** Add or edit a unit: code, floor, rooms, area, expected rent and deposit, status. */
@Component({
  selector: 'nx-unit-form',
  imports: [IonContent, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit unit' : 'New unit'" fallback="/rentals" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="nx-field"><label for="uf-prop">Property</label>
            <select id="uf-prop" [value]="propertyId()" (change)="propertyId.set($any($event.target).value); clear('propertyId'); clear('code')" [attr.aria-invalid]="!!errs().propertyId" [attr.aria-describedby]="errs().propertyId ? 'uf-prop-e' : null">
              <option value="">Choose…</option>
              @for (p of svc.properties(); track p.id) { <option [value]="p.id" [selected]="p.id === propertyId()">{{ p.property_name }}</option> }
            </select>
            @if (errs().propertyId; as e) { <span class="err" id="uf-prop-e">{{ e }}</span> }</div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="uf-code">Unit code (required)</label><input id="uf-code" maxlength="30" [value]="code()" (input)="code.set($any($event.target).value); clear('code')" [attr.aria-invalid]="!!errs().code" [attr.aria-describedby]="errs().code ? 'uf-code-e' : null" placeholder="e.g. F2, 101" />
              @if (errs().code; as e) { <span class="err" id="uf-code-e">{{ e }}</span> }</div>
            <div class="nx-field"><label for="uf-house">House / door no.</label><input id="uf-house" maxlength="30" [value]="house()" (input)="house.set($any($event.target).value)" /></div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="uf-floor">Floor</label><input id="uf-floor" [value]="floor()" (input)="floor.set($any($event.target).value); clear('floor')" [attr.aria-invalid]="!!errs().floor" [attr.aria-describedby]="errs().floor ? 'uf-floor-e' : null" placeholder="Ground, 1, 2…" />
              @if (errs().floor; as e) { <span class="err" id="uf-floor-e">{{ e }}</span> }</div>
            <div class="nx-field"><label for="uf-area">Area (sq ft)</label><input id="uf-area" inputmode="numeric" [value]="area()" (input)="area.set($any($event.target).value); clear('area')" [attr.aria-invalid]="!!errs().area" [attr.aria-describedby]="errs().area ? 'uf-area-e' : null" />
              @if (errs().area; as e) { <span class="err" id="uf-area-e">{{ e }}</span> }</div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="uf-bed">Bedrooms</label><input id="uf-bed" inputmode="numeric" [value]="beds()" (input)="beds.set($any($event.target).value); clear('beds')" [attr.aria-invalid]="!!errs().beds" [attr.aria-describedby]="errs().beds ? 'uf-bed-e' : null" />
              @if (errs().beds; as e) { <span class="err" id="uf-bed-e">{{ e }}</span> }</div>
            <div class="nx-field"><label for="uf-bath">Bathrooms</label><input id="uf-bath" inputmode="numeric" [value]="baths()" (input)="baths.set($any($event.target).value); clear('baths')" [attr.aria-invalid]="!!errs().baths" [attr.aria-describedby]="errs().baths ? 'uf-bath-e' : null" />
              @if (errs().baths; as e) { <span class="err" id="uf-bath-e">{{ e }}</span> }</div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="uf-rent">Expected rent (₹)</label><input id="uf-rent" inputmode="decimal" [value]="rent()" (input)="rent.set($any($event.target).value); clear('rent')" [attr.aria-invalid]="!!errs().rent" [attr.aria-describedby]="errs().rent ? 'uf-rent-e' : null" />
              @if (errs().rent; as e) { <span class="err" id="uf-rent-e">{{ e }}</span> }</div>
            <div class="nx-field"><label for="uf-dep">Expected deposit (₹)</label><input id="uf-dep" inputmode="decimal" [value]="deposit()" (input)="deposit.set($any($event.target).value); clear('deposit')" [attr.aria-invalid]="!!errs().deposit" [attr.aria-describedby]="errs().deposit ? 'uf-dep-e' : null" />
              @if (errs().deposit; as e) { <span class="err" id="uf-dep-e">{{ e }}</span> }</div>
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
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Add unit' }}</button>
          @if (!id()) { <button class="nx-btn outline" type="button" [disabled]="busy()" (click)="save(true)">Save and add another unit</button> }
        </form>
      </main>
    </ion-content>
  `,
})
export class UnitFormPage {
  protected readonly svc = inject(RentalsService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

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
  /** What is wrong, by field; shown under each field. */
  protected readonly errs = signal<UnitErrors>({});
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

  /** The message goes away as soon as the field is changed. */
  protected clear(field: keyof UnitInput): void {
    this.error.set(null);
    if (this.errs()[field]) this.errs.update(({ [field]: _, ...rest }) => rest);
  }

  protected async save(another = false): Promise<void> {
    if (this.busy()) return;
    const input: UnitInput = {
      propertyId: this.propertyId(), code: this.code(), floor: this.floor(), area: this.area(), beds: this.beds(), baths: this.baths(), rent: this.rent(), deposit: this.deposit(),
    };
    const taken = this.svc.unitsOf(this.propertyId()).filter(u => u.id !== this.id()).map(u => u.unit_code);
    const errs = unitErrors(input, taken);
    this.errs.set(errs);
    const n = Object.keys(errs).length;
    this.error.set(n ? (n === 1 ? 'Not saved. Please correct the field marked in red.' : `Not saved. Please correct the ${n} fields marked in red.`) : null);
    if (n) return this.showFirstError();
    this.busy.set(true);
    try {
      const u = await this.svc.saveUnit(this.id() ?? null, {
        property_id: this.propertyId(), unit_code: this.code().trim(), house_number: this.house().trim(),
        floor_number: parseFloor(this.floor()) ?? null, bedrooms: parseCount(this.beds()) ?? null, bathrooms: parseCount(this.baths()) ?? null, area_sqft: parseCount(this.area()) ?? null,
        expected_rent: parseRupees(this.rent()) ?? 0, expected_deposit: parseRupees(this.deposit()) ?? 0,
        occupancy_status: this.status(), available_from: this.from() || null, notes: this.notes().trim(),
      });
      if (another) {
        // Units of one building are often alike: rooms, area and rent stay filled in.
        void this.toast.show(`Unit ${u.unit_code} added. Enter the next one.`, 'success');
        this.code.set('');
        this.house.set('');
        this.notes.set('');
        this.focus('#uf-code');
        return;
      }
      void this.toast.show(this.id() ? 'Unit saved' : 'Unit added', 'success');
      void this.nav.navigateBack(['/rentals/unit', u.id]);
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? `Not saved. ${e.message}` : 'Not saved. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }

  private showFirstError(): void {
    this.focus('[aria-invalid="true"]');
  }

  /** After the screen has been updated. */
  private focus(selector: string): void {
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>(selector);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 50);
  }
}
