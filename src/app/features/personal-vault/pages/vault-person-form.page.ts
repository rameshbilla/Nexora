import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../core/ui/toast.service';
import { toIsoDate } from '../../../shared/domain/dates';
import { RELATIONSHIPS } from '../../../shared/domain/personal-vault';
import { VaultPerson, VaultRelationship } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { VaultService } from '../vault.service';

const email = (c: AbstractControl): ValidationErrors | null => (!c.value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(c.value).trim()) ? null : { email: true });
const phone = (c: AbstractControl): ValidationErrors | null => (!c.value || /^\+?[0-9 -]{6,18}$/.test(String(c.value).trim()) ? null : { phone: true });

/** Personal information for you or a family member. Only the name is required. */
@Component({
  selector: 'nx-vault-person-form',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="heading()" fallback="/vault/people" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <fieldset class="group">
            <legend>Who</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="p-name">Name to show</label><input id="p-name" formControlName="display_name" maxlength="80" placeholder="e.g. Amma, Ravi" />
                @if (form.controls.display_name.invalid && form.controls.display_name.touched) { <span class="err">Enter a name.</span> }</div>
              <div class="nx-field"><label for="p-rel">Relationship</label>
                <select id="p-rel" formControlName="relationship">@for (r of rels(); track r[0]) { <option [value]="r[0]">{{ r[1] }}</option> }</select></div>
            </div>
            <div class="nx-field"><label for="p-full">Full name (as on documents)</label><input id="p-full" formControlName="full_name" maxlength="120" /></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="p-dob">Date of birth</label><input id="p-dob" type="date" formControlName="date_of_birth" [max]="today" /></div>
              <div class="nx-field"><label for="p-gender">Gender</label>
                <select id="p-gender" formControlName="gender"><option value="">Not set</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option><option value="undisclosed">Prefer not to say</option></select></div>
            </div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="p-blood">Blood group</label>
                <select id="p-blood" formControlName="blood_group"><option value="">Not set</option>@for (b of bloods; track b) { <option [value]="b">{{ b }}</option> }</select></div>
              <div class="nx-field"><label for="p-nat">Nationality</label><input id="p-nat" formControlName="nationality" maxlength="40" /></div>
            </div>
          </fieldset>
          <fieldset class="group">
            <legend>Contact</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="p-mail">Email</label><input id="p-mail" type="email" formControlName="email" maxlength="120" />
                @if (form.controls.email.invalid && form.controls.email.touched) { <span class="err">Enter a valid email.</span> }</div>
              <div class="nx-field"><label for="p-ph">Mobile</label><input id="p-ph" type="tel" inputmode="tel" formControlName="phone" maxlength="20" />
                @if (form.controls.phone.invalid && form.controls.phone.touched) { <span class="err">Enter a valid number.</span> }</div>
            </div>
            <div class="nx-field"><label for="p-perm">Permanent address</label><textarea id="p-perm" rows="2" formControlName="permanent_address" maxlength="300"></textarea></div>
            <div class="nx-field"><label for="p-cur">Current address</label><textarea id="p-cur" rows="2" formControlName="current_address" maxlength="300"></textarea>
              <button type="button" class="mini" (click)="sameAddress()">Same as permanent</button></div>
          </fieldset>
          <fieldset class="group">
            <legend>Emergency contact</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="p-en">Name</label><input id="p-en" formControlName="emergency_name" maxlength="80" /></div>
              <div class="nx-field"><label for="p-ep">Phone</label><input id="p-ep" type="tel" inputmode="tel" formControlName="emergency_phone" maxlength="20" />
                @if (form.controls.emergency_phone.invalid && form.controls.emergency_phone.touched) { <span class="err">Enter a valid number.</span> }</div>
            </div>
          </fieldset>
          <p class="nx-muted small"><ion-icon name="lock-closed-outline"></ion-icon> Every field except the name is optional. Add only what you want to keep handy.</p>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
          @if (id() && current()?.relationship !== 'self') {
            @if (confirmDelete()) {
              <div class="nx-card" role="alertdialog"><p>Remove {{ current()?.display_name }}? Their documents stay in your vault without a holder; no files are deleted.</p>
                <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()" [disabled]="busy()">Remove</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div></div>
            } @else {
              <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Remove person</button>
            }
          }
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .group { border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 12px; margin: 0; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .group legend { font-weight: 600; font-size: 13.5px; padding: 0 6px; }
    .err { color: var(--nx-danger); font-size: 12px; }
    .small { font-size: 12.5px; display: flex; gap: 6px; align-items: center; margin: 0; }
    .mini { align-self: flex-start; background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 12px var(--nx-font-body); cursor: pointer; }
  `,
})
export class VaultPersonFormPage implements OnInit {
  private readonly svc = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly route = inject(ActivatedRoute);
  readonly id = input<string>();
  readonly today = toIsoDate(new Date());
  readonly bloods = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly current = computed(() => (this.id() ? this.svc.personMap().get(this.id()!) : undefined));
  readonly heading = computed(() => (this.current()?.relationship === 'self' || (!this.id() && this.form.controls.relationship.value === 'self') ? 'My information' : this.id() ? 'Edit person' : 'Add family member'));
  /** Only one "Self". */
  readonly rels = computed(() => (Object.entries(RELATIONSHIPS) as Array<[VaultRelationship, string]>).filter(([k]) => k !== 'self' || !this.svc.self() || this.current()?.relationship === 'self'));

  readonly form = inject(NonNullableFormBuilder).group({
    display_name: ['', [Validators.required, Validators.maxLength(80)]],
    relationship: ['spouse' as VaultRelationship],
    full_name: [''],
    date_of_birth: [''],
    gender: ['' as VaultPerson['gender']],
    blood_group: ['' as VaultPerson['blood_group']],
    email: ['', email],
    phone: ['', phone],
    permanent_address: [''],
    current_address: [''],
    emergency_name: [''],
    emergency_phone: ['', phone],
    nationality: [''],
  });

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    const p = this.current();
    if (p) {
      const { id: _i, user_id: _u, created_at: _c, updated_at: _up, deleted_at: _d, ...rest } = p;
      this.form.patchValue({ ...rest, date_of_birth: p.date_of_birth ?? '' });
      return;
    }
    if (this.id()) return void this.nav.navigateBack('/vault/people');
    if (this.route.snapshot.queryParamMap.get('rel') === 'self' && !this.svc.self()) {
      // Start from the account name only; nothing sensitive is filled in for the user.
      const name = this.auth.profile()?.full_name ?? '';
      this.form.patchValue({ relationship: 'self', display_name: name ? name.split(' ')[0] : 'Me', full_name: name });
    }
  }

  sameAddress(): void {
    this.form.controls.current_address.setValue(this.form.controls.permanent_address.value);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const t = (s: string) => s.trim();
    this.busy.set(true);
    try {
      await this.svc.savePerson(this.id() ?? null, {
        display_name: t(v.display_name),
        relationship: v.relationship,
        full_name: t(v.full_name),
        date_of_birth: v.date_of_birth || null,
        gender: v.gender,
        blood_group: v.blood_group,
        email: t(v.email),
        phone: t(v.phone),
        permanent_address: t(v.permanent_address),
        current_address: t(v.current_address),
        emergency_name: t(v.emergency_name),
        emergency_phone: t(v.emergency_phone),
        nationality: t(v.nationality),
      });
      await this.toast.show('Saved', 'success');
      await this.nav.navigateBack('/vault/people');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.deletePerson(this.id()!);
      await this.toast.show('Removed', 'success');
      await this.nav.navigateBack('/vault/people');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
