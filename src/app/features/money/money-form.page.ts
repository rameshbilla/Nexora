import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRouterOutlet, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { parseRupees } from '../../shared/domain/money';
import { EntryType, methodOf, moneyError, PAY_MODES, transferGroupOf } from '../../shared/domain/money-manager';
import { PayMode, Transaction } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { goBack } from '../../shared/ui/go-back';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { MoneyInput, MoneyService } from './money.service';
import { rupeesText } from './shared/fin-ui';
import { FinanceFilesComponent } from './shared/finance-files.component';
import { PaymentLinkService } from './shared/payment-link.service';

/** Add or edit an income, expense or transfer, with receipts. */
@Component({
  selector: 'nx-money-form',
  imports: [IonContent, IonIcon, ReactiveFormsModule, RouterLink, BackHeaderComponent, FinanceFilesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Transaction' : 'Add transaction'" fallback="/money" />
      <main class="nx-page">
        @if (missing()) {
          <p class="nx-muted">This transaction was deleted.</p>
        } @else {
          @if (imported()) { <div class="nx-banner info"><ion-icon name="mail-outline"></ion-icon><span>Found in your {{ imported() }}. Editing it here changes Nexora’s copy only.</span></div> }
          <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
            <div class="nx-segment" role="radiogroup" aria-label="Type">
              @for (t of types; track t.key) {
                <button type="button" role="radio" [class.active]="type() === t.key" [attr.aria-checked]="type() === t.key" (click)="form.controls.type.setValue(t.key)">{{ t.label }}</button>
              }
            </div>
            <div class="nx-field amount">
              <label for="mf-amount">Amount (₹)</label>
              <input id="mf-amount" formControlName="amount" inputmode="decimal" placeholder="0" autocomplete="off" />
              @if (err('amount', 'Amount'); as e) { <span class="err">{{ e }}</span> }
            </div>
            <div class="nx-field"><label for="mf-date">Date</label><input id="mf-date" type="date" formControlName="date" [max]="today" /></div>

            @if (type() === 'transfer') {
              <div class="nx-grid-2">
                <div class="nx-field"><label for="mf-from">From account</label>
                  <select id="mf-from" formControlName="accountId">
                    <option value="">Cash</option>
                    @for (a of svc.accounts(); track a.id) { <option [value]="a.id">{{ label(a.id) }}</option> }
                  </select></div>
                <div class="nx-field"><label for="mf-to">To account</label>
                  <select id="mf-to" formControlName="toAccountId">
                    <option value="">Cash</option>
                    @for (a of svc.accounts(); track a.id) { <option [value]="a.id">{{ label(a.id) }}</option> }
                  </select></div>
              </div>
              <p class="hint">Transfers between your own accounts are not counted as income or expense.</p>
            } @else {
              <div class="nx-field">
                <label for="mf-title">{{ type() === 'income' ? 'Received from' : 'Paid to / for' }}</label>
                <input id="mf-title" formControlName="title" maxlength="120" [placeholder]="type() === 'income' ? 'e.g. Salary, Rent received' : 'e.g. Swiggy, Vegetables'" />
              </div>
              <div class="nx-field">
                <span class="lblrow"><label for="mf-cat">Category</label><a routerLink="/finance/categories">Add category</a></span>
                <select id="mf-cat" formControlName="categoryId">
                  <option value="">Uncategorised</option>
                  @for (c of cats(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }
                </select>
              </div>
              <div class="nx-field"><label for="mf-acc">Account</label>
                <select id="mf-acc" formControlName="accountId">
                  <option value="">Cash / other</option>
                  @for (a of svc.accounts(); track a.id) { <option [value]="a.id">{{ label(a.id) }}</option> }
                </select></div>
            }
            <div class="nx-field">
              <span class="lblrow"><label>Payment method</label></span>
              <div class="modes" role="radiogroup" aria-label="Payment method">
                @for (m of modes; track m.key) {
                  <button type="button" role="radio" [class.on]="form.controls.method.value === m.key" [attr.aria-checked]="form.controls.method.value === m.key" (click)="form.controls.method.setValue(m.key)"><ion-icon [name]="m.icon"></ion-icon>{{ m.label }}</button>
                }
              </div>
            </div>
            <div class="nx-field"><label for="mf-notes">Notes (optional)</label><textarea id="mf-notes" formControlName="notes" rows="2" maxlength="500"></textarea></div>
            @if (formError()) { <p class="err" role="alert">{{ formError() }}</p> }
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save' }}</button>
          </form>

          <section class="nx-card">
            <nx-finance-files type="transaction" [entityId]="id()" [ensure]="ensure" />
          </section>

          @if (id()) {
            @if (confirmDelete()) {
              <div class="nx-card confirm" role="alertdialog" aria-label="Confirm delete">
                <p>Delete this {{ type() === 'transfer' ? 'transfer (both sides)' : 'transaction' }} and its receipts? This cannot be undone.</p>
                <div class="nx-grid-2">
                  <button class="nx-btn danger sm" type="button" (click)="remove()" [disabled]="busy()">Delete</button>
                  <button class="nx-btn outline sm" type="button" (click)="confirmDelete.set(false)">Cancel</button>
                </div>
              </div>
            } @else {
              <button class="nx-btn ghost danger-text" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete</button>
            }
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .amount input { font: 600 24px var(--nx-font-display); }
    .err { color: var(--nx-danger); font-size: 12.5px; margin: 0; }
    .hint { margin: -6px 0 0; font-size: 12.5px; color: var(--nx-muted); }
    .lblrow { display: flex; justify-content: space-between; align-items: center; }
    .lblrow label { font-size: 13px; font-weight: 600; color: var(--nx-muted); }
    .lblrow a { font-size: 12.5px; color: var(--nx-primary); text-decoration: none; }
    .modes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .modes button { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 9px 2px; border: 1.5px solid var(--nx-line); border-radius: 12px; background: var(--nx-surface); color: var(--nx-ink); font: 500 12px var(--nx-font-body); cursor: pointer; }
    .modes button ion-icon { font-size: 18px; color: var(--nx-muted); }
    .modes button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .modes button.on ion-icon { color: var(--nx-primary); }
    .confirm p { margin: 0 0 10px; font-size: 14px; }
    .danger-text { color: var(--nx-danger); }
  `,
})
export class MoneyFormPage implements OnInit {
  readonly svc = inject(MoneyService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly outlet = inject(IonRouterOutlet, { optional: true });
  private readonly links = inject(PaymentLinkService);
  private readonly route = inject(ActivatedRoute);

  readonly today = todayIso();
  readonly modes = PAY_MODES;
  readonly types: { key: EntryType; label: string }[] = [
    { key: 'expense', label: 'Expense' },
    { key: 'income', label: 'Income' },
    { key: 'transfer', label: 'Transfer' },
  ];
  readonly id = signal<string | null>(null);
  readonly missing = signal(false);
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly formError = signal<string | null>(null);
  readonly imported = signal<string | null>(null);
  private original: Transaction | null = null;

  readonly form = inject(NonNullableFormBuilder).group({
    type: ['expense' as EntryType],
    amount: ['', [Validators.required, rupeeAmount]],
    date: [this.today, Validators.required],
    time: [new Date().toTimeString().slice(0, 5)],
    title: [''],
    categoryId: [''],
    method: ['upi' as PayMode],
    accountId: [''],
    toAccountId: [''],
    notes: [''],
  });

  readonly type = toSignal(this.form.controls.type.valueChanges, { initialValue: 'expense' as EntryType });
  readonly cats = computed(() => {
    const kind = this.type() === 'income' ? 'income' : 'expense';
    return this.svc.categories().filter((c) => c.kind === kind);
  });

  /** Receipts on a new entry: save it first. */
  readonly ensure = async (): Promise<string | null> => {
    if (this.id()) return this.id();
    const saved = await this.persist();
    return saved?.id ?? null;
  };

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      const t = this.route.snapshot.queryParamMap.get('type');
      if (t === 'income' || t === 'transfer') this.form.controls.type.setValue(t);
      return;
    }
    const t = this.svc.txn(id);
    if (!t) {
      this.missing.set(true);
      return;
    }
    // A loan payment is corrected in its loan, which updates this entry too.
    await this.links.loadLoanPayments();
    const loan = t.source === 'manual' ? this.links.loanPaymentOf(t.id) : null;
    if (loan) {
      this.links.toEdit.set(loan.payment.id);
      await this.nav.navigateForward(['/lending', loan.rec.id], { replaceUrl: true, animated: false });
      return;
    }
    // The same for a bill payment.
    await this.links.loadBillPayments();
    const paid = t.source === 'manual' ? this.links.billPaymentOf(t.id) : null;
    if (paid) {
      await this.nav.navigateForward(paid.bill.bill_type === 'credit_card' ? ['/finance/bills', paid.bill.id] : ['/bills', paid.bill.id], { replaceUrl: true, animated: false });
      return;
    }
    this.original = t;
    this.id.set(t.id);
    const partner = this.svc.partner(t);
    const isTransfer = t.is_self_transfer && !!transferGroupOf(t);
    const debit = isTransfer && t.direction === 'credit' && partner ? partner : t;
    const credit = isTransfer ? (debit === t ? partner : t) : undefined;
    const at = new Date(t.txn_at);
    this.form.patchValue({
      type: isTransfer ? 'transfer' : t.is_self_transfer ? 'transfer' : t.direction === 'credit' ? 'income' : 'expense',
      amount: rupeesText(t.amount),
      date: `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`,
      time: at.toTimeString().slice(0, 5),
      title: t.counterparty || t.description,
      categoryId: t.category_id ?? '',
      method: methodOf(t.channel),
      accountId: (isTransfer ? debit.bank_account_id : t.bank_account_id) ?? '',
      toAccountId: credit?.bank_account_id ?? '',
      notes: t.note ?? '',
    });
    if (t.source === 'sms' || t.source === 'email') this.imported.set(t.source === 'sms' ? 'SMS' : 'email');
  }

  label(id: string): string {
    return this.svc.accountLabel(id);
  }

  err(name: 'amount', label: string) {
    return errorText(this.form.controls[name], label);
  }

  private input(): MoneyInput | null {
    this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    const amount = parseRupees(v.amount);
    const problem = this.form.controls.amount.invalid
      ? 'Enter the amount.'
      : moneyError({ type: v.type, amount, date: v.date, title: v.title, fromAccount: v.type === 'transfer' ? v.accountId || 'cash' : null, toAccount: v.type === 'transfer' ? v.toAccountId || 'cash' : null }, this.today);
    this.formError.set(problem);
    if (problem) return null;
    return {
      type: v.type,
      amount: amount!,
      date: v.date,
      // No time box: a new record takes the time it is saved; an edit keeps its original time.
      time: this.original ? v.time : new Date().toTimeString().slice(0, 5),
      categoryId: v.categoryId || null,
      method: v.method,
      accountId: v.accountId || null,
      toAccountId: v.toAccountId || null,
      title: v.title,
      notes: v.notes,
    };
  }

  private async persist(): Promise<Transaction | null> {
    const input = this.input();
    if (!input) return null;
    const saved = this.original ? await this.svc.update(this.original, input) : await this.svc.add(input);
    this.original = saved;
    this.id.set(saved.id);
    return saved;
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const wasNew = !this.route.snapshot.paramMap.get('id');
      const saved = await this.persist();
      if (!saved) return;
      await this.toast.show(wasNew ? 'Saved' : 'Changes saved', 'success');
      // Back to where the entry was opened from, not always the Money page.
      await goBack(this.outlet, this.nav, '/money');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    if (!this.original) return;
    this.busy.set(true);
    try {
      await this.svc.remove(this.original);
      await this.toast.show('Deleted', 'success');
      await this.nav.navigateBack('/money');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
