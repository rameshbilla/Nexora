import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { LOAN_TYPES } from '../../shared/domain/catalog';
import { toIsoDate } from '../../shared/domain/dates';
import { emiFor } from '../../shared/domain/loan-math';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { maskNumber } from '../../shared/domain/policy-schedule';
import { LoanType } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { dayOfMonth, errorText, rupeeAmount } from '../../shared/validators/validators';
import { PoliciesService } from './policies.service';

const accountNumber = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  return !v || /^[A-Za-z0-9][A-Za-z0-9 /\-.]{0,39}$/.test(v) ? null : { accountNumber: true };
};

@Component({
  selector: 'nx-loan-form',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit loan' : 'Add loan'" [fallback]="id() ? '/finance/loans/' + id() : '/finance/policies'" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-field"><label for="lf-type">Loan type</label>
            <select id="lf-type" formControlName="loan_type">@for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1].label }}</option> }</select></div>
          <div class="nx-field"><label for="lf-acc">Loan account number</label>
            <input id="lf-acc" formControlName="account_number" autocomplete="off" autocapitalize="characters" maxlength="40" [placeholder]="existingLast4() ? 'Saved as ' + mask(existingLast4()) + ' (type to replace)' : 'Full loan account number'" />
            @if (form.controls.account_number.invalid && form.controls.account_number.touched) { <span class="err">Use letters, numbers, spaces, / or - (up to 40).</span> }
            @else { <span class="nx-muted small">Screens show only the last 4: {{ preview() }}</span> }</div>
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
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save loan' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `.small { font-size: 11.5px; } .err { color: var(--nx-danger); font-size: 12.5px; }`,
})
export class LoanFormPage implements OnInit {
  private readonly svc = inject(PoliciesService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  /** Present when editing (`/finance/loans/:id/edit`). */
  readonly id = input<string>();
  readonly types = Object.entries(LOAN_TYPES) as Array<[LoanType, (typeof LOAN_TYPES)[LoanType]]>;
  readonly busy = signal(false);
  readonly existingLast4 = signal<string | null>(null);
  readonly today = toIsoDate(new Date());
  readonly form = inject(NonNullableFormBuilder).group({
    loan_type: ['home' as LoanType],
    lender: ['', [Validators.required, Validators.maxLength(80)]],
    account_number: ['', accountNumber],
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

  readonly preview = computed(() => {
    const v = (this.values().account_number ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return v ? maskNumber(v.slice(-4)) : this.existingLast4() ? maskNumber(this.existingLast4()) : '•••• ____';
  });

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (!id) return;
    await this.svc.load();
    const l = this.svc.loans().find((x) => x.id === id);
    if (!l) {
      await this.toast.show('Loan not found.', 'error');
      await this.nav.navigateBack('/finance/policies');
      return;
    }
    this.existingLast4.set(l.account_last4);
    this.form.patchValue({
      loan_type: l.loan_type,
      lender: l.lender,
      account_number: '',
      principal: String(l.principal / 100),
      rate: String(l.interest_rate_bps / 100),
      tenure: String(l.tenure_months),
      emi_day: String(l.emi_day),
      emi: String(l.emi_amount / 100),
      outstanding: String(l.outstanding / 100),
      start_date: l.start_date,
    });
  }

  mask(v: string | null) {
    return maskNumber(v);
  }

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
    const number = v.account_number.trim();
    const row = {
      lender: v.lender.trim(),
      loan_type: v.loan_type,
      ...(number ? { account_number: number, account_last4: number.replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase() || null } : {}),
      principal,
      interest_rate_bps: bps,
      emi_amount: parseRupees(v.emi) ?? emiFor(principal, bps, tenure),
      emi_day: Number(v.emi_day),
      tenure_months: tenure,
      start_date: v.start_date,
      outstanding: parseRupees(v.outstanding) ?? principal,
    };
    this.busy.set(true);
    try {
      if (this.id()) {
        await this.svc.updateLoan(this.id()!, row);
        await this.toast.show('Loan updated', 'success');
        await this.nav.navigateBack(['/finance/loans', this.id()]);
      } else {
        await this.svc.addLoan({ account_last4: null, ...row, status: 'confirmed' } as Parameters<PoliciesService['addLoan']>[0]);
        await this.toast.show('Loan saved', 'success');
        await this.nav.navigateBack('/finance/policies');
      }
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
