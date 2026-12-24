import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { RentalsService } from './rentals.service';

const ID_TYPES = ['Aadhaar', 'PAN', 'Driving licence', 'Voter ID', 'Passport', 'Other'];

/** Add or edit a tenant. Only the last 4 characters of an ID proof are kept. */
@Component({
  selector: 'nx-rental-tenant-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="existing() ? 'Edit tenant' : 'New tenant'" fallback="/rentals/tenants" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="nx-field"><label for="tf-name">Full name</label><input id="tf-name" maxlength="120" [value]="name()" (input)="name.set($any($event.target).value)" autocomplete="off" /></div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="tf-mob">Mobile</label><input id="tf-mob" inputmode="tel" maxlength="15" [value]="mobile()" (input)="mobile.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="tf-alt">Alternate mobile</label><input id="tf-alt" inputmode="tel" maxlength="15" [value]="alt()" (input)="alt.set($any($event.target).value)" /></div>
          </div>
          <div class="nx-field"><label for="tf-email">Email (optional)</label><input id="tf-email" type="email" maxlength="160" [value]="email()" (input)="email.set($any($event.target).value)" /></div>
          <div class="nx-field"><label for="tf-occ">Occupation (optional)</label><input id="tf-occ" maxlength="80" [value]="occupation()" (input)="occupation.set($any($event.target).value)" /></div>
          <div class="nx-field"><label for="tf-addr">Permanent address (optional)</label><textarea id="tf-addr" rows="2" maxlength="400" [value]="address()" (input)="address.set($any($event.target).value)"></textarea></div>

          <fieldset class="rn-group"><legend>ID proof</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="tf-idt">Type</label>
                <select id="tf-idt" [value]="idType()" (change)="idType.set($any($event.target).value)">
                  <option value="">None</option>@for (t of idTypes; track t) { <option [value]="t">{{ t }}</option> }
                </select></div>
              <div class="nx-field"><label for="tf-id4">Last 4 characters</label><input id="tf-id4" maxlength="4" autocomplete="off" [value]="idLast4()" (input)="idLast4.set($any($event.target).value)" /></div>
            </div>
            <p class="rn-note"><ion-icon name="lock-closed-outline"></ion-icon><span>Only the last 4 characters are saved, enough to match the card without storing the full number.</span></p>
          </fieldset>

          <fieldset class="rn-group"><legend>Emergency contact</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="tf-en">Name</label><input id="tf-en" maxlength="120" [value]="emName()" (input)="emName.set($any($event.target).value)" /></div>
              <div class="nx-field"><label for="tf-em">Mobile</label><input id="tf-em" inputmode="tel" maxlength="15" [value]="emMobile()" (input)="emMobile.set($any($event.target).value)" /></div>
            </div>
          </fieldset>
          <div class="nx-field"><label for="tf-notes">Notes (optional)</label><textarea id="tf-notes" rows="2" maxlength="2000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>
          @if (error(); as e) { <p class="err" role="alert">{{ e }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : existing() ? 'Save changes' : 'Add tenant' }}</button>
        </form>
      </main>
    </ion-content>
  `,
})
export class RentalTenantFormPage {
  private readonly svc = inject(RentalsService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);
  readonly id = input<string>();
  protected readonly idTypes = ID_TYPES;
  protected readonly existing = computed(() => (this.id() ? this.svc.tenant(this.id()!) : undefined));

  protected readonly name = signal('');
  protected readonly mobile = signal('');
  protected readonly alt = signal('');
  protected readonly email = signal('');
  protected readonly occupation = signal('');
  protected readonly address = signal('');
  protected readonly idType = signal('');
  protected readonly idLast4 = signal('');
  protected readonly emName = signal('');
  protected readonly emMobile = signal('');
  protected readonly notes = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private filled = false;

  constructor() {
    void this.svc.load();
    effect(() => {
      const t = this.existing();
      if (!t || this.filled) return;
      this.filled = true;
      this.name.set(t.full_name);
      this.mobile.set(t.mobile_number);
      this.alt.set(t.alternate_mobile);
      this.email.set(t.email);
      this.occupation.set(t.occupation);
      this.address.set(t.permanent_address);
      this.idType.set(t.id_proof_type);
      this.idLast4.set(t.id_proof_last4);
      this.emName.set(t.emergency_contact_name);
      this.emMobile.set(t.emergency_contact_mobile);
      this.notes.set(t.notes);
    });
  }

  protected async save(): Promise<void> {
    if (!this.name().trim()) return this.error.set('Enter the tenant’s name.');
    const mob = this.mobile().replace(/[\s-]/g, '');
    if (mob && !/^\+?\d{10,13}$/.test(mob)) return this.error.set('Check the mobile number.');
    if (this.email() && !/^\S+@\S+\.\S+$/.test(this.email())) return this.error.set('Check the email.');
    this.error.set(null);
    this.busy.set(true);
    try {
      const t = await this.svc.saveTenant(this.id() ?? null, {
        full_name: this.name().trim(), mobile_number: mob, alternate_mobile: this.alt().replace(/[\s-]/g, ''), email: this.email().trim(),
        permanent_address: this.address().trim(), occupation: this.occupation().trim(), id_proof_type: this.idType(), id_proof_last4: this.idLast4(),
        emergency_contact_name: this.emName().trim(), emergency_contact_mobile: this.emMobile().replace(/[\s-]/g, ''), notes: this.notes().trim(),
      });
      void this.toast.show(this.id() ? 'Tenant saved' : 'Tenant added', 'success');
      void this.nav.navigateBack(['/rentals/tenant', t.id]);
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
