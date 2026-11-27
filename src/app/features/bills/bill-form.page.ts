import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BILL_TYPES } from '../../shared/domain/catalog';
import { addDays, toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { BillRecurrence, BillType } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { errorText, last4, rupeeAmount } from '../../shared/validators/validators';
import { BillsService } from './bills.service';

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
          <div class="nx-field"><label for="bf-prov">Provider</label><input id="bf-prov" formControlName="provider" placeholder="e.g. BSES Rajdhani, Airtel" />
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
            <div class="nx-field"><label for="bf-ref">Consumer no. (last 4)</label><input id="bf-ref" formControlName="ref" inputmode="numeric" maxlength="4" />
              @if (e('ref', 'Consumer number'); as m) { <span class="err">{{ m }}</span> }</div>
          </div>
          <label class="check"><input type="checkbox" formControlName="autopay" /> Paid automatically (autopay / standing instruction)</label>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save bill' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `.check { display: flex; gap: 10px; align-items: center; font-size: 14px; } .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }`,
})
export class BillFormPage {
  private readonly svc = inject(BillsService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly busy = signal(false);
  readonly types = Object.entries(BILL_TYPES) as Array<[BillType, (typeof BILL_TYPES)[BillType]]>;
  readonly form = inject(NonNullableFormBuilder).group({
    bill_type: ['electricity' as BillType],
    provider: ['', [Validators.required, Validators.maxLength(80)]],
    amount: ['', [Validators.required, rupeeAmount]],
    due_date: [toIsoDate(addDays(new Date(), 7)), Validators.required],
    recurrence: ['monthly' as BillRecurrence],
    ref: ['', last4],
    autopay: [false],
  });

  e(name: 'provider' | 'amount' | 'due_date' | 'ref', label: string) {
    return errorText(this.form.controls[name], label);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    this.busy.set(true);
    try {
      await this.svc.add({
        provider: v.provider.trim(),
        bill_type: v.bill_type,
        consumer_ref_last4: v.ref || null,
        expected_amount: parseRupees(v.amount)!,
        due_date: v.due_date,
        recurrence: v.recurrence,
        autopay: v.autopay,
        status: 'confirmed',
      });
      await this.toast.show('Bill added. You will get reminders before it is due.', 'success');
      await this.nav.navigateBack('/finance/bills');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
