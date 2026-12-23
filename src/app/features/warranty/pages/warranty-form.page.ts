import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { longDate, toIsoDate } from '../../../shared/domain/dates';
import { parseRupees } from '../../../shared/domain/money';
import { DEFAULT_REMINDER_DAYS, DOC_ROLES, durationLabel, expiryFrom, guessRole, monthsBetween, normalizeReminderDays, normalizeVehicleNumber, uploadError, WARRANTY_CATEGORIES, WARRANTY_TYPES } from '../../../shared/domain/warranty';
import { StoredDocument, WarrantyCategory, WarrantyDocRole, WarrantyType } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { errorText, rupeeAmount } from '../../../shared/validators/validators';
import { FileDropComponent } from '../components/file-drop.component';
import { ProductInput, WarrantyDraft, WarrantyService } from '../warranty.service';

const DURATIONS = [3, 6, 12, 18, 24, 36, 48, 60, 84, 120];

const dateOrder = (g: AbstractControl): ValidationErrors | null => {
  const purchase = g.get('purchase_date')?.value as string;
  const start = g.get('warranty_start')?.value as string;
  const end = g.get('warranty_expiry')?.value as string;
  if (start && end && end < start) return { endBeforeStart: true };
  if (purchase && end && end < purchase) return { endBeforePurchase: true };
  return null;
};

const optionalEmail = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  return !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : { email: true };
};

const optionalUrl = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  return !v || /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(v) ? null : { url: true };
};

/** Fields "Scan invoice" can fill, with the label shown in the review list. */
const SCANNED: Array<[keyof WarrantyDraft, string]> = [
  ['name', 'Product'], ['brand', 'Brand'], ['model_number', 'Model'], ['serial_number', 'Serial'], ['category', 'Category'],
  ['purchase_date', 'Purchase date'], ['purchase_price', 'Price'], ['seller_name', 'Seller'], ['invoice_number', 'Invoice no.'],
  ['warranty_provider', 'Warranty by'], ['warranty_type', 'Warranty type'], ['warranty_start', 'Warranty start'], ['warranty_expiry', 'Warranty end'], ['warranty_months', 'Duration'],
];

@Component({
  selector: 'nx-warranty-form',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, FileDropComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit product' : 'Add product'" [fallback]="id() ? '/warranties/' + id() : '/warranties'" />
      <main class="nx-page">
        @if (!id()) {
          @if (askConsent()) {
            <section class="nx-card consent" role="dialog" aria-labelledby="ai-h">
              <h2 id="ai-h"><ion-icon name="sparkles"></ion-icon> Read the invoice with AI?</h2>
              <p>Your file is saved privately in your account, then sent from our server to Claude (Anthropic's AI) only to read the product and warranty details. It is not used to train AI models.</p>
              <p>Nothing is saved to your products until you check the details and tap Save. You can switch AI off any time in Settings → Privacy.</p>
              <div class="nx-grid-2">
                <button class="nx-btn" type="button" (click)="allowAndScan()" [disabled]="scanning()">Allow and scan</button>
                <button class="nx-btn outline" type="button" (click)="cancelConsent()">Not now</button>
              </div>
            </section>
          } @else {
            <nx-file-drop [multiple]="false" [busy]="scanning()" icon="scan-outline" label="Scan invoice or warranty card" busyLabel="Reading your document…"
              hint="PDF or photo (JPG, PNG, WEBP) up to 15 MB. AI fills in the form; you check it before saving." (files)="startScan($event[0])" />
          }
        }

        @if (scanned().length) {
          <section class="nx-banner info review" aria-live="polite">
            <ion-icon name="sparkles"></ion-icon>
            <span><b>Found on {{ scannedFile() }}:</b> {{ scanned().join(', ') }}. Fields marked <i class="ai">AI</i> came from the document, so please check each one. Empty fields were not on it.</span>
          </section>
        } @else if (scanEmpty()) {
          <div class="nx-banner warn"><ion-icon name="alert-circle-outline"></ion-icon><span>We couldn't find product details in that file. It is attached; please fill in the form.</span></div>
        }

        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <fieldset class="group">
            <legend>Product</legend>
            <div class="nx-field"><label for="w-name">Product name @if (ai('name')) { <i class="ai">AI</i> }</label>
              <input id="w-name" formControlName="name" placeholder="e.g. Samsung 55&quot; 4K TV" maxlength="100" />
              @if (err('name', 'Product name'); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="w-brand">Brand @if (ai('brand')) { <i class="ai">AI</i> }</label><input id="w-brand" formControlName="brand" maxlength="60" /></div>
              <div class="nx-field"><label for="w-cat">Category @if (ai('category')) { <i class="ai">AI</i> }</label>
                <select id="w-cat" formControlName="category">@for (c of categories; track c[0]) { <option [value]="c[0]">{{ c[1].label }}</option> }</select></div>
            </div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="w-model">Model number @if (ai('model_number')) { <i class="ai">AI</i> }</label><input id="w-model" formControlName="model_number" maxlength="60" autocapitalize="characters" /></div>
              <div class="nx-field"><label for="w-serial">{{ isVehicle() ? 'Chassis / engine no.' : 'Serial / IMEI' }} @if (ai('serial_number')) { <i class="ai">AI</i> }</label><input id="w-serial" formControlName="serial_number" maxlength="80" autocapitalize="characters" /></div>
            </div>
            @if (isVehicle() || form.controls.vehicle_number.value) {
              <div class="nx-field"><label for="w-vehicle">Vehicle number</label>
                <input id="w-vehicle" formControlName="vehicle_number" placeholder="e.g. TS 09 AB 1234" maxlength="20" autocapitalize="characters" autocomplete="off" />
                @if (err('vehicle_number', 'Vehicle number'); as m) { <span class="err">{{ m }}</span> }</div>
            }
          </fieldset>

          <fieldset class="group">
            <legend>Purchase</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="w-pdate">Purchase date @if (ai('purchase_date')) { <i class="ai">AI</i> }</label><input id="w-pdate" type="date" formControlName="purchase_date" [max]="today" /></div>
              <div class="nx-field"><label for="w-price">Price (₹) @if (ai('purchase_price')) { <i class="ai">AI</i> }</label><input id="w-price" formControlName="purchase_price" inputmode="decimal" />
                @if (err('purchase_price', 'Price'); as m) { <span class="err">{{ m }}</span> }</div>
            </div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="w-seller">Seller / store @if (ai('seller_name')) { <i class="ai">AI</i> }</label><input id="w-seller" formControlName="seller_name" maxlength="100" /></div>
              <div class="nx-field"><label for="w-inv">Invoice number @if (ai('invoice_number')) { <i class="ai">AI</i> }</label><input id="w-inv" formControlName="invoice_number" maxlength="60" /></div>
            </div>
            <div class="nx-field"><label for="w-scon">Seller contact</label><input id="w-scon" formControlName="seller_contact" maxlength="120" placeholder="Phone, email or address" /></div>
          </fieldset>

          <fieldset class="group">
            <legend>Warranty</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="w-prov">Provided by @if (ai('warranty_provider')) { <i class="ai">AI</i> }</label><input id="w-prov" formControlName="warranty_provider" maxlength="100" placeholder="Brand, seller, insurer…" /></div>
              <div class="nx-field"><label for="w-type">Type @if (ai('warranty_type')) { <i class="ai">AI</i> }</label>
                <select id="w-type" formControlName="warranty_type">@for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1] }}</option> }</select></div>
            </div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="w-start">Starts on @if (ai('warranty_start')) { <i class="ai">AI</i> }</label><input id="w-start" type="date" formControlName="warranty_start" (change)="recalc()" /></div>
              <div class="nx-field"><label for="w-months">Duration @if (ai('warranty_months')) { <i class="ai">AI</i> }</label>
                <select id="w-months" formControlName="warranty_months" (change)="recalc()">
                  <option value="">Not set</option>
                  @for (m of durations(); track m) { <option [value]="m">{{ label(m) }}</option> }
                </select></div>
            </div>
            <div class="nx-field"><label for="w-end">Ends on (expiry) @if (ai('warranty_expiry')) { <i class="ai">AI</i> }</label><input id="w-end" type="date" formControlName="warranty_expiry" (change)="syncMonths()" />
              @if (form.hasError('endBeforeStart')) { <span class="err">The end date can't be before the start date.</span> }
              @else if (form.hasError('endBeforePurchase')) { <span class="err">The end date can't be before the purchase date.</span> }
              @else if (!form.value.warranty_expiry) { <span class="nx-muted small">Pick a start date and duration to fill this in, or enter the date printed on the card.</span> }
              @else { <span class="nx-muted small">Covered until {{ long(form.value.warranty_expiry!) }}</span> }</div>
            <div class="nx-field"><label for="w-cov">What's covered</label><textarea id="w-cov" formControlName="coverage" rows="3" maxlength="1000" placeholder="e.g. Parts and labour; panel covered 2 extra years"></textarea></div>
          </fieldset>

          <fieldset class="group">
            <legend>Support contact</legend>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="w-sph">Phone</label><input id="w-sph" type="tel" formControlName="support_phone" maxlength="40" inputmode="tel" /></div>
              <div class="nx-field"><label for="w-sem">Email</label><input id="w-sem" type="email" formControlName="support_email" maxlength="120" />
                @if (form.controls.support_email.invalid && form.controls.support_email.touched) { <span class="err">Enter a valid email.</span> }</div>
            </div>
            <div class="nx-field"><label for="w-surl">Website / service page</label><input id="w-surl" type="url" formControlName="support_url" maxlength="300" />
              @if (form.controls.support_url.invalid && form.controls.support_url.touched) { <span class="err">Enter a valid web address.</span> }</div>
            <div class="nx-field"><label for="w-notes">Notes</label><textarea id="w-notes" formControlName="notes" rows="2" maxlength="1000"></textarea></div>
          </fieldset>

          <fieldset class="group">
            <legend>Reminders</legend>
            <label class="tg"><input type="checkbox" role="switch" [checked]="remindersOn()" (change)="remindersOn.set($any($event.target).checked)" /> Remind me before the warranty ends</label>
            @if (remindersOn()) {
              <div class="days" role="group" aria-label="Days before expiry">
                @for (d of dayOptions(); track d) {
                  <button type="button" [class.on]="days().includes(d)" [attr.aria-pressed]="days().includes(d)" (click)="toggleDay(d)">{{ dayLabel(d) }}</button>
                }
              </div>
              <div class="addday">
                <input type="number" min="0" max="366" inputmode="numeric" placeholder="Other: days before" #custom aria-label="Custom days before expiry" />
                <button class="nx-btn sm outline" type="button" (click)="addDay(custom.value); custom.value = ''">Add</button>
              </div>
            }
          </fieldset>

          @if (!id()) {
            <fieldset class="group">
              <legend>Documents</legend>
              @if (scanDoc(); as d) {
                <div class="pend"><ion-icon name="document-attach-outline"></ion-icon><span>{{ d.file_name }}</span><small class="nx-muted">Purchase invoice · scanned</small></div>
              }
              @for (p of pending(); track $index) {
                <div class="pend">
                  <ion-icon [name]="p.file.type === 'application/pdf' ? 'document-text-outline' : 'image-outline'"></ion-icon>
                  <span>{{ p.file.name }}</span>
                  <select [value]="p.role" (change)="setPendingRole($index, $any($event.target).value)" [attr.aria-label]="'Type of ' + p.file.name">
                    @for (r of roles; track r[0]) { <option [value]="r[0]">{{ r[1] }}</option> }
                  </select>
                  <button type="button" class="x" (click)="removePending($index)" [attr.aria-label]="'Remove ' + p.file.name"><ion-icon name="close"></ion-icon></button>
                </div>
              }
              <nx-file-drop label="Add invoices, warranty cards, receipts" (files)="addPending($event)" />
            </fieldset>
          }

          <button class="nx-btn" type="submit" [disabled]="busy() || scanning()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save product' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .group { border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 12px; margin: 0; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .group legend { font-weight: 600; font-size: 13.5px; padding: 0 6px; }
    .small { font-size: 12px; }
    .ai { font-style: normal; font-size: 10px; font-weight: 700; color: var(--nx-primary); background: var(--nx-primary-soft); border-radius: 6px; padding: 1px 5px; margin-left: 4px; vertical-align: middle; }
    .consent h2 { display: flex; gap: 8px; align-items: center; font-size: 16px; margin: 0 0 8px; }
    .consent h2 ion-icon { color: var(--nx-primary); }
    .consent p { font-size: 13px; color: var(--nx-muted); margin: 0 0 8px; }
    .review span { font-size: 13px; }
    .tg { display: inline-flex; gap: 8px; align-items: center; font-size: 14px; cursor: pointer; }
    .tg input { width: 36px; height: 20px; accent-color: var(--nx-primary); }
    .days { display: flex; flex-wrap: wrap; gap: 8px; }
    .days button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .days button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .addday { display: flex; gap: 8px; align-items: center; }
    .addday input { flex: 1; min-width: 0; border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 8px 12px; font: 400 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); }
    .pend { display: flex; gap: 8px; align-items: center; font-size: 13px; min-width: 0; }
    .pend > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pend ion-icon { color: var(--nx-primary); flex: none; font-size: 18px; }
    .pend select { max-width: 150px; border: 1px solid var(--nx-line); border-radius: 10px; padding: 4px 6px; font-size: 12px; background: var(--nx-surface); color: var(--nx-ink); }
    .pend .x { border: 0; background: none; color: var(--nx-muted); cursor: pointer; display: grid; place-items: center; padding: 4px; }
  `,
})
export class WarrantyFormPage implements OnInit {
  private readonly svc = inject(WarrantyService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  /** Present when editing (`/warranties/:id/edit`). */
  readonly id = input<string>();
  readonly today = toIsoDate(new Date());
  readonly categories = Object.entries(WARRANTY_CATEGORIES) as Array<[WarrantyCategory, (typeof WARRANTY_CATEGORIES)[WarrantyCategory]]>;
  readonly types = Object.entries(WARRANTY_TYPES) as Array<[WarrantyType, string]>;
  readonly roles = Object.entries(DOC_ROLES) as Array<[WarrantyDocRole, string]>;
  readonly busy = signal(false);
  readonly scanning = signal(false);
  readonly askConsent = signal(false);
  private consentFile: File | null = null;
  /** Fields filled by the scan, by form control name. */
  readonly aiFields = signal<ReadonlySet<string>>(new Set());
  readonly scanned = signal<string[]>([]);
  readonly scanEmpty = signal(false);
  readonly scanDoc = signal<StoredDocument | null>(null);
  readonly scannedFile = computed(() => this.scanDoc()?.file_name ?? 'your document');
  readonly pending = signal<Array<{ file: File; role: WarrantyDocRole }>>([]);
  readonly remindersOn = signal(true);
  readonly days = signal<number[]>([...DEFAULT_REMINDER_DAYS]);
  readonly dayOptions = computed(() => normalizeReminderDays([...DEFAULT_REMINDER_DAYS, ...this.days()]));
  private readonly extraMonths = signal<number | null>(null);
  readonly durations = computed(() => {
    const x = this.extraMonths();
    return x && !DURATIONS.includes(x) ? [...DURATIONS, x].sort((a, b) => a - b) : DURATIONS;
  });

  readonly form = inject(NonNullableFormBuilder).group(
    {
      name: ['', [Validators.required, Validators.maxLength(100)]],
      brand: [''],
      model_number: [''],
      serial_number: [''],
      vehicle_number: ['', [Validators.maxLength(20), Validators.pattern(/^[A-Za-z0-9 -]*$/)]],
      category: ['other' as WarrantyCategory],
      purchase_date: [''],
      purchase_price: ['', rupeeAmount],
      seller_name: [''],
      seller_contact: [''],
      invoice_number: [''],
      warranty_provider: [''],
      warranty_type: ['manufacturer' as WarrantyType],
      warranty_start: [''],
      warranty_months: [''],
      warranty_expiry: [''],
      coverage: [''],
      support_phone: [''],
      support_email: ['', optionalEmail],
      support_url: ['', optionalUrl],
      notes: [''],
    },
    { validators: dateOrder },
  );

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (!id) return;
    await this.svc.load();
    const p = this.svc.view(id)?.product;
    if (!p) {
      await this.toast.show('Product not found.', 'error');
      await this.nav.navigateBack('/warranties');
      return;
    }
    if (p.warranty_months) this.extraMonths.set(p.warranty_months);
    this.form.patchValue({
      name: p.name,
      brand: p.brand,
      model_number: p.model_number,
      serial_number: p.serial_number,
      vehicle_number: p.vehicle_number ?? '',
      category: p.category,
      purchase_date: p.purchase_date ?? '',
      purchase_price: p.purchase_price === null ? '' : String(p.purchase_price / 100),
      seller_name: p.seller_name,
      seller_contact: p.seller_contact,
      invoice_number: p.invoice_number,
      warranty_provider: p.warranty_provider,
      warranty_type: p.warranty_type,
      warranty_start: p.warranty_start ?? '',
      warranty_months: p.warranty_months ? String(p.warranty_months) : '',
      warranty_expiry: p.warranty_expiry ?? '',
      coverage: p.coverage,
      support_phone: p.support_phone,
      support_email: p.support_email,
      support_url: p.support_url,
      notes: p.notes,
    });
    this.remindersOn.set(p.reminders_on);
    this.days.set(normalizeReminderDays(p.reminder_days));
  }

  err(name: keyof typeof this.form.controls, label: string) {
    return errorText(this.form.controls[name], label);
  }

  /** Vehicles get a registration number field. */
  isVehicle(): boolean {
    return this.form.controls.category.value === 'vehicle';
  }

  ai(name: string): boolean {
    return this.aiFields().has(name);
  }

  label(m: number): string {
    return durationLabel(m);
  }

  long(iso: string): string {
    return longDate(iso);
  }

  dayLabel(d: number): string {
    return d === 0 ? 'On the day' : d === 1 ? '1 day' : `${d} days`;
  }

  /** Start date or duration changed: the end date follows. */
  recalc(): void {
    const v = this.form.getRawValue();
    const end = expiryFrom(v.warranty_start, Number(v.warranty_months) || null);
    if (end) this.form.controls.warranty_expiry.setValue(end);
  }

  /** End date typed in: pick the matching duration when it is a whole number of months. */
  syncMonths(): void {
    const v = this.form.getRawValue();
    const m = monthsBetween(v.warranty_start, v.warranty_expiry);
    if (m) this.extraMonths.set(m);
    this.form.controls.warranty_months.setValue(m ? String(m) : '');
  }

  toggleDay(d: number): void {
    this.days.set(this.days().includes(d) ? this.days().filter((x) => x !== d) : normalizeReminderDays([...this.days(), d]));
  }

  addDay(raw: string): void {
    const d = Number(raw);
    if (!Number.isInteger(d) || d < 0 || d > 366) {
      void this.toast.show('Enter whole days between 0 and 366.', 'error');
      return;
    }
    this.days.set(normalizeReminderDays([...this.days(), d]));
  }

  addPending(files: File[]): void {
    const ok: Array<{ file: File; role: WarrantyDocRole }> = [];
    for (const f of files) {
      const e = uploadError(f);
      if (e) void this.toast.show(e, 'error');
      else ok.push({ file: f, role: guessRole(f.name) });
    }
    this.pending.set([...this.pending(), ...ok]);
  }

  setPendingRole(i: number, role: WarrantyDocRole): void {
    this.pending.set(this.pending().map((p, j) => (j === i ? { ...p, role } : p)));
  }

  removePending(i: number): void {
    this.pending.set(this.pending().filter((_, j) => j !== i));
  }

  // ---------------------------------------------------------------- scan

  async startScan(file: File | undefined): Promise<void> {
    if (!file) return;
    const e = uploadError(file);
    if (e) return void this.toast.show(e, 'error');
    try {
      if (!(await this.svc.aiAllowed())) {
        this.consentFile = file;
        this.askConsent.set(true);
        return;
      }
    } catch (err) {
      return void this.toast.error(err);
    }
    await this.scan(file);
  }

  async allowAndScan(): Promise<void> {
    const file = this.consentFile;
    try {
      await this.svc.allowAi();
    } catch (err) {
      return void this.toast.error(err);
    }
    this.askConsent.set(false);
    this.consentFile = null;
    if (file) await this.scan(file);
  }

  cancelConsent(): void {
    this.askConsent.set(false);
    this.consentFile = null;
    void this.toast.show('Okay. Fill in the details yourself; you can attach the invoice below.', 'info');
  }

  private async scan(file: File): Promise<void> {
    this.scanning.set(true);
    this.scanned.set([]);
    this.scanEmpty.set(false);
    try {
      const { result, document } = await this.svc.scan(file);
      this.scanDoc.set(document);
      if (result.status === 'needs_review' && result.draft) this.apply(result.draft);
      else this.scanEmpty.set(true);
    } catch (err) {
      await this.toast.error(err, err instanceof Error ? err.message : undefined);
    } finally {
      this.scanning.set(false);
    }
  }

  /** Puts only the values the document actually had into the form; the rest is left as it was. */
  private apply(d: WarrantyDraft): void {
    const filled = new Set<string>();
    const found: string[] = [];
    const set = (key: keyof typeof this.form.controls, value: string) => {
      this.form.controls[key].setValue(value as never);
      this.form.controls[key].markAsTouched();
      filled.add(key);
    };
    for (const [key, lbl] of SCANNED) {
      const v = d[key];
      if (v === null || v === undefined || v === '') continue;
      found.push(lbl);
      if (key === 'purchase_price') set('purchase_price', String((v as number) / 100));
      else if (key === 'warranty_months') {
        this.extraMonths.set(v as number);
        set('warranty_months', String(v));
      } else if (key === 'category' && !(v in WARRANTY_CATEGORIES)) continue;
      else set(key as keyof typeof this.form.controls, String(v));
    }
    // A printed start and duration without a printed end date: work the end date out.
    if (!d.warranty_expiry && d.warranty_start && d.warranty_months) {
      this.recalc();
      filled.add('warranty_expiry');
    }
    this.aiFields.set(filled);
    this.scanned.set(found);
    if (!found.length) this.scanEmpty.set(true);
  }

  // ---------------------------------------------------------------- save

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const months = Number(v.warranty_months) || null;
    const expiry = v.warranty_expiry || expiryFrom(v.warranty_start, months);
    const row: ProductInput = {
      name: v.name.trim(),
      brand: v.brand.trim(),
      model_number: v.model_number.trim(),
      serial_number: v.serial_number.trim(),
      vehicle_number: normalizeVehicleNumber(v.vehicle_number),
      category: v.category,
      purchase_date: v.purchase_date || null,
      purchase_price: v.purchase_price.trim() ? parseRupees(v.purchase_price) : null,
      seller_name: v.seller_name.trim(),
      seller_contact: v.seller_contact.trim(),
      invoice_number: v.invoice_number.trim(),
      warranty_provider: v.warranty_provider.trim(),
      warranty_type: v.warranty_type,
      // A warranty usually starts on the purchase date.
      warranty_start: v.warranty_start || (months || expiry ? v.purchase_date || null : null),
      warranty_months: months ?? monthsBetween(v.warranty_start || v.purchase_date, expiry),
      warranty_expiry: expiry || expiryFrom(v.purchase_date, months),
      coverage: v.coverage.trim(),
      support_phone: v.support_phone.trim(),
      support_email: v.support_email.trim(),
      support_url: v.support_url.trim(),
      notes: v.notes.trim(),
      reminder_days: normalizeReminderDays(this.days()),
      reminders_on: this.remindersOn(),
    };
    this.busy.set(true);
    try {
      if (this.id()) {
        await this.svc.updateProduct(this.id()!, row);
        await this.toast.show('Product updated', 'success');
        await this.nav.navigateBack(['/warranties', this.id()]);
        return;
      }
      const saved = await this.svc.addProduct(row);
      let failed = 0;
      const scanDoc = this.scanDoc();
      if (scanDoc) await this.svc.link(saved.id, scanDoc.id, 'invoice').catch(() => failed++);
      for (const p of this.pending()) await this.svc.attach(saved.id, [p]).catch(() => failed++);
      await this.toast.show(failed ? `Product saved, but ${failed} file${failed === 1 ? '' : 's'} could not be attached. Add them from the product screen.` : 'Product saved', failed ? 'info' : 'success');
      await this.nav.navigateForward(['/warranties', saved.id], { replaceUrl: true });
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
