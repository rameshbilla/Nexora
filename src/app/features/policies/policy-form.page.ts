import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/ui/toast.service';
import { POLICY_TYPES } from '../../shared/domain/catalog';
import { parseRupees } from '../../shared/domain/money';
import { maskNumber } from '../../shared/domain/policy-schedule';
import { PolicyType, PremiumFrequency } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { PoliciesService } from './policies.service';

/** Policy numbers: letters, digits, spaces, / and - (e.g. "P/211113/01/2025/000123"). */
const policyNumber = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  return !v || /^[A-Za-z0-9][A-Za-z0-9 /\-.]{0,39}$/.test(v) ? null : { policyNumber: true };
};

const dateOrder = (g: AbstractControl): ValidationErrors | null => {
  const start = g.get('start_date')?.value as string;
  const premEnd = g.get('premium_end_date')?.value as string;
  const maturity = g.get('maturity_date')?.value as string;
  if (start && premEnd && premEnd <= start) return { premEnd: true };
  if (start && maturity && maturity <= start) return { maturity: true };
  if (premEnd && maturity && premEnd > maturity) return { premAfterMaturity: true };
  return null;
};

@Component({
  selector: 'nx-policy-form',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit policy' : 'Add policy'" [fallback]="id() ? '/finance/policies/' + id() : '/finance/policies'" />
      <main class="nx-page">
        @if (!id()) {
          <label class="nx-card upload" for="pol-file">
            <ion-icon name="cloud-upload-outline"></ion-icon>
            <span><b>{{ extracting() ? 'Reading your document…' : 'Upload policy document' }}</b>
              <span class="nx-muted">PDF, JPEG or PNG up to 15 MB. We fill in the form; you check it before saving.</span></span>
            <input id="pol-file" type="file" accept="application/pdf,image/jpeg,image/png" (change)="upload($event)" [disabled]="extracting()" hidden />
          </label>
        }
        @if (extracted()) {
          <div class="nx-banner info"><ion-icon name="sparkles"></ion-icon><span>We filled these details from your document. Please check each one before saving.</span></div>
        }

        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-field"><label for="pf-type">Type</label>
            <select id="pf-type" formControlName="policy_type">@for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1].label }}</option> }</select></div>
          <div class="nx-field">
            <label for="pf-no">Policy number</label>
            <input id="pf-no" formControlName="policy_number" autocomplete="off" autocapitalize="characters" maxlength="40" [placeholder]="existingLast4() ? 'Saved as ' + mask(existingLast4()) + ' (type to replace)' : 'Full policy number'" />
            @if (form.controls.policy_number.invalid && form.controls.policy_number.touched) { <span class="err">Use letters, numbers, spaces, / or - (up to 40).</span> }
            @else { <span class="nx-muted small">Saved securely; screens show only the last 4: {{ preview() }}</span> }
          </div>
          <div class="nx-field"><label for="pf-ins">Insurer</label><input id="pf-ins" formControlName="insurer" placeholder="HDFC ERGO, LIC…" />
            @if (e('insurer', 'Insurer'); as m) { <span class="err">{{ m }}</span> }</div>
          <div class="nx-field"><label for="pf-plan">Plan name</label><input id="pf-plan" formControlName="plan_name" placeholder="Jeevan Anand, Optima Secure…" />
            @if (e('plan_name', 'Plan name'); as m) { <span class="err">{{ m }}</span> }</div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="pf-sum">Sum assured (₹)</label><input id="pf-sum" formControlName="sum_insured" inputmode="decimal" />
              @if (e('sum_insured', 'Sum assured'); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-field"><label for="pf-prem">Premium (₹)</label><input id="pf-prem" formControlName="premium" inputmode="decimal" />
              @if (e('premium', 'Premium'); as m) { <span class="err">{{ m }}</span> }</div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="pf-freq">Premium paid</label>
              <select id="pf-freq" formControlName="premium_frequency"><option value="yearly">Yearly</option><option value="half_yearly">Half-yearly</option><option value="quarterly">Quarterly</option><option value="monthly">Monthly</option><option value="single">Single premium</option></select></div>
            <div class="nx-field"><label for="pf-start">Policy start date</label><input id="pf-start" type="date" formControlName="start_date" /></div>
          </div>

          <fieldset class="group">
            <legend>Policy term</legend>
            <p class="nx-muted small">For savings / endowment plans (LIC etc.), add when premiums stop and when it matures to see paid, pending and due premiums. Renewable cover (health, vehicle) only needs the renewal date.</p>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="pf-pend">Premiums paid until</label><input id="pf-pend" type="date" formControlName="premium_end_date" />
                @if (form.hasError('premEnd')) { <span class="err">Must be after the start date.</span> }
                @if (form.hasError('premAfterMaturity')) { <span class="err">Can't be after maturity.</span> }</div>
              <div class="nx-field"><label for="pf-mat">Maturity date</label><input id="pf-mat" type="date" formControlName="maturity_date" />
                @if (form.hasError('maturity')) { <span class="err">Must be after the start date.</span> }</div>
            </div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="pf-ren">Next renewal / due</label><input id="pf-ren" type="date" formControlName="renewal_date" /></div>
              <div class="nx-field"><label for="pf-exp">Cover ends (expiry)</label><input id="pf-exp" type="date" formControlName="expiry_date" /></div>
            </div>
            @if (needsDate()) { <span class="err">Add a renewal date, or a maturity / premium end date.</span> }
          </fieldset>

          <div class="nx-field"><label for="pf-nom">Nominee (optional)</label><input id="pf-nom" formControlName="nominee_name" /></div>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save policy' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .upload { display: flex; gap: 14px; align-items: center; cursor: pointer; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 45%, transparent); box-shadow: none; }
    .upload ion-icon { font-size: 34px; color: var(--nx-primary); flex: none; }
    .upload span { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .upload .nx-muted { font-size: 12px; }
    .small { font-size: 12px; margin: 0; }
    .group { border: 1.5px solid var(--nx-line); border-radius: 14px; padding: 12px; margin: 0; display: flex; flex-direction: column; gap: 10px; }
    .group legend { font-weight: 600; font-size: 13.5px; padding: 0 6px; }
    .err { color: var(--nx-danger); font-size: 12.5px; }
  `,
})
export class PolicyFormPage implements OnInit {
  private readonly svc = inject(PoliciesService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  /** Present when editing (`/finance/policies/:id/edit`). */
  readonly id = input<string>();
  readonly types = Object.entries(POLICY_TYPES) as Array<[PolicyType, (typeof POLICY_TYPES)[PolicyType]]>;
  readonly busy = signal(false);
  readonly extracting = signal(false);
  readonly extracted = signal(false);
  readonly tried = signal(false);
  readonly existingLast4 = signal<string | null>(null);
  readonly typedNumber = signal('');
  readonly form = inject(NonNullableFormBuilder).group(
    {
      policy_type: ['health' as PolicyType],
      insurer: ['', [Validators.required, Validators.maxLength(80)]],
      plan_name: ['', [Validators.required, Validators.maxLength(80)]],
      policy_number: ['', [policyNumber]],
      sum_insured: ['', [Validators.required, rupeeAmount]],
      premium: ['', [Validators.required, rupeeAmount]],
      premium_frequency: ['yearly' as PremiumFrequency],
      start_date: [''],
      premium_end_date: [''],
      maturity_date: [''],
      renewal_date: [''],
      expiry_date: [''],
      nominee_name: [''],
    },
    { validators: dateOrder },
  );

  readonly preview = computed(() => {
    const v = this.typedNumber().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return v ? maskNumber(v.slice(-4)) : this.existingLast4() ? maskNumber(this.existingLast4()) : '•••• ____';
  });

  constructor() {
    this.form.controls.policy_number.valueChanges.subscribe((v) => this.typedNumber.set(v));
  }

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (!id) return;
    await this.svc.load();
    const p = this.svc.policies().find((x) => x.id === id);
    if (!p) {
      await this.toast.show('Policy not found.', 'error');
      await this.nav.navigateBack('/finance/policies');
      return;
    }
    this.existingLast4.set(p.policy_no_last4);
    this.form.patchValue({
      policy_type: p.policy_type,
      insurer: p.insurer,
      plan_name: p.plan_name,
      // The full number is never shown again; leave blank to keep it.
      policy_number: '',
      sum_insured: String(p.sum_insured / 100),
      premium: String(p.premium / 100),
      premium_frequency: p.premium_frequency,
      start_date: p.start_date ?? '',
      premium_end_date: p.premium_end_date ?? '',
      maturity_date: p.maturity_date ?? '',
      renewal_date: p.renewal_date ?? '',
      expiry_date: p.expiry_date ?? '',
      nominee_name: p.nominee_name ?? '',
    });
  }

  mask(v: string | null) {
    return maskNumber(v);
  }

  needsDate() {
    const v = this.form.getRawValue();
    return this.tried() && !v.renewal_date && !v.maturity_date && !v.premium_end_date && !v.expiry_date;
  }

  e(name: keyof typeof this.form.controls, label: string) {
    return errorText(this.form.controls[name], label);
  }

  async upload(ev: Event): Promise<void> {
    const file = (ev.target as HTMLInputElement).files?.[0];
    const uid = this.auth.userId();
    if (!file || !uid) return;
    this.extracting.set(true);
    try {
      const { result } = await this.svc.extractFromDocument(file, uid);
      if (result.status === 'needs_review' && result.draft) {
        const d = result.draft;
        this.existingLast4.set(d.policy_no_last4);
        this.form.patchValue({
          policy_type: d.policy_type,
          insurer: d.insurer,
          plan_name: d.plan_name,
          sum_insured: String(d.sum_insured / 100),
          premium: String(d.premium / 100),
          premium_frequency: d.premium_frequency,
          renewal_date: d.renewal_date ?? '',
          expiry_date: d.renewal_date ?? '',
          nominee_name: d.nominee_name ?? '',
        });
        this.form.markAllAsTouched();
        this.extracted.set(true);
      } else {
        await this.toast.show("We couldn't read that document. Please fill in the details.", 'error');
      }
    } catch (e) {
      await this.toast.error(e, e instanceof Error ? e.message : undefined);
    } finally {
      this.extracting.set(false);
    }
  }

  async save(): Promise<void> {
    this.tried.set(true);
    this.form.markAllAsTouched();
    if (this.form.invalid || this.needsDate() || this.busy()) return;
    const v = this.form.getRawValue();
    const number = v.policy_number.trim();
    const row = {
      insurer: v.insurer.trim(),
      policy_type: v.policy_type,
      plan_name: v.plan_name.trim(),
      // Server derives the last 4 from the full number; keep the previous one when not retyped.
      ...(number ? { policy_number: number, policy_no_last4: number.replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase() || null } : this.id() ? {} : { policy_no_last4: this.existingLast4() }),
      sum_insured: parseRupees(v.sum_insured)!,
      premium: parseRupees(v.premium)!,
      premium_frequency: v.premium_frequency,
      start_date: v.start_date || null,
      premium_end_date: v.premium_end_date || null,
      maturity_date: v.maturity_date || null,
      renewal_date: v.renewal_date || null,
      expiry_date: v.expiry_date || v.maturity_date || v.renewal_date || null,
      nominee_name: v.nominee_name.trim() || null,
    };
    this.busy.set(true);
    try {
      if (this.id()) {
        await this.svc.updatePolicy(this.id()!, row);
        await this.toast.show('Policy updated', 'success');
        await this.nav.navigateBack(['/finance/policies', this.id()]);
      } else {
        await this.svc.addPolicy({ policy_no_last4: null, ...row, status: 'confirmed' } as Parameters<PoliciesService['addPolicy']>[0]);
        await this.toast.show('Policy saved', 'success');
        await this.nav.navigateBack('/finance/policies');
      }
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
