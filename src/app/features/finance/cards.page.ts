import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { shortDate } from '../../shared/domain/dates';
import { BankAccount } from '../../shared/models/domain';
import { BillsService } from '../bills/bills.service';
import { FinanceService } from './finance.service';
import { FlipCardComponent } from './flip-card.component';

export const CARD_NETWORKS = ['Visa', 'Mastercard', 'RuPay', 'Amex', 'Diners'] as const;

/**
 * Credit cards. A card is a bank_accounts row with account_type = credit_card, so card
 * alerts ("spent on card XX1234") are matched to it by last 4 digits like any account.
 * Card number, CVV and PINs live only in the on-device vault (CardVaultService).
 */
@Component({
  selector: 'nx-cards',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, FlipCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Cards" fallback="/tabs/finance">
        <a class="nx-icon-btn" routerLink="/finance/cards/new" [queryParams]="tab() === 'debit' ? { type: 'debit' } : {}" [attr.aria-label]="tab() === 'debit' ? 'Add debit card' : 'Add credit card'"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        <div class="nx-segment" role="tablist" aria-label="Card type">
          <button type="button" role="tab" [class.active]="tab() === 'debit'" [attr.aria-selected]="tab() === 'debit'" (click)="tab.set('debit')">Debit ({{ svc.debitCards().length }})</button>
          <button type="button" role="tab" [class.active]="tab() === 'credit'" [attr.aria-selected]="tab() === 'credit'" (click)="tab.set('credit')">Credit ({{ svc.creditCards().length }})</button>
        </div>
        @for (s of list(); track s.card.id; let i = $index) {
          <section class="item">
            <nx-flip-card [card]="s.card" [index]="i" [balance]="s.balance?.balance ?? null" />
            <a class="stats nx-card" [routerLink]="['/finance/cards', s.card.id]">
              <span><small>Spent this month</small><b class="nx-amount">{{ s.monthSpend | inr }}</b></span>
              <span><small>Transactions</small><b>{{ s.monthCount }}</b></span>
              @if (tab() === 'credit') {
                <span><small>Payable</small><b class="nx-amount" [class.nx-due]="s.outstanding > 0">{{ s.outstanding | inr }}</b>@if (s.available !== null) { <small>Avl {{ s.available | inr }}</small> }</span>
              } @else {
                @if (s.balance; as b) {
                  <span><small>Avl balance · {{ when(b.at) }}</small><b class="nx-amount" [class.nx-out]="b.balance < 0">{{ b.balance | inr }}</b></span>
                } @else {
                  <span><small>Refunds this month</small><b class="nx-amount">{{ s.monthCredits | inr }}</b></span>
                }
              }
              <ion-icon name="chevron-forward" class="nx-muted"></ion-icon>
            </a>
            <a class="addtx" routerLink="/finance/transactions/new" [queryParams]="{ account: s.card.id }"><ion-icon name="add-circle-outline"></ion-icon> Add transaction on this card</a>
            @if (tab() === 'credit') {
              @if (billFor(s.card); as v) {
                <a class="billstrip nx-card" [class.late]="v.status === 'overdue'" [class.paid]="v.status === 'paid'" [routerLink]="['/finance/bills', v.bill.id]">
                  <ion-icon name="receipt-outline"></ion-icon>
                  @if (v.status === 'paid') {
                    <span>Bill of {{ v.bill.expected_amount | inr }} paid · due was {{ when(v.bill.due_date) }}</span>
                  } @else {
                    <span>Bill <b>{{ v.bill.expected_amount - v.paidAmount | inr }}</b>@if (v.bill.min_due && v.paidAmount < v.bill.min_due) { · min {{ v.bill.min_due - v.paidAmount | inr }} } · due <b>{{ when(v.bill.due_date) }}</b></span>
                    <span class="days">{{ v.daysToDue < 0 ? 'Overdue ' + -v.daysToDue + 'd' : v.daysToDue === 0 ? 'Today' : v.daysToDue + 'd left' }}</span>
                  }
                </a>
              }
            }
          </section>
        } @empty {
          @if (tab() === 'credit') {
            <nx-empty-state icon="card-outline" title="No credit cards yet" text="Add a card to see its spends, dues and available limit, and keep its details safely on this phone.">
              <a class="nx-btn sm" routerLink="/finance/cards/new">Add credit card</a>
            </nx-empty-state>
          } @else {
            <nx-empty-state icon="card-outline" title="No debit cards yet" text="Add a debit card to see its spends and keep its details safely on this phone.">
              <a class="nx-btn sm" routerLink="/finance/cards/new" [queryParams]="{ type: 'debit' }">Add debit card</a>
            </nx-empty-state>
          }
        }
        @if (list().length) {
          <p class="nx-muted note"><ion-icon name="lock-closed-outline"></ion-icon> Tap a card to flip it. Card number, CVV and PINs are encrypted on this phone only and need your fingerprint or screen lock to view.</p>
          <a class="nx-muted note backup" routerLink="/settings/passwords/backup"><ion-icon name="cloud-download-outline"></ion-icon> <span>These details are deleted if Nexora is uninstalled. <b>Save an encrypted backup</b> before reinstalling or changing phones.</span></a>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .item { display: flex; flex-direction: column; gap: 8px; }
    .stats { display: grid; grid-template-columns: 1fr auto 1fr auto; gap: 10px; align-items: center; padding: 10px 14px; text-decoration: none; color: inherit; }
    .stats span { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .stats small { font-size: 11px; color: var(--nx-muted); }
    .stats b { font-size: 14.5px; font-variant-numeric: tabular-nums; }
    .billstrip { display: flex; align-items: center; gap: 8px; padding: 9px 14px; font-size: 13px; text-decoration: none; color: inherit; border-left: 3px solid var(--nx-warning); }
    .billstrip.late { border-left-color: var(--nx-danger); }
    .billstrip.paid { border-left-color: var(--nx-success); color: var(--nx-muted); }
    .billstrip span:not(.days) { flex: 1; min-width: 0; }
    .billstrip .days { font-weight: 600; font-size: 12px; white-space: nowrap; }
    .billstrip.late .days { color: var(--nx-danger); }
    .addtx { display: flex; align-items: center; justify-content: center; gap: 6px; padding: 8px; border: 1.5px dashed var(--nx-line); border-radius: 14px; color: var(--nx-primary); font-size: 13px; font-weight: 500; text-decoration: none; }
    .backup { text-decoration: none; }
    .backup b { color: var(--nx-primary); }
    .note { font-size: 12px; display: flex; gap: 6px; align-items: flex-start; margin: 0; }
  `,
})
export class CardsPage implements OnInit {
  readonly svc = inject(FinanceService);
  private readonly bills = inject(BillsService);
  readonly tab = signal<'credit' | 'debit'>('debit');

  when(iso: string) {
    return shortDate(iso);
  }
  readonly list = computed(() => (this.tab() === 'credit' ? this.svc.cardSummaries() : this.svc.debitCardSummaries()));

  /** Current statement bill for a credit card (from statement SMS / email). */
  billFor(card: BankAccount) {
    return this.bills.cardBill(card);
  }

  ngOnInit(): void {
    void this.svc.load();
    void this.bills.load();
  }
}
