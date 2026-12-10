import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { NavController } from '@ionic/angular';
import { IonContent } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { TxnChannel, TxnDirection } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-transaction-form',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Add transaction" fallback="/tabs/finance" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-segment" role="radiogroup" aria-label="Type">
            <button type="button" role="radio" [class.active]="form.controls.direction.value === 'debit'" [attr.aria-checked]="form.controls.direction.value === 'debit'" (click)="form.controls.direction.setValue('debit')">Expense</button>
            <button type="button" role="radio" [class.active]="form.controls.direction.value === 'credit'" [attr.aria-checked]="form.controls.direction.value === 'credit'" (click)="form.controls.direction.setValue('credit')">Income</button>
          </div>
          <div class="nx-field">
            <label for="tx-amount">Amount (₹)</label>
            <input id="tx-amount" formControlName="amount" inputmode="decimal" placeholder="0" />
            @if (err('amount', 'Amount'); as e) { <span class="err">{{ e }}</span> }
          </div>
          <div class="nx-field">
            <label for="tx-payee">{{ form.controls.direction.value === 'credit' ? 'Received from' : 'Paid to' }}</label>
            <input id="tx-payee" formControlName="counterparty" placeholder="e.g. Swiggy, Salary" />
            @if (err('counterparty', 'This field'); as e) { <span class="err">{{ e }}</span> }
          </div>
          <div class="nx-grid-2">
            <div class="nx-field">
              <label for="tx-date">Date</label>
              <input id="tx-date" type="date" formControlName="date" [max]="today" />
            </div>
            <div class="nx-field">
              <label for="tx-channel">Paid via</label>
              <select id="tx-channel" formControlName="channel">
                @for (c of channels; track c.id) { <option [value]="c.id">{{ c.label }}</option> }
              </select>
            </div>
          </div>
          <div class="nx-field">
            <label for="tx-account">Account</label>
            <select id="tx-account" formControlName="bankAccountId">
              <option value="">Cash / other</option>
              @for (a of svc.accounts(); track a.id) { <option [value]="a.id">{{ a.bank_name }} ••{{ a.last4 }}</option> }
            </select>
          </div>
          <div class="nx-field">
            <label for="tx-cat">Category</label>
            <select id="tx-cat" formControlName="categoryId">
              <option value="">Uncategorized</option>
              @for (c of svc.categories(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }
            </select>
          </div>
          <div class="nx-field">
            <label for="tx-note">Note (optional)</label>
            <input id="tx-note" formControlName="description" maxlength="140" />
          </div>
          <label class="check"><input type="checkbox" formControlName="isSelfTransfer" /> Transfer between my own accounts (not counted as income or expense)</label>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save transaction' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `.check { display: flex; gap: 10px; align-items: flex-start; font-size: 13.5px; } .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }`,
})
export class TransactionFormPage implements OnInit {
  readonly svc = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly route = inject(ActivatedRoute);
  readonly busy = signal(false);
  readonly today = toIsoDate(new Date());
  readonly channels: Array<{ id: TxnChannel; label: string }> = [
    { id: 'upi', label: 'UPI' },
    { id: 'card', label: 'Card' },
    { id: 'cash', label: 'Cash' },
    { id: 'netbanking', label: 'Net banking' },
    { id: 'neft', label: 'NEFT/IMPS' },
    { id: 'atm', label: 'ATM' },
    { id: 'other', label: 'Other' },
  ];

  readonly form = inject(NonNullableFormBuilder).group({
    direction: ['debit' as TxnDirection],
    amount: ['', [Validators.required, rupeeAmount]],
    counterparty: ['', [Validators.required, Validators.maxLength(80)]],
    date: [this.today, Validators.required],
    channel: ['upi' as TxnChannel],
    bankAccountId: [''],
    categoryId: [''],
    description: [''],
    isSelfTransfer: [false],
  });

  /** Opened from a card ("Add transaction"): that card is preselected and saving returns to it. */
  private fromAccount: string | null = null;

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    const id = this.route.snapshot.queryParamMap.get('account');
    const a = id ? this.svc.accounts().find((x) => x.id === id) : undefined;
    if (a) {
      this.fromAccount = a.id;
      const card = a.account_type === 'credit_card' || a.account_type === 'debit_card';
      this.form.patchValue({ bankAccountId: a.id, ...(card ? { channel: 'card' as TxnChannel } : {}) });
    }
  }

  err(name: 'amount' | 'counterparty', label: string) {
    return errorText(this.form.controls[name], label);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    this.busy.set(true);
    try {
      await this.svc.addManual({
        direction: v.direction,
        amount: parseRupees(v.amount)!,
        date: v.date,
        counterparty: v.counterparty,
        description: v.description,
        bankAccountId: v.bankAccountId || null,
        categoryId: v.categoryId || null,
        channel: v.channel,
        reference: null,
        isSelfTransfer: v.isSelfTransfer,
      });
      await this.toast.show('Transaction saved', 'success');
      await this.nav.navigateBack(this.fromAccount ? ['/finance/cards', this.fromAccount] : ['/tabs/finance']);
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
