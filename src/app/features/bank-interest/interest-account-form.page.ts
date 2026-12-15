import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { accountError, ACCOUNT_TYPE_LABEL, CREDIT_FREQUENCY_LABEL, dailyEstimate, fdValue, rateFromDaily, rdMaturity, tenureMonths } from '../../shared/domain/bank-interest';
import { todayIso } from '../../shared/domain/day-math';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { CreditFrequency, InterestAccountType } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { parseRateBps, rateText, rupeesText } from '../money/shared/fin-ui';
import { BankInterestService } from './bank-interest.service';

type Calc = 'daily_balance' | 'fixed_daily';

/** Add or edit an interest-earning account. */
@Component({
  selector: 'nx-interest-account-form',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id ? 'Edit account' : 'New interest account'" [fallback]="id ? '/bank-interest/' + id : '/bank-interest'" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          @if (!id) {
            <button type="button" class="preset" [class.on]="v().preset" (click)="applySlice()">
              <b>Slice-style daily interest</b>
              <span>Interest credited every day; enter the daily amount the app shows.</span>
            </button>
          }
          <div class="types" role="radiogroup" aria-label="Account type">
            @for (t of types; track t) {
              <button type="button" role="radio" [class.on]="v().type === t" [attr.aria-checked]="v().type === t" (click)="setType(t)">{{ typeLabel[t] }}</button>
            }
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="ia-inst">Bank / institution</label><input id="ia-inst" formControlName="institution" maxlength="80" placeholder="e.g. SBI, Slice" /></div>
            <div class="nx-field"><label for="ia-nick">Nickname (optional)</label><input id="ia-nick" formControlName="nickname" maxlength="60" placeholder="e.g. Salary account" /></div>
          </div>
          @if (svc.bankAccounts().length) {
            <div class="nx-field"><label for="ia-link">Linked bank account (optional)</label>
              <select id="ia-link" formControlName="bankAccountId">
                <option value="">None</option>
                @for (b of svc.bankAccounts(); track b.id) { <option [value]="b.id">{{ b.nickname || b.bank_name }}{{ b.last4 ? ' ••' + b.last4 : '' }}</option> }
              </select>
            </div>
          }
          <div class="nx-grid-2">
            <div class="nx-field"><label for="ia-bal">{{ v().type === 'fd' ? 'Deposit amount (₹)' : v().type === 'rd' ? 'Balance now (₹)' : 'Balance (₹)' }}</label><input id="ia-bal" formControlName="balance" inputmode="decimal" /></div>
            <div class="nx-field"><label for="ia-date">{{ v().type === 'fd' || v().type === 'rd' ? 'Start date' : 'Balance as on' }}</label><input id="ia-date" type="date" formControlName="openingDate" [max]="today" /></div>
          </div>
          @if (v().type === 'rd') {
            <div class="nx-field"><label for="ia-rd">Monthly deposit (₹)</label><input id="ia-rd" formControlName="monthly" inputmode="decimal" /></div>
          }

          <div class="calc" role="radiogroup" aria-label="How interest is worked out">
            <button type="button" role="radio" [class.on]="v().calc === 'daily_balance'" [attr.aria-checked]="v().calc === 'daily_balance'" (click)="form.controls.calc.setValue('daily_balance')">Annual rate %</button>
            <button type="button" role="radio" [class.on]="v().calc === 'fixed_daily'" [attr.aria-checked]="v().calc === 'fixed_daily'" (click)="form.controls.calc.setValue('fixed_daily')">Fixed amount a day</button>
          </div>
          @if (v().calc === 'daily_balance') {
            <div class="nx-grid-2">
              <div class="nx-field"><label for="ia-rate">Interest rate (% a year)</label><input id="ia-rate" formControlName="rate" inputmode="decimal" placeholder="e.g. 7" /></div>
              <div class="nx-field"><label for="ia-basis">Days in a year</label>
                <select id="ia-basis" formControlName="basis"><option value="365">365</option><option value="366">366</option><option value="360">360</option></select>
              </div>
            </div>
          } @else {
            <div class="nx-field"><label for="ia-daily">Interest a day (₹)</label><input id="ia-daily" formControlName="daily" inputmode="decimal" placeholder="e.g. 7.41" /></div>
            @if (impliedRate()) { <p class="hint">That is about {{ impliedRate() }}% a year on this balance.</p> }
          }
          <div class="nx-grid-2">
            <div class="nx-field"><label for="ia-freq">Interest credited</label>
              <select id="ia-freq" formControlName="frequency">
                @for (f of freqs; track f) { <option [value]="f">{{ freqLabel[f] }}</option> }
              </select>
            </div>
            @if (v().type === 'fd' || v().type === 'rd' || v().maturity) {
              <div class="nx-field"><label for="ia-mat">Maturity date</label><input id="ia-mat" type="date" formControlName="maturity" [min]="v().openingDate" /></div>
            }
          </div>

          @if (estimate(); as e) {
            <section class="nx-card est" aria-live="polite">
              <div><span>Per day</span><b>{{ e.day }}</b></div>
              <div><span>Per month (30 days)</span><b>{{ e.month }}</b></div>
              <div><span>Per year</span><b>{{ e.year }}</b></div>
              @if (e.maturity) { <div><span>Maturity value (est.)</span><b>{{ e.maturity }}</b></div> }
              <p class="hint">An estimate. Banks differ in how they calculate and when they credit interest, so record what is actually credited.</p>
            </section>
          }

          <div class="nx-field"><label for="ia-notes">Notes</label><textarea id="ia-notes" formControlName="notes" rows="2" maxlength="2000"></textarea></div>
          <label class="check"><input type="checkbox" formControlName="reminders" /> Remind me to record the interest</label>
          <p class="hint">Never enter passwords, PINs or OTPs here. Nexora only stores balances and interest amounts.</p>
          @if (problem()) { <p class="err" role="alert">{{ problem() }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save account' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .preset { display: flex; flex-direction: column; gap: 2px; text-align: left; border: 1.5px dashed var(--nx-line); border-radius: 14px; padding: 12px; background: var(--nx-surface); color: var(--nx-ink); cursor: pointer; font: inherit; }
    .preset b { font: 600 14px var(--nx-font-display); }
    .preset span { font-size: 12.5px; color: var(--nx-muted); }
    .preset.on { border-style: solid; border-color: var(--nx-primary); background: var(--nx-primary-soft); }
    .types, .calc { display: grid; gap: 6px; }
    .types { grid-template-columns: repeat(2, 1fr); }
    .calc { grid-template-columns: 1fr 1fr; }
    .types button, .calc button { border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 12px; padding: 9px; font: 600 13px var(--nx-font-body); cursor: pointer; }
    .types button.on, .calc button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .est { display: flex; flex-direction: column; gap: 6px; }
    .est div { display: flex; justify-content: space-between; font-size: 14px; }
    .est span { color: var(--nx-muted); }
    .hint { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .err { color: var(--nx-danger); font-size: 13px; margin: 0; }
  `,
})
export class InterestAccountFormPage implements OnInit {
  readonly svc = inject(BankInterestService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id');
  readonly today = todayIso();
  readonly types: InterestAccountType[] = ['savings', 'fd', 'rd', 'other'];
  readonly freqs: CreditFrequency[] = ['daily', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'maturity'];
  readonly typeLabel = ACCOUNT_TYPE_LABEL;
  readonly freqLabel = CREDIT_FREQUENCY_LABEL;
  readonly busy = signal(false);
  readonly problem = signal<string | null>(null);

  readonly form = inject(NonNullableFormBuilder).group({
    preset: [false],
    type: ['savings' as InterestAccountType],
    institution: [''],
    nickname: [''],
    bankAccountId: [''],
    balance: [''],
    openingDate: [todayIso()],
    monthly: [''],
    calc: ['daily_balance' as Calc],
    rate: [''],
    basis: ['365'],
    daily: [''],
    frequency: ['quarterly' as CreditFrequency],
    maturity: [''],
    notes: [''],
    reminders: [false],
  });
  private readonly tick = toSignal(this.form.valueChanges, { initialValue: null });
  readonly v = computed(() => (this.tick(), this.form.getRawValue()));

  readonly impliedRate = computed(() => {
    const v = this.v();
    const bal = parseRupees(v.balance);
    const d = parseRupees(v.daily);
    if (!bal || !d) return '';
    return (rateFromDaily(bal, d) / 100).toFixed(2);
  });

  readonly estimate = computed(() => {
    const v = this.v();
    const bal = parseRupees(v.balance);
    if (bal === null) return null;
    const acc = { rate_bps: parseRateBps(v.rate || '0') ?? 0, day_basis: Number(v.basis) as 360 | 365 | 366, calc_method: v.calc, fixed_daily: parseRupees(v.daily || '0') };
    const day = dailyEstimate(acc, bal);
    if (!day && v.type !== 'rd') return null;
    const yearDays = v.calc === 'fixed_daily' ? 365 : acc.day_basis === 360 ? 360 : 365;
    let maturity = '';
    if (v.type === 'fd' && v.maturity && v.calc === 'daily_balance') maturity = formatInr(fdValue(bal, acc.rate_bps, v.openingDate, v.maturity, v.frequency));
    if (v.type === 'rd' && v.maturity) {
      const m = parseRupees(v.monthly);
      if (m) maturity = formatInr(rdMaturity(m, acc.rate_bps, tenureMonths(v.openingDate, v.maturity)));
    }
    return { day: formatInr(Math.round(day)), month: formatInr(Math.round(day * 30)), year: formatInr(Math.round(day * yearDays)), maturity };
  });

  async ngOnInit(): Promise<void> {
    await this.svc.load().catch(() => undefined);
    if (!this.id) return;
    const a = this.svc.byId(this.id)?.acc;
    if (!a) return;
    this.form.setValue({
      preset: a.preset === 'slice',
      type: a.account_type,
      institution: a.institution,
      nickname: a.nickname,
      bankAccountId: a.bank_account_id ?? '',
      balance: rupeesText(a.opening_balance),
      openingDate: a.opening_date,
      monthly: rupeesText(a.monthly_deposit),
      calc: a.calc_method,
      rate: rateText(a.rate_bps),
      basis: String(a.day_basis),
      daily: rupeesText(a.fixed_daily),
      frequency: a.credit_frequency,
      maturity: a.maturity_date ?? '',
      notes: a.notes,
      reminders: a.reminders_on,
    });
  }

  setType(t: InterestAccountType): void {
    this.form.patchValue({ type: t, ...(t === 'fd' || t === 'rd' ? { frequency: 'quarterly' as CreditFrequency, preset: false } : {}) });
  }

  applySlice(): void {
    this.form.patchValue({ preset: true, type: 'savings', institution: this.form.controls.institution.value || 'Slice', calc: 'fixed_daily', frequency: 'daily', reminders: true });
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    const v = this.form.getRawValue();
    const fixed = v.calc === 'fixed_daily';
    const bal = parseRupees(v.balance || '');
    const daily = fixed ? parseRupees(v.daily) : null;
    const rate = fixed ? (bal && daily ? rateFromDaily(bal, daily) : 0) : parseRateBps(v.rate);
    const draft = {
      institution: v.institution,
      opening_balance: bal,
      opening_date: v.openingDate,
      rate_bps: rate,
      calc_method: v.calc,
      fixed_daily: daily,
      account_type: v.type,
      maturity_date: v.maturity || null,
      monthly_deposit: v.type === 'rd' ? parseRupees(v.monthly) : null,
    };
    const problem = accountError(draft, todayIso()) ?? (rate !== null && rate > 5000 ? 'That daily amount is more than 50% a year on this balance. Check both amounts.' : null);
    this.problem.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      const row = {
        institution: v.institution.trim(),
        nickname: v.nickname.trim(),
        account_type: v.type,
        preset: v.preset ? ('slice' as const) : null,
        bank_account_id: v.bankAccountId || null,
        opening_balance: bal!,
        opening_date: v.openingDate,
        rate_bps: rate!,
        day_basis: Number(v.basis) as 360 | 365 | 366,
        calc_method: v.calc,
        fixed_daily: daily,
        credit_frequency: v.frequency,
        maturity_date: v.maturity || null,
        monthly_deposit: draft.monthly_deposit,
        notes: v.notes.trim(),
        reminders_on: v.reminders,
      };
      if (this.id) {
        await this.svc.update(this.id, row);
        await this.toast.show('Account saved', 'success');
        await this.nav.navigateBack(['/bank-interest', this.id]);
      } else {
        const saved = await this.svc.create(row);
        await this.toast.show('Account added', 'success');
        await this.nav.navigateForward(['/bank-interest', saved.id], { replaceUrl: true });
      }
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
