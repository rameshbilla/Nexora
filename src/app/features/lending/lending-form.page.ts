import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { addMonthsIso, todayIso } from '../../shared/domain/day-math';
import { emiAmount, FREQUENCY_LABEL, lendingError, METHOD_LABEL, SCHEDULE_LABEL } from '../../shared/domain/lending';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { InterestFrequency, InterestMethod, LendingKind, LendingSchedule } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { parseRateBps, rateText, rupeesText } from '../money/shared/fin-ui';
import { LendingService } from './lending.service';

/** Create or edit a lending / borrowing record. */
@Component({
  selector: 'nx-lending-form',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id ? 'Edit record' : v().kind === 'borrowed' ? 'Money borrowed' : 'Money lent'" [fallback]="id ? '/lending/' + id : '/lending'" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          @if (!id) {
            <div class="seg" role="radiogroup" aria-label="Type">
              <button type="button" role="radio" [class.on]="v().kind === 'lent'" [attr.aria-checked]="v().kind === 'lent'" (click)="form.controls.kind.setValue('lent')">I lent money</button>
              <button type="button" role="radio" [class.on]="v().kind === 'borrowed'" [attr.aria-checked]="v().kind === 'borrowed'" (click)="form.controls.kind.setValue('borrowed')">I borrowed money</button>
            </div>
          }
          <div class="nx-field"><label for="lf-name">{{ v().kind === 'borrowed' ? 'Lender name' : 'Borrower name' }}</label><input id="lf-name" formControlName="name" maxlength="80" autocomplete="off" /></div>
          <div class="nx-field"><label for="lf-mobile">Mobile number (optional)</label><input id="lf-mobile" formControlName="mobile" inputmode="tel" maxlength="16" /></div>

          @if (locked()) {
            <p class="nx-banner info">Payments are recorded against this amount and rate, so they can’t be edited here. To change the rate from a date, use <b>Change rate</b> on the record page; earlier interest and payments stay as they were.</p>
          }
          <div class="nx-grid-2">
            <div class="nx-field"><label for="lf-amt">Amount (₹)</label><input id="lf-amt" formControlName="principal" inputmode="decimal" /></div>
            <div class="nx-field"><label for="lf-start">{{ v().kind === 'borrowed' ? 'Borrowed on' : 'Lent on' }}</label><input id="lf-start" type="date" formControlName="start" [max]="today" /></div>
            <div class="nx-field"><label for="lf-rate">Interest rate (%)</label><input id="lf-rate" formControlName="rate" inputmode="decimal" placeholder="0 for no interest" /></div>
            <div class="nx-field"><label for="lf-freq">Rate is</label>
              <select id="lf-freq" formControlName="frequency">
                @for (f of freqs; track f) { <option [value]="f">{{ freqLabel[f] }}</option> }
              </select>
            </div>
          </div>
          <div class="nx-field"><label for="lf-method">Interest calculation</label>
            <select id="lf-method" formControlName="method">
              @for (m of methods; track m) { <option [value]="m">{{ methodLabel[m] }}</option> }
            </select>
          </div>
          <p class="hint">{{ methodHelp[v().method] }}</p>

          <div class="nx-field"><label for="lf-sched">Repayment</label>
            <select id="lf-sched" formControlName="schedule">
              @for (s of schedules; track s) { <option [value]="s">{{ scheduleLabel[s] }}</option> }
            </select>
          </div>
          <div class="nx-grid-2">
            @if (v().schedule === 'emi') {
              <div class="nx-field"><label for="lf-ten">Number of months</label><input id="lf-ten" formControlName="tenure" inputmode="numeric" /></div>
            }
            <div class="nx-field"><label for="lf-due">Repayment date{{ v().schedule === 'emi' ? '' : ' (optional)' }}</label><input id="lf-due" type="date" formControlName="due" [min]="v().start" /></div>
          </div>
          @if (emiText()) { <p class="hint emi">{{ emiText() }}</p> }

          <div class="nx-field"><label for="lf-notes">Notes</label><textarea id="lf-notes" formControlName="notes" rows="2" maxlength="2000" placeholder="Purpose, witness, terms…"></textarea></div>
          <label class="check"><input type="checkbox" formControlName="reminders" /> {{ v().kind === 'borrowed' ? 'Remind me before repayments are due' : 'Remind me to collect on due dates' }}</label>
          @if (problem()) { <p class="err" role="alert">{{ problem() }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .seg button { border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 12px; padding: 10px; font: 600 13.5px var(--nx-font-body); cursor: pointer; }
    .seg button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .hint { margin: -6px 0 0; font-size: 12.5px; color: var(--nx-muted); }
    .emi { margin: 0; color: var(--nx-primary); font-weight: 600; }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .err { color: var(--nx-danger); font-size: 13px; margin: 0; }
    .nx-banner { margin: 0; font-size: 13px; }
  `,
})
export class LendingFormPage implements OnInit {
  private readonly svc = inject(LendingService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly route = inject(ActivatedRoute);
  readonly id = this.route.snapshot.paramMap.get('id');
  readonly today = todayIso();
  readonly freqs: InterestFrequency[] = ['monthly', 'yearly', 'daily'];
  readonly methods: InterestMethod[] = ['simple', 'compound', 'flat', 'reducing'];
  readonly schedules: LendingSchedule[] = ['one_time', 'monthly_interest', 'emi'];
  readonly freqLabel = FREQUENCY_LABEL;
  readonly methodLabel = METHOD_LABEL;
  readonly scheduleLabel = SCHEDULE_LABEL;
  readonly methodHelp: Record<InterestMethod, string> = {
    simple: 'Interest on the amount still outstanding; part-payments of principal reduce it.',
    compound: 'Unpaid interest is added to the principal at the end of every period.',
    flat: 'Interest on the full amount given until it is fully repaid, even after part-payments.',
    reducing: 'Interest on the reducing balance after each repayment (usual for EMIs).',
  };
  readonly busy = signal(false);
  readonly problem = signal<string | null>(null);
  readonly locked = signal(false);

  readonly form = inject(NonNullableFormBuilder).group({
    kind: ['lent' as LendingKind],
    name: [''],
    mobile: [''],
    principal: [''],
    start: [todayIso()],
    rate: [''],
    frequency: ['monthly' as InterestFrequency],
    method: ['simple' as InterestMethod],
    schedule: ['one_time' as LendingSchedule],
    tenure: [''],
    due: [''],
    notes: [''],
    reminders: [true],
  });
  private readonly tick = toSignal(this.form.valueChanges, { initialValue: null });
  /** Every field, disabled ones included. */
  readonly v = computed(() => (this.tick(), this.form.getRawValue()));

  readonly emiText = computed(() => {
    const v = this.v();
    if (v.schedule !== 'emi') return '';
    const p = parseRupees(v.principal);
    const r = parseRateBps(v.rate || '0');
    const n = /^\d+$/.test(v.tenure) ? Number(v.tenure) : 0;
    if (!p || r === null || !n) return '';
    return `EMI about ${formatInr(emiAmount(p, r, v.frequency, n, v.method))} a month for ${n} months.`;
  });

  async ngOnInit(): Promise<void> {
    const k = this.route.snapshot.queryParamMap.get('kind');
    if (k === 'borrowed') this.form.controls.kind.setValue('borrowed');
    const q = this.route.snapshot.queryParamMap;
    if (q.get('name')) this.form.patchValue({ name: q.get('name') ?? '', mobile: q.get('mobile') ?? '' });
    this.form.controls.tenure.valueChanges.subscribe(() => this.suggestDue());
    this.form.controls.start.valueChanges.subscribe(() => this.suggestDue());
    await this.svc.load().catch(() => undefined);
    if (!this.id) return;
    const i = this.svc.byId(this.id);
    if (!i) return;
    const r = i.rec;
    this.form.setValue({
      kind: r.kind,
      name: r.person_name,
      mobile: r.mobile ?? '',
      principal: rupeesText(r.principal),
      start: r.start_date,
      rate: rateText(r.rate_bps),
      frequency: r.frequency,
      method: r.method,
      schedule: r.schedule,
      tenure: r.tenure_months ? String(r.tenure_months) : '',
      due: r.due_date ?? '',
      notes: r.notes,
      reminders: r.reminders_on,
    });
    if (this.svc.paymentsOf(r.id).length || this.svc.ratesOf(r.id).length) {
      this.locked.set(true);
      for (const c of ['principal', 'start', 'rate', 'frequency', 'method', 'schedule', 'tenure'] as const) this.form.controls[c].disable();
    }
  }

  private suggestDue(): void {
    const v = this.form.getRawValue();
    if (v.schedule === 'emi' && /^\d+$/.test(v.tenure) && v.start) this.form.controls.due.setValue(addMonthsIso(v.start, Number(v.tenure)));
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    const v = this.form.getRawValue();
    const draft = {
      person_name: v.name,
      mobile: v.mobile,
      principal: parseRupees(v.principal),
      rate_bps: parseRateBps(v.rate.trim() || '0'),
      start_date: v.start,
      due_date: v.due || null,
      schedule: v.schedule,
      tenure_months: v.schedule === 'emi' && /^\d+$/.test(v.tenure) ? Number(v.tenure) : null,
    };
    const problem = lendingError(draft);
    this.problem.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      const row = {
        kind: v.kind,
        person_name: draft.person_name.trim(),
        mobile: v.mobile.replace(/[\s-]/g, '') || null,
        principal: draft.principal!,
        rate_bps: draft.rate_bps!,
        method: v.method,
        frequency: v.frequency,
        start_date: draft.start_date,
        due_date: draft.due_date,
        schedule: draft.schedule,
        tenure_months: draft.tenure_months,
        notes: v.notes.trim(),
        reminders_on: v.reminders,
      };
      if (this.id) {
        const { kind: _k, ...base } = row;
        const patch = this.locked() ? { person_name: base.person_name, mobile: base.mobile, due_date: base.due_date, notes: base.notes, reminders_on: base.reminders_on } : base;
        await this.svc.update(this.id, patch);
        await this.toast.show('Saved', 'success');
        await this.nav.navigateBack(['/lending', this.id]);
      } else {
        const saved = await this.svc.create({ ...row, closed_on: null });
        await this.toast.show('Record added', 'success');
        await this.nav.navigateForward(['/lending', saved.id], { replaceUrl: true });
      }
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
