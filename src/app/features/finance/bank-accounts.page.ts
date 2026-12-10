import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { parseRupees } from '../../shared/domain/money';
import { BankAccount } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { canCheckBalance } from '../../shared/domain/balance-enquiry';
import { BalanceCheckComponent } from './balance-check.component';
import { errorText, last4 } from '../../shared/validators/validators';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-bank-accounts',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe, BalanceCheckComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Banks & accounts" fallback="/tabs/finance">
        <button class="nx-icon-btn" type="button" (click)="adding.set(!adding())" aria-label="Add account"><ion-icon name="add"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        @if (adding()) {
          <form class="nx-card nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
            <div class="nx-field"><label for="ba-bank">Bank or card name</label><input id="ba-bank" formControlName="bank_name" placeholder="HDFC Bank" />
              @if (e('bank_name', 'Bank name'); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="ba-type">Type</label>
                <select id="ba-type" formControlName="account_type">
                  <option value="savings">Savings</option><option value="current">Current</option><option value="credit_card">Credit card</option><option value="wallet">Wallet</option>
                </select></div>
              <div class="nx-field"><label for="ba-last4">Last 4 digits</label><input id="ba-last4" formControlName="last4" inputmode="numeric" maxlength="4" />
                @if (e('last4', 'Last 4 digits'); as m) { <span class="err">{{ m }}</span> }</div>
            </div>
            <div class="nx-field"><label for="ba-open">Current balance (₹, optional)</label><input id="ba-open" formControlName="opening" inputmode="decimal" /></div>
            <p class="nx-muted small">Nexora never asks for your full account number, PIN or net-banking password.</p>
            <button class="nx-btn" type="submit" [disabled]="busy()">Save account</button>
          </form>
        }

        <div class="nx-section-head"><h2>This month by account</h2></div>
        <div class="nx-list">
          @for (row of svc.byBank(); track row.label) {
            <div class="nx-row">
              <span class="nx-tile blue"><ion-icon name="business-outline"></ion-icon></span>
              <span class="body"><span class="title">{{ row.label }}</span><span class="sub">In {{ row.income | inr }}</span></span>
              <span class="trail nx-out">−{{ row.expense | inr }}</span>
            </div>
          } @empty {
            <nx-empty-state icon="business-outline" title="No activity this month" />
          }
        </div>

        <div class="nx-section-head"><h2>Your accounts</h2></div>
        <div class="nx-list">
          @for (a of svc.accounts(); track a.id) {
            <div class="acct">
              <div class="nx-row">
                <span class="nx-tile" [class]="'nx-tile ' + (a.account_type === 'credit_card' ? 'violet' : 'green')"><ion-icon [name]="a.account_type === 'credit_card' ? 'card-outline' : 'wallet-outline'"></ion-icon></span>
                <span class="body"><span class="title">{{ a.bank_name }} ••{{ a.last4 }}</span><span class="sub">{{ typeLabel(a) }}{{ a.nickname ? ' · ' + a.nickname : '' }}</span></span>
                @if (canCheck(a)) {
                  @if (svc.reportedBalance(a.id); as r) { <span class="trail bal"><b>{{ r.balance | inr }}</b><small>{{ r.at | shortDate }}</small></span> }
                }
              </div>
              @if (canCheck(a)) { <nx-balance-check class="check" [account]="a" /> }
            </div>
          } @empty {
            <nx-empty-state icon="wallet-outline" title="No accounts yet" text="Add your bank accounts so alerts are matched to the right one." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .small { font-size: 12px; margin: 0; }
    .acct { display: flex; flex-direction: column; }
    .check { padding: 0 14px 10px 66px; }
    .bal { display: flex; flex-direction: column; align-items: flex-end; }
    .bal small { font-size: 11px; color: var(--nx-muted); }
  `,
})
export class BankAccountsPage implements OnInit {
  readonly svc = inject(FinanceService);
  private readonly toast = inject(ToastService);
  readonly adding = signal(false);
  readonly canCheck = canCheckBalance;
  readonly busy = signal(false);
  readonly form = inject(NonNullableFormBuilder).group({
    bank_name: ['', [Validators.required, Validators.maxLength(60)]],
    account_type: ['savings' as BankAccount['account_type']],
    last4: ['', [Validators.required, last4]],
    opening: [''],
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  e(name: 'bank_name' | 'last4', label: string) {
    return errorText(this.form.controls[name], label);
  }

  typeLabel(a: BankAccount) {
    return { savings: 'Savings', current: 'Current', credit_card: 'Credit card', debit_card: 'Debit card', wallet: 'Wallet', cash: 'Cash' }[a.account_type];
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.busy.set(true);
    try {
      const { linked } = await this.svc.addBankAccount({
        bank_name: v.bank_name.trim(),
        account_type: v.account_type,
        last4: v.last4,
        nickname: null,
        is_own: true,
        credit_limit: null,
        opening_balance: parseRupees(v.opening) ?? 0,
      });
      this.form.reset();
      this.adding.set(false);
      await this.toast.show(linked ? `Account added. ${linked} earlier transaction${linked === 1 ? '' : 's'} linked to it.` : 'Account added', 'success');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
