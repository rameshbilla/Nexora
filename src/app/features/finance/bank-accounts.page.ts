import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { parseRupees } from '../../shared/domain/money';
import { BankAccount } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { BankBadgeComponent } from './bank-badge.component';
import { errorText, last4 } from '../../shared/validators/validators';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-bank-accounts',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe, RouterLink, BankBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Banks" fallback="/tabs/finance">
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
            <p class="nx-muted small">Nexora never asks for your PIN or net-banking password. To share your account number and IFSC, add them on the bank's page: they stay on this phone.</p>
            <button class="nx-btn" type="submit" [disabled]="busy()">Save account</button>
          </form>
        }

        <div class="nx-section-head"><h2>Your banks</h2>@if (svc.banks().length) { <span class="nx-muted total">{{ svc.balance() | inr }}</span> }</div>
        <div class="grid" aria-label="Your banks">
          @for (b of svc.bankTiles(); track b.key) {
            <a class="bank nx-card" [class.cc]="b.kind === 'credit'" [routerLink]="b.link"
              [attr.aria-label]="b.kind === 'credit' ? b.name + ' ' + b.label + ', payable ' + (b.payable | inr) + (b.available !== null ? ', available limit ' + (b.available | inr) : '') : b.name + ' bank account' + (b.balance !== null ? ', balance ' + (b.balance | inr) : '')">
              <span class="bh">
                <nx-bank-badge [brand]="b.brand" [name]="b.name" [size]="48" />
                @if (b.kind === 'credit') { <ion-icon name="card-outline" class="ccic" aria-hidden="true"></ion-icon> }
              </span>
              <span class="name">{{ b.name }}</span>
              @if (b.kind === 'credit') {
                <span class="cclabel">{{ b.label }}</span>
                <b class="nx-amount" [class.nx-due]="b.payable > 0">{{ b.payable | inr }}</b>
                <small class="nx-muted">Payable@if (b.available !== null) { · Avl limit {{ b.available | inr }} }</small>
              } @else {
                <span class="cclabel acc">Bank account</span>
                @if (b.balance !== null) {
                  <b class="nx-amount" [class.nx-out]="b.balance < 0">{{ b.balance | inr }}</b>
                  <small class="nx-muted">{{ b.estimated ? 'Estimated' : 'As of ' + (b.at! | shortDate) }}</small>
                } @else {
                  <b class="nx-amount">—</b>
                }
              }
            </a>
          } @empty {
            <nx-empty-state class="span" icon="business-outline" title="No banks yet" text="Add your bank accounts so alerts are matched to the right one." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .small { font-size: 12px; margin: 0; }
    .total { font-weight: 600; font-variant-numeric: tabular-nums; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; }
    .span { grid-column: 1 / -1; }
    .bank { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 14px; text-decoration: none; color: inherit; min-width: 0; }
    .bank nx-bank-badge { margin-bottom: 6px; }
    .bank .name { font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
    .bank b { font-size: 17px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .bank small { font-size: 11px; }
    .bank .bh { display: flex; align-items: center; justify-content: space-between; width: 100%; margin-bottom: 6px; }
    .bank .bh nx-bank-badge { margin: 0; }
    .bank .ccic { font-size: 20px; color: var(--nx-danger); }
    .cclabel { font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .03em; color: var(--nx-danger); background: var(--nx-danger-soft); padding: 1px 6px; border-radius: 6px; }
    .cclabel.acc { color: var(--nx-muted); background: var(--nx-surface-2); }
  `,
})
export class BankAccountsPage implements OnInit {
  readonly svc = inject(FinanceService);
  private readonly toast = inject(ToastService);
  readonly adding = signal(false);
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
