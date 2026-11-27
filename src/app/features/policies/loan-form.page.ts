import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { LOAN_TYPES } from '../../shared/domain/catalog';
import { toIsoDate } from '../../shared/domain/dates';
import { emiFor } from '../../shared/domain/loan-math';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { LoanType } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { dayOfMonth, errorText, last4, rupeeAmount } from '../../shared/validators/validators';
import { PoliciesService } from './policies.service';

@Component({
  selector: 'nx-loan-form',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Add loan" fallback="/finance/policies" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="lf-type">Loan type</label>
              <select id="lf-type" formControlName="loan_type">@for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1].label }}</option> }</select></div>
            <div class="nx-field"><label for="lf-acc">Loan a/c (last 4)</label><input id="lf-acc" formControlName="account_last4" inputmode="numeric" maxlength="4" />
              @if (e('account_last4', 'Account'); as m) { <span class="err">{{ m }}</span> }</div>
          </div>
          <div class="nx-field"><label for="lf-lender">Lender</label><input id="lf-lender" formControlName="lender" placeholder="HDFC Bank" />
            @if (e('lender', 'Lender'); as m) { <span class="err">{{ m }}</span> }</div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="lf-p">Loan amount (₹)</label><input id="lf-p" formControlName="principal" inputmode="decimal" />
              @if (e('principal', 'Loan amount'); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-field"><label for="lf-r">Interest (% p.a.)</label><input id="lf-r" formControlName="rate" inputmode="decimal" /></div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="lf-n">Tenure (months)</label><input id="lf-n" formControlName="tenure" inputmode="numeric" /></div>
            <div class="nx-field"><label for="lf-d">EMI day</label><input id="lf-d" formControlName="emi_day" inputmode="numeric" />
              @if (e('emi_day', 'EMI day'); as m) { <span class="err">{{ m }}</span> }</div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="lf-emi">EMI (₹)</label><input id="lf-emi" formControlName="emi" inputmode="decimal" [placeholder]="suggestedEmi()" />
              @if (suggestedEmi()) { <span class="nx-muted small">Calculated: {{ suggestedEmi() }}</span> }</div>
            <div class="nx-field"><label for="lf-o">Outstanding (₹)</label><input id="lf-o" formControlName="outstanding" inputmode="decimal" /></div>
          </div>
          <div class="nx-field"><label for="lf-start">Loan start date</label><input id="lf-start" type="date" formControlName="start_date" [max]="today" /></div>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save loan' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `.small { font-size: 11.5px; }`,
})
export class LoanFormPage {
  private readonly svc = inject(PoliciesService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly types = Object.entries(LOAN_TYPES) as Array<[LoanType, (typeof LOAN_TYPES)[LoanType]]>;
  readonly busy = signal(false);
  readonly today = toIsoDate(new Date());
  readonly form = inject(NonNullableFormBuilder).group({
    loan_type: ['home' as LoanType],
    lender: ['', [Validators.required, Validators.maxLength(80)]],
    account_last4: ['', last4],
    principal: ['', [Validators.required, rupeeAmount]],
    rate: ['8.5', [Validators.required, Validators.min(0), Validators.max(50)]],
    tenure: ['240', [Validators.required, Validators.min(1), Validators.max(480)]],
    emi_day: ['5', [Validators.required, dayOfMonth]],
    emi: ['', rupeeAmount],
    outstanding: ['', rupeeAmount],
    start_date: [this.today, Validators.required],
  });
  private readonly values = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly suggestedEmi = computed(() => {
    const v = this.values();
    const p = parseRupees(v.principal ?? '');
    const r = Number(v.rate);
    const n = Number(v.tenure);
    if (!p || !Number.isFinite(r) || !n) return '';
    return formatInr(emiFor(p, Math.round(r * 100), n));
  });

  e(name: keyof typeof this.form.controls, label: string) {
    return errorText(this.form.controls[name], label);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const principal = parseRupees(v.principal)!;
    const bps = Math.round(Number(v.rate) * 100);
    const tenure = Number(v.tenure);
    this.busy.set(true);
    try {
      await this.svc.addLoan({
        lender: v.lender.trim(),
        loan_type: v.loan_type,
        account_last4: v.account_last4 || null,
        principal,
        interest_rate_bps: bps,
        emi_amount: parseRupees(v.emi) ?? emiFor(principal, bps, tenure),
        emi_day: Number(v.emi_day),
        tenure_months: tenure,
        start_date: v.start_date,
        outstanding: parseRupees(v.outstanding) ?? principal,
        status: 'confirmed',
      });
      await this.toast.show('Loan saved', 'success');
      await this.nav.navigateBack('/finance/policies');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
