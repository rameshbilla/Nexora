import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/ui/toast.service';
import { POLICY_TYPES } from '../../shared/domain/catalog';
import { parseRupees } from '../../shared/domain/money';
import { PolicyType, PremiumFrequency } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { errorText, last4, rupeeAmount } from '../../shared/validators/validators';
import { PoliciesService } from './policies.service';

@Component({
  selector: 'nx-policy-form',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Add policy" fallback="/finance/policies" />
      <main class="nx-page">
        <label class="nx-card upload" for="pol-file">
          <ion-icon name="cloud-upload-outline"></ion-icon>
          <span><b>{{ extracting() ? 'Reading your document…' : 'Upload policy document' }}</b>
            <span class="nx-muted">PDF, JPEG or PNG up to 15 MB. We fill in the form; you check it before saving.</span></span>
          <input id="pol-file" type="file" accept="application/pdf,image/jpeg,image/png" (change)="upload($event)" [disabled]="extracting()" hidden />
        </label>
        @if (extracted()) {
          <div class="nx-banner info"><ion-icon name="sparkles"></ion-icon><span>We filled these details from your document. Please check each one before saving.</span></div>
        }

        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="pf-type">Type</label>
              <select id="pf-type" formControlName="policy_type">@for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1].label }}</option> }</select></div>
            <div class="nx-field"><label for="pf-no">Policy no. (last 4)</label><input id="pf-no" formControlName="policy_no_last4" inputmode="numeric" maxlength="4" />
              @if (e('policy_no_last4', 'Policy number'); as m) { <span class="err">{{ m }}</span> }</div>
          </div>
          <div class="nx-field"><label for="pf-ins">Insurer</label><input id="pf-ins" formControlName="insurer" placeholder="HDFC ERGO, LIC…" />
            @if (e('insurer', 'Insurer'); as m) { <span class="err">{{ m }}</span> }</div>
          <div class="nx-field"><label for="pf-plan">Plan name</label><input id="pf-plan" formControlName="plan_name" placeholder="Health Insurance" />
            @if (e('plan_name', 'Plan name'); as m) { <span class="err">{{ m }}</span> }</div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="pf-sum">Sum insured (₹)</label><input id="pf-sum" formControlName="sum_insured" inputmode="decimal" />
              @if (e('sum_insured', 'Sum insured'); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-field"><label for="pf-prem">Premium (₹)</label><input id="pf-prem" formControlName="premium" inputmode="decimal" />
              @if (e('premium', 'Premium'); as m) { <span class="err">{{ m }}</span> }</div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="pf-freq">Premium paid</label>
              <select id="pf-freq" formControlName="premium_frequency"><option value="yearly">Yearly</option><option value="half_yearly">Half-yearly</option><option value="quarterly">Quarterly</option><option value="monthly">Monthly</option><option value="single">Single premium</option></select></div>
            <div class="nx-field"><label for="pf-ren">Renewal / expiry</label><input id="pf-ren" type="date" formControlName="renewal_date" />
              @if (e('renewal_date', 'Renewal date'); as m) { <span class="err">{{ m }}</span> }</div>
          </div>
          <div class="nx-field"><label for="pf-nom">Nominee (optional)</label><input id="pf-nom" formControlName="nominee_name" /></div>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save policy' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .upload { display: flex; gap: 14px; align-items: center; cursor: pointer; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 45%, transparent); box-shadow: none; }
    .upload ion-icon { font-size: 34px; color: var(--nx-primary); flex: none; }
    .upload span { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .upload .nx-muted { font-size: 12px; }
  `,
})
export class PolicyFormPage {
  private readonly svc = inject(PoliciesService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly types = Object.entries(POLICY_TYPES) as Array<[PolicyType, (typeof POLICY_TYPES)[PolicyType]]>;
  readonly busy = signal(false);
  readonly extracting = signal(false);
  readonly extracted = signal(false);
  readonly form = inject(NonNullableFormBuilder).group({
    policy_type: ['health' as PolicyType],
    insurer: ['', [Validators.required, Validators.maxLength(80)]],
    plan_name: ['', [Validators.required, Validators.maxLength(80)]],
    policy_no_last4: ['', last4],
    sum_insured: ['', [Validators.required, rupeeAmount]],
    premium: ['', [Validators.required, rupeeAmount]],
    premium_frequency: ['yearly' as PremiumFrequency],
    renewal_date: ['', Validators.required],
    nominee_name: [''],
  });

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
        this.form.patchValue({
          policy_type: d.policy_type,
          insurer: d.insurer,
          plan_name: d.plan_name,
          policy_no_last4: d.policy_no_last4 ?? '',
          sum_insured: String(d.sum_insured / 100),
          premium: String(d.premium / 100),
          premium_frequency: d.premium_frequency,
          renewal_date: d.renewal_date ?? '',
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
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    this.busy.set(true);
    try {
      await this.svc.addPolicy({
        insurer: v.insurer.trim(),
        policy_type: v.policy_type,
        plan_name: v.plan_name.trim(),
        policy_no_last4: v.policy_no_last4 || null,
        sum_insured: parseRupees(v.sum_insured)!,
        premium: parseRupees(v.premium)!,
        premium_frequency: v.premium_frequency,
        start_date: null,
        expiry_date: v.renewal_date,
        renewal_date: v.renewal_date,
        maturity_date: null,
        nominee_name: v.nominee_name.trim() || null,
        status: 'confirmed',
      });
      await this.toast.show('Policy saved', 'success');
      await this.nav.navigateBack('/finance/policies');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
