import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BILL_TYPES } from '../../shared/domain/catalog';
import { addDays, toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { BillRecurrence, BillType } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { refLast4 } from '../../shared/domain/utility-bill';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { ConsumerNumbersService } from './consumer-numbers.service';
import { BillsService } from './bills.service';


/** What the biller calls the number on the bill. */
const REF_LABEL: Partial<Record<BillType, string>> = {
  electricity: 'Consumer / service number (USC, CA No.)',
  water: 'Consumer / CAN number',
  gas: 'Customer / BP number',
  internet: 'Account / customer ID',
  dth: 'Subscriber / customer ID',
  mobile_postpaid: 'Mobile or account number',
};

const PROVIDERS: Partial<Record<BillType, string[]>> = {
  electricity: ['TSSPDCL', 'TSNPDCL', 'APSPDCL', 'APEPDCL', 'APCPDCL', 'BESCOM', 'MSEDCL (Mahavitaran)', 'TANGEDCO (TNEB)', 'KSEB', 'BSES Rajdhani', 'BSES Yamuna', 'Tata Power', 'Adani Electricity', 'CESC', 'WBSEDCL', 'TPDDL', 'PSPCL', 'UPPCL', 'Torrent Power'],
  water: ['HMWSSB', 'BWSSB', 'CMWSSB', 'Delhi Jal Board', 'MCGM Water'],
  gas: ['Bhagyanagar Gas', 'Mahanagar Gas', 'IGL', 'Gujarat Gas', 'Adani Total Gas', 'GAIL Gas'],
  internet: ['Airtel Xstream Fiber', 'JioFiber', 'ACT Fibernet', 'BSNL Bharat Fiber', 'Hathway', 'Excitel'],
  dth: ['Tata Play', 'Airtel Digital TV', 'Dish TV', 'd2h', 'Sun Direct'],
  mobile_postpaid: ['Airtel Postpaid', 'Jio Postpaid', 'Vi Postpaid', 'BSNL Postpaid'],
};
@Component({
  selector: 'nx-bill-form',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Add bill" fallback="/finance/bills" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-field"><label for="bf-type">Bill type</label>
            <select id="bf-type" formControlName="bill_type">
              @for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1].label }}</option> }
            </select></div>
          <div class="nx-field"><label for="bf-prov">Provider</label><input id="bf-prov" formControlName="provider" placeholder="e.g. TSSPDCL, Airtel Xstream Fiber" list="bf-prov-list" autocomplete="off" />
            <datalist id="bf-prov-list">@for (p of suggestions(); track p) { <option [value]="p"></option> }</datalist>
            @if (e('provider', 'Provider'); as m) { <span class="err">{{ m }}</span> }</div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="bf-amt">Amount (₹)</label><input id="bf-amt" formControlName="amount" inputmode="decimal" />
              @if (e('amount', 'Amount'); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-field"><label for="bf-due">Due date</label><input id="bf-due" type="date" formControlName="due_date" />
              @if (e('due_date', 'Due date'); as m) { <span class="err">{{ m }}</span> }</div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="bf-rec">Repeats</label>
              <select id="bf-rec" formControlName="recurrence">
                <option value="monthly">Monthly</option><option value="bimonthly">Every 2 months</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option><option value="none">Doesn't repeat</option>
              </select></div>
          </div>
          <div class="nx-field"><label for="bf-ref">{{ refLabel() }}</label>
            <input id="bf-ref" formControlName="ref" maxlength="30" autocapitalize="characters" placeholder="As printed on your bill" />
            @if (e('ref', 'Consumer number'); as m) { <span class="err">{{ m }}</span> }
            <span class="hint">Nexora reads your biller's SMS for this number: new bills update the amount and due date in Bills and the calendar, and payments mark the bill paid. The full number stays on this phone.</span></div>
          <label class="check"><input type="checkbox" formControlName="autopay" /> Paid automatically (autopay / standing instruction)</label>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save bill' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `.hint { font-size: 12px; color: var(--nx-muted); margin-top: 4px; display: block; } .check { display: flex; gap: 10px; align-items: center; font-size: 14px; } .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }`,
})
export class BillFormPage {
  private readonly svc = inject(BillsService);
  private readonly toast = inject(ToastService);
  private readonly numbers = inject(ConsumerNumbersService);
  private readonly nav = inject(NavController);
  readonly busy = signal(false);
  readonly types = Object.entries(BILL_TYPES) as Array<[BillType, (typeof BILL_TYPES)[BillType]]>;
  readonly form = inject(NonNullableFormBuilder).group({
    bill_type: ['electricity' as BillType],
    provider: ['', [Validators.required, Validators.maxLength(80)]],
    amount: ['', [Validators.required, rupeeAmount]],
    due_date: [toIsoDate(addDays(new Date(), 7)), Validators.required],
    recurrence: ['monthly' as BillRecurrence],
    ref: ['', [Validators.maxLength(30), Validators.pattern(/^\s*[A-Za-z0-9][A-Za-z0-9 /-]{2,29}\s*$/)]],
    autopay: [false],
  });

  private readonly type = toSignal(this.form.controls.bill_type.valueChanges, { initialValue: this.form.controls.bill_type.value });
  /** Common billers for the chosen type (the user can type any name). */
  readonly suggestions = computed(() => PROVIDERS[this.type()] ?? []);
  readonly refLabel = computed(() => REF_LABEL[this.type()] ?? 'Consumer / account number');

  e(name: 'provider' | 'amount' | 'due_date' | 'ref', label: string) {
    return errorText(this.form.controls[name], label);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    this.busy.set(true);
    const ref = v.ref.trim();
    try {
      const bill = await this.svc.add({
        provider: v.provider.trim(),
        bill_type: v.bill_type,
        consumer_ref_last4: refLast4(ref),
        expected_amount: parseRupees(v.amount)!,
        due_date: v.due_date,
        recurrence: v.recurrence,
        autopay: v.autopay,
        status: 'confirmed',
      });
      if (ref) await this.numbers.set(bill, ref).catch(() => undefined);
      await this.toast.show('Bill added. You will get reminders before it is due.', 'success');
      await this.nav.navigateBack('/finance/bills');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
