import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { photoToJpeg, recognizeText, textScanAvailable } from '../../core/native/text-scan';
import { ToastService } from '../../core/ui/toast.service';
import { LabelDraft, parseLabel } from '../../shared/domain/medicine-label';
import { DEFAULT_LEADS, DOSAGE_FORMS } from '../../shared/domain/medicines';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { MedicineInput, MedicineService } from './medicine.service';

type Field = Exclude<keyof MedicineInput, 'min_age' | 'max_age' | 'category_id'> | 'min_age' | 'max_age' | 'category_id';
type Form = Record<Field, string>;
const EMPTY: Form = {
  medicine_name: '', generic_name: '', brand_name: '', manufacturer: '', category_id: '', active_ingredients: '', strength: '', dosage_form: '', uses: '', age_restrictions: '', min_age: '', max_age: '',
  side_effects: '', contraindications: '', allergy_warnings: '', pregnancy_warnings: '', drug_interactions: '', prescription_required: 'unknown', otc_status: 'unknown', drug_schedule: '', storage_instructions: '', personal_notes: '',
};
const SAFETY: [Field, string, string][] = [
  ['side_effects', 'Side effects', ''],
  ['contraindications', 'Contraindications', 'Who should not use it'],
  ['allergy_warnings', 'Allergies and warnings', ''],
  ['pregnancy_warnings', 'Pregnancy and breastfeeding warnings', ''],
  ['drug_interactions', 'Drug interactions', 'Names of medicines or ingredients to avoid with it'],
];

/** Add or edit a medicine. Only the name is required. "Scan" reads a label on the phone into a draft. */
@Component({
  selector: 'nx-medicine-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit medicine' : 'Add medicine'" fallback="/medicines" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <p class="md-note"><ion-icon name="information-circle-outline"></ion-icon><span>Copy only what is printed on the pack or leaflet. Leave anything you are not sure of empty. It stays “Unverified” until you check it against a source.</span></p>

          <section class="nx-card md-in" aria-label="Scan the label">
            <b>Scan the label</b>
            <div class="nx-grid-2">
              <label class="nx-btn sm outline" [attr.aria-disabled]="scanning()"><ion-icon name="camera-outline"></ion-icon> Take photo<input type="file" accept="image/*" capture="environment" hidden (change)="scan($event)" [disabled]="scanning()" /></label>
              <label class="nx-btn sm outline"><ion-icon name="image-outline"></ion-icon> Choose photo<input type="file" accept="image/jpeg,image/png,image/webp" hidden (change)="scan($event)" [disabled]="scanning()" /></label>
            </div>
            @if (scanning()) { <p class="md-note" role="status"><ion-icon name="scan-outline"></ion-icon><span>Reading the label…</span></p> }
            <button class="nx-btn sm ghost" type="button" (click)="pasting.set(!pasting())">Type or paste the label text instead</button>
            @if (pasting()) {
              <div class="nx-field"><label for="mf-label">Label text</label><textarea id="mf-label" rows="4" maxlength="4000" [value]="labelText()" (input)="labelText.set($any($event.target).value)"></textarea></div>
              <button class="nx-btn sm" type="button" (click)="fill(labelText())" [disabled]="!labelText().trim()">Fill the form from this text</button>
            }
            <p class="md-note"><ion-icon name="lock-closed-outline"></ion-icon><span>The label is read on this phone. The photo is saved to your private storage only when you save the medicine.</span></p>
            @if (read().length) { <div class="md-warn"><ion-icon name="warning-outline"></ion-icon><span><b>Check every field</b>Read from the label: {{ read().join(', ') }}. Reading can be wrong.</span></div> }
          </section>

          @if (photoUrl(); as p) {
            <img class="md-photo" [src]="p" alt="Medicine photo" />
            <button class="nx-btn sm ghost" type="button" (click)="setPhoto(null)">Remove photo</button>
          }

          <fieldset class="nx-card md-group"><legend class="nx-muted" style="float: left; width: 100%">Basic information</legend>
            <div class="nx-field"><label for="mf-name">Medicine name *</label><input id="mf-name" maxlength="120" autocomplete="off" [value]="v().medicine_name" (input)="set('medicine_name', $event)" /></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="mf-gen">Generic name</label><input id="mf-gen" maxlength="200" [value]="v().generic_name" (input)="set('generic_name', $event)" /></div>
              <div class="nx-field"><label for="mf-brand">Brand name</label><input id="mf-brand" maxlength="120" [value]="v().brand_name" (input)="set('brand_name', $event)" /></div>
              <div class="nx-field"><label for="mf-str">Strength</label><input id="mf-str" maxlength="80" [value]="v().strength" (input)="set('strength', $event)" placeholder="As printed" /></div>
              <div class="nx-field"><label for="mf-form">Dosage form</label><select id="mf-form" (change)="set('dosage_form', $event)"><option value="" [selected]="!v().dosage_form">Not recorded</option>@for (f of forms; track f[0]) { <option [value]="f[0]" [selected]="v().dosage_form === f[0]">{{ f[1] }}</option> }</select></div>
            </div>
            <div class="nx-field"><label for="mf-ing">Active ingredients</label><textarea id="mf-ing" rows="2" maxlength="1000" [value]="v().active_ingredients" (input)="set('active_ingredients', $event)"></textarea></div>
            <div class="nx-field"><label for="mf-man">Manufacturer</label><input id="mf-man" maxlength="160" [value]="v().manufacturer" (input)="set('manufacturer', $event)" /></div>
            <div class="nx-field"><label for="mf-cat">Category</label><select id="mf-cat" (change)="set('category_id', $event)"><option value="" [selected]="!v().category_id">No category</option>@for (c of svc.categories(); track c.id) { <option [value]="c.id" [selected]="v().category_id === c.id">{{ c.name }}</option> }</select></div>
            <div class="nx-field"><label for="mf-use">Medical uses</label><textarea id="mf-use" rows="2" maxlength="2000" [value]="v().uses" (input)="set('uses', $event)" placeholder="English or తెలుగు"></textarea></div>
          </fieldset>

          <fieldset class="nx-card md-group"><legend class="nx-muted" style="float: left; width: 100%">Who can use it</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="mf-min">Minimum age (years)</label><input id="mf-min" type="number" min="0" max="120" step="any" inputmode="decimal" [value]="v().min_age" (input)="set('min_age', $event)" /></div>
              <div class="nx-field"><label for="mf-max">Maximum age (years)</label><input id="mf-max" type="number" min="0" max="120" step="any" inputmode="decimal" [value]="v().max_age" (input)="set('max_age', $event)" /></div>
            </div>
            <div class="nx-field"><label for="mf-age">Age restrictions</label><textarea id="mf-age" rows="2" maxlength="500" [value]="v().age_restrictions" (input)="set('age_restrictions', $event)"></textarea></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="mf-sch">Schedule on the pack (India)</label><select id="mf-sch" (change)="set('drug_schedule', $event)">@for (s of schedules; track s[0]) { <option [value]="s[0]" [selected]="v().drug_schedule === s[0]">{{ s[1] }}</option> }</select></div>
              <div class="nx-field"><label for="mf-rx">Prescription required</label><select id="mf-rx" [disabled]="scheduled()" (change)="set('prescription_required', $event)">@for (s of yesNo; track s[0]) { <option [value]="s[0]" [selected]="(scheduled() ? 'yes' : v().prescription_required) === s[0]">{{ s[1] }}</option> }</select></div>
            </div>
            <div class="nx-field"><label for="mf-otc">OTC availability</label><select id="mf-otc" [disabled]="scheduled()" (change)="set('otc_status', $event)">@for (s of otc; track s[0]) { <option [value]="s[0]" [selected]="(scheduled() ? 'not_otc' : v().otc_status) === s[0]">{{ s[1] }}</option> }</select></div>
            <p class="md-note"><ion-icon name="document-text-outline"></ion-icon><span>In India, Schedule H, H1 and X medicines need a prescription; the schedule is printed on the pack. OTC only describes how it is sold, not whether it is safe for you.</span></p>
          </fieldset>

          <details class="nx-card md-group" [open]="!!id() || moreOpen()"><summary>Safety information</summary>
            <div class="md-in">
              @for (s of safety; track s[0]) { <div class="nx-field"><label [attr.for]="'mf-' + s[0]">{{ s[1] }}</label><textarea [id]="'mf-' + s[0]" rows="2" maxlength="2000" [value]="v()[s[0]]" (input)="set(s[0], $event)" [placeholder]="s[2]"></textarea></div> }
              <div class="nx-field"><label for="mf-store">Storage instructions</label><textarea id="mf-store" rows="2" maxlength="500" [value]="v().storage_instructions" (input)="set('storage_instructions', $event)"></textarea></div>
            </div></details>

          @if (!id()) {
            <section class="nx-card md-in">
              <label class="md-check"><input type="checkbox" [checked]="addPack()" (change)="addPack.set($any($event.target).checked)" /> <span><b>Add a pack to my cabinet</b><br /><span class="nx-muted">With its expiry date, for reminders</span></span></label>
              @if (addPack()) {
                <div class="nx-grid-2">
                  <div class="nx-field"><label for="mf-exp">Expiry date</label><input id="mf-exp" type="date" [value]="expiry()" (input)="expiry.set($any($event.target).value)" /></div>
                  <div class="nx-field"><label for="mf-batch">Batch number</label><input id="mf-batch" maxlength="60" [value]="batch()" (input)="batch.set($any($event.target).value)" /></div>
                  <div class="nx-field"><label for="mf-qty">Quantity</label><input id="mf-qty" type="number" min="0" step="any" inputmode="decimal" [value]="qty()" (input)="qty.set($any($event.target).value)" /></div>
                  <div class="nx-field"><label for="mf-who">For</label><select id="mf-who" (change)="who.set($any($event.target).value)"><option value="">Everyone</option>@for (p of svc.persons(); track p.id) { <option [value]="p.id">{{ p.display_name }}</option> }</select></div>
                </div>
              }
            </section>
          }

          <div class="nx-field"><label for="mf-notes">Personal notes</label><textarea id="mf-notes" rows="2" maxlength="2000" [value]="v().personal_notes" (input)="set('personal_notes', $event)"></textarea></div>
          @if (recheck()) { <p class="md-note"><ion-icon name="shield-outline"></ion-icon><span>This record was checked against a source. Changing medical facts will ask for a new check.</span></p> }
          @if (error(); as e) { <p class="md-err" role="alert">{{ e }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save medicine' }}</button>
        </form>
      </main>
    </ion-content>
  `,
})
export class MedicineFormPage {
  readonly svc = inject(MedicineService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);
  readonly id = input<string>();

  readonly forms = DOSAGE_FORMS;
  readonly safety = SAFETY;
  readonly schedules = [['', 'Not printed / not recorded'], ['G', 'Schedule G'], ['H', 'Schedule H'], ['H1', 'Schedule H1'], ['X', 'Schedule X']];
  readonly yesNo = [['unknown', 'Not recorded'], ['yes', 'Yes'], ['no', 'No']];
  readonly otc = [['unknown', 'Not recorded'], ['otc', 'Sold over the counter (OTC)'], ['not_otc', 'Not sold over the counter']];

  readonly v = signal<Form>({ ...EMPTY });
  readonly addPack = signal(true);
  readonly expiry = signal('');
  readonly batch = signal('');
  readonly qty = signal('1');
  readonly who = signal('');
  readonly pasting = signal(false);
  readonly labelText = signal('');
  readonly read = signal<string[]>([]);
  readonly scanning = signal(false);
  readonly moreOpen = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly photoUrl = signal<string | null>(null);
  /** undefined: leave the saved photo; null: remove it. */
  private photo: File | null | undefined;
  private filled = false;
  /** A record already created by a save whose later step failed: saving again must not create it twice. */
  private createdId: string | null = null;

  readonly scheduled = computed(() => ['H', 'H1', 'X'].includes(this.v().drug_schedule));
  readonly recheck = computed(() => !!this.id() && this.svc.medicine(this.id()!)?.verification_status === 'verified');

  constructor() {
    void this.svc.load();
    effect(() => {
      const m = this.id() ? this.svc.medicine(this.id()!) : undefined;
      if (!m || this.filled) return;
      this.filled = true;
      this.v.set(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, String((m as unknown as Record<string, unknown>)[k] ?? '')])) as Form);
      const doc = this.svc.photoDoc(m);
      if (doc) void this.svc.photoUrl(doc).then((u) => this.photo === undefined && this.photoUrl.set(u), () => undefined);
    });
  }

  set(k: Field, ev: Event): void {
    const value = (ev.target as HTMLInputElement).value;
    this.v.update((f) => ({ ...f, [k]: value }));
  }

  setPhoto(file: File | null): void {
    const old = this.photoUrl();
    if (old?.startsWith('blob:')) URL.revokeObjectURL(old);
    this.photo = file;
    this.photoUrl.set(file ? URL.createObjectURL(file) : null);
  }

  async scan(ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    this.setPhoto(file);
    if (!textScanAvailable()) {
      this.pasting.set(true);
      return void this.toast.show('Photo added. Reading labels works in the Android app; type the label text here instead.', 'info');
    }
    this.scanning.set(true);
    try {
      const text = await recognizeText(await photoToJpeg(file));
      if (!text.trim()) return void this.toast.show('No text found. Try a sharper photo, or type the label text.', 'info');
      this.labelText.set(text.slice(0, 4000));
      this.fill(text);
    } catch {
      this.pasting.set(true);
      void this.toast.show('The label could not be read. The first scan needs the internet once; you can also type the text.', 'error');
    } finally {
      this.scanning.set(false);
    }
  }

  /** Puts what the label says into empty fields only: nothing the user typed is replaced. */
  fill(text: string): void {
    const d = parseLabel(text);
    const read: string[] = [];
    const put = (k: Field & keyof LabelDraft, label: string, empty = '') => {
      const val = d[k];
      if (!val || this.v()[k] !== empty) return;
      this.v.update((f) => ({ ...f, [k]: val }));
      read.push(label);
    };
    put('medicine_name', 'name');
    put('active_ingredients', 'ingredients');
    put('strength', 'strength');
    put('dosage_form', 'form');
    put('manufacturer', 'manufacturer');
    put('drug_schedule', 'schedule');
    put('prescription_required', 'prescription need', 'unknown');
    if (d.expiry_date && !this.expiry() && !this.id()) (this.expiry.set(d.expiry_date), read.push('expiry date'));
    if (d.batch_number && !this.batch() && !this.id()) (this.batch.set(d.batch_number), read.push('batch number'));
    this.read.set(read);
    if (!read.length) void this.toast.show('Nothing new was recognised in this text.', 'info');
  }

  async save(): Promise<void> {
    const f = this.v();
    const num = (s: string) => (s.trim() === '' ? null : Number(s));
    const [min, max, qty] = [num(f.min_age), num(f.max_age), num(this.qty()) ?? 0];
    const bad = (n: number | null) => n !== null && (!Number.isFinite(n) || n < 0 || n > 120);
    if (!f.medicine_name.trim()) return this.error.set('Enter the medicine name.');
    if (bad(min) || bad(max)) return this.error.set('Ages must be between 0 and 120.');
    if (min !== null && max !== null && max < min) return this.error.set('The maximum age is below the minimum age.');
    if (!this.scheduled() && f.otc_status === 'otc' && f.prescription_required === 'yes') return this.error.set('It cannot be both OTC and prescription only. Check the pack.');
    const pack = !this.id() && this.addPack();
    if (pack && (!Number.isFinite(qty) || qty < 0)) return this.error.set('Enter a valid quantity.');
    this.error.set(null);
    this.busy.set(true);
    try {
      const text = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.trim()]));
      const row = { ...text, category_id: f.category_id || null, min_age: min, max_age: max } as unknown as MedicineInput;
      const created = !this.id() && !this.createdId;
      const m = await this.svc.save(this.id() ?? this.createdId, row);
      if (!this.id()) this.createdId = m.id;
      const problems: string[] = [];
      if (this.photo !== undefined) await this.svc.setPhoto(m.id, this.photo).catch(() => problems.push('the photo'));
      if (pack) {
        const r = await this.svc
          .saveStock(null, { medicine_id: m.id, quantity: qty, unit: '', purchase_date: null, expiry_date: this.expiry() || null, batch_number: this.batch().trim(), storage_location: '', family_member_id: this.who() || null, personal_notes: '', reminders_on: true, reminder_days: [...DEFAULT_LEADS] })
          .catch(() => null);
        if (!r) problems.push('the cabinet pack');
        else if (!r.remindersOk) problems.push('the reminders');
      }
      void this.toast.show(problems.length ? `Medicine saved, but not ${problems.join(' or ')}. Add it from the medicine's page.` : created ? 'Medicine saved' : 'Changes saved', problems.length ? 'error' : 'success');
      void this.nav.navigateBack(['/medicines', m.id]);
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
