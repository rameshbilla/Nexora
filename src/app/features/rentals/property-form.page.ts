import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { RentalPropertyType } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { HouseArtComponent } from './house-art.component';
import { PROPERTY_TYPES } from './rental-labels';
import { RentalsService } from './rentals.service';

/** Add or edit a property: name, code, type, address. */
@Component({
  selector: 'nx-property-form',
  imports: [IonContent, IonIcon, BackHeaderComponent, HouseArtComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="existing() ? 'Edit property' : 'New property'" fallback="/rentals" />
      <main class="nx-page">
        <div class="rn-cover small"><nx-house-art [type]="type()" [seed]="id() ?? name()" /></div>
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="nx-field"><label for="pf-name">Property name</label>
            <input id="pf-name" maxlength="120" [value]="name()" (input)="name.set($any($event.target).value); bad.set(null); error.set(null)" placeholder="e.g. Green Villa" [attr.aria-invalid]="bad() === 'name'" /></div>
          <fieldset class="rn-group"><legend>Type</legend>
            <div class="rn-chips wrap" role="radiogroup" aria-label="Property type">
              @for (t of types; track t.key) {
                <button type="button" role="radio" [class.on]="type() === t.key" [attr.aria-checked]="type() === t.key" (click)="type.set(t.key)">{{ t.label }}</button>
              }
            </div>
          </fieldset>
          <div class="nx-field"><label for="pf-code">Property code (optional)</label>
            <input id="pf-code" maxlength="30" [value]="code()" (input)="code.set($any($event.target).value)" placeholder="e.g. GV-01" /></div>
          <div class="nx-field"><label for="pf-addr">Address</label>
            <textarea id="pf-addr" rows="2" maxlength="400" [value]="address()" (input)="address.set($any($event.target).value)"></textarea></div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="pf-city">City</label><input id="pf-city" maxlength="80" [value]="city()" (input)="city.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="pf-state">State</label><input id="pf-state" maxlength="80" [value]="state()" (input)="state.set($any($event.target).value)" /></div>
          </div>
          <div class="nx-field"><label for="pf-pin">PIN code</label>
            <input id="pf-pin" inputmode="numeric" maxlength="6" [value]="pin()" (input)="pin.set(digits($any($event.target).value)); bad.set(null); error.set(null)" [attr.aria-invalid]="bad() === 'pin'" /></div>
          <div class="nx-field"><label for="pf-desc">Description (optional)</label>
            <textarea id="pf-desc" rows="3" maxlength="2000" [value]="desc()" (input)="desc.set($any($event.target).value)" placeholder="Parking, water, lift, nearby…"></textarea></div>
          @if (error(); as e) { <p class="err" role="alert">{{ e }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : existing() ? 'Save changes' : 'Add property' }}</button>
          @if (existing(); as p) {
            <button class="nx-btn outline" type="button" (click)="toggleArchive()" [disabled]="busy()">
              <ion-icon name="archive-outline"></ion-icon> {{ p.status === 'archived' ? 'Bring back from archive' : 'Archive property' }}
            </button>
            <p class="nx-muted small">Archiving hides nothing: units, agreements and payments stay on record.</p>
          }
        </form>
      </main>
    </ion-content>
  `,
  styles: `.rn-cover.small { height: 150px; } .small { font-size: 12.5px; margin: 0; text-align: center; }`,
})
export class PropertyFormPage {
  private readonly svc = inject(RentalsService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);

  readonly id = input<string>();
  protected readonly types = PROPERTY_TYPES;
  protected readonly existing = computed(() => (this.id() ? this.svc.property(this.id()!) : undefined));

  protected readonly name = signal('');
  protected readonly code = signal('');
  protected readonly type = signal<RentalPropertyType>('independent_house');
  protected readonly address = signal('');
  protected readonly city = signal('');
  protected readonly state = signal('');
  protected readonly pin = signal('');
  protected readonly desc = signal('');
  protected readonly error = signal<string | null>(null);
  /** The field the message is about. */
  protected readonly bad = signal<'name' | 'pin' | null>(null);
  protected readonly busy = signal(false);
  private filled = false;

  constructor() {
    void this.svc.load();
    effect(() => {
      const p = this.existing();
      if (!p || this.filled) return;
      this.filled = true;
      this.name.set(p.property_name);
      this.code.set(p.property_code);
      this.type.set(p.property_type);
      this.address.set(p.address);
      this.city.set(p.city);
      this.state.set(p.state);
      this.pin.set(p.pin_code);
      this.desc.set(p.description);
    });
  }

  protected async save(): Promise<void> {
    if (!this.name().trim()) return this.fail('name', 'Enter the property name.');
    if (this.pin() && !/^\d{6}$/.test(this.pin())) return this.fail('pin', 'PIN code has 6 digits.');
    this.error.set(null);
    this.busy.set(true);
    try {
      const p = await this.svc.saveProperty(this.id() ?? null, {
        property_name: this.name().trim(), property_code: this.code().trim(), property_type: this.type(), address: this.address().trim(),
        city: this.city().trim(), state: this.state().trim(), pin_code: this.pin(), description: this.desc().trim(),
        status: this.existing()?.status ?? 'active', archived_at: this.existing()?.archived_at ?? null,
      });
      void this.toast.show(this.id() ? 'Property saved' : 'Property added', 'success');
      void this.nav.navigateBack(['/rentals/property', p.id]);
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  private fail(field: 'name' | 'pin', message: string): void {
    this.bad.set(field);
    this.error.set(message);
    document.getElementById(`pf-${field}`)?.focus();
  }

  protected digits(v: string): string { return v.replace(/\D/g, '').slice(0, 6); }

  protected async toggleArchive(): Promise<void> {
    const p = this.existing();
    if (!p) return;
    await this.svc.setPropertyArchived(p.id, p.status !== 'archived').catch((e) => this.toast.error(e));
    void this.nav.navigateBack(['/rentals/property', p.id]);
  }
}
