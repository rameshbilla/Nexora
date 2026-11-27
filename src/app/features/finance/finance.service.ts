import { computed, inject, Injectable, signal } from '@angular/core';
import { DataStore } from '../../core/state/data-store';
import { parseBankAlert, ParsedBankAlert } from '../../shared/domain/bank-alert-parser';
import { transactionDedupeKey } from '../../shared/domain/dedupe';
import { startOfMonth } from '../../shared/domain/dates';
import { bankWise, bucketBars, categoryWise, dailyBars, estimatedBalance, balanceTrend, monthSummary } from '../../shared/domain/summary';
import { NewRow, Paise, Transaction, TxnChannel, TxnDirection } from '../../shared/models/domain';

export interface ManualTxnInput {
  direction: TxnDirection;
  amount: Paise;
  date: string;
  counterparty: string;
  description: string;
  bankAccountId: string | null;
  categoryId: string | null;
  channel: TxnChannel;
  reference: string | null;
  isSelfTransfer: boolean;
}

@Injectable({ providedIn: 'root' })
export class FinanceService {
  private readonly store = inject(DataStore);

  readonly month = signal(startOfMonth(new Date()));
  readonly transactions = this.store.transactions.items;
  readonly accounts = this.store.bankAccounts.items;
  readonly categories = this.store.categories.items;
  readonly loading = computed(() => this.store.transactions.loading());
  readonly error = this.store.transactions.error;

  readonly confirmed = computed(() => this.transactions().filter((t) => t.status === 'confirmed'));
  readonly suggested = computed(() => this.transactions().filter((t) => t.status === 'suggested'));

  readonly summary = computed(() => monthSummary(this.month(), this.transactions(), this.store.expenses.items()));
  readonly bars = computed(() => bucketBars(dailyBars(this.month(), this.transactions()), 15));
  readonly byBank = computed(() => bankWise(this.month(), this.transactions(), this.accounts()));
  readonly byCategory = computed(() => categoryWise(this.month(), this.transactions(), this.store.expenses.items(), this.categories()));

  readonly openingBalance = computed(() => this.accounts().filter((a) => a.is_own && a.account_type !== 'credit_card').reduce((s, a) => s + a.opening_balance, 0));
  readonly balance = computed(() => estimatedBalance(this.transactions(), this.openingBalance()));
  readonly trend = computed(() => balanceTrend(this.transactions(), this.openingBalance()));

  readonly monthTransactions = computed(() => {
    const m = this.month();
    return this.transactions().filter((t) => {
      const d = new Date(t.txn_at);
      return t.status !== 'rejected' && d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth();
    });
  });

  load(force = false) {
    return Promise.all([
      this.store.transactions.load(force),
      this.store.bankAccounts.load(force),
      this.store.categories.load(force),
      this.store.expenses.load(force),
    ]);
  }

  shiftMonth(delta: number): void {
    const m = this.month();
    this.month.set(new Date(m.getFullYear(), m.getMonth() + delta, 1));
  }

  accountLabel(id: string | null): string {
    const a = this.accounts().find((x) => x.id === id);
    return a ? a.bank_name : 'Cash / other';
  }

  categoryName(id: string | null): string {
    return this.categories().find((c) => c.id === id)?.name ?? 'Uncategorized';
  }

  async addManual(input: ManualTxnInput): Promise<Transaction> {
    const account = this.accounts().find((a) => a.id === input.bankAccountId);
    const txnAt = new Date(`${input.date}T12:00:00`).toISOString();
    const row: NewRow<'transactions'> = {
      bank_account_id: input.bankAccountId,
      direction: input.direction,
      amount: input.amount,
      txn_at: txnAt,
      channel: input.channel,
      counterparty: input.counterparty.trim(),
      description: input.description.trim() || input.counterparty.trim(),
      reference: input.reference?.trim() || null,
      category_id: input.categoryId,
      is_self_transfer: input.isSelfTransfer,
      source: 'manual',
      source_message_id: null,
      status: 'confirmed',
      dedupe_key: transactionDedupeKey({
        accountLast4: account?.last4 ?? null,
        direction: input.direction,
        amount: input.amount,
        txnAt,
        reference: input.reference ?? `manual-${crypto.randomUUID()}`,
      }),
    };
    return this.store.transactions.add(row);
  }

  /** Parses text the user shared or pasted (e.g. a bank SMS) without any AI. */
  parseShared(text: string): ParsedBankAlert | null {
    return parseBankAlert(text);
  }

  /**
   * Saves a parsed alert. High-confidence parses are confirmed; others go to the Review
   * queue as suggestions. The dedupe key stops the same alert being stored twice.
   */
  async saveParsed(p: ParsedBankAlert, origin: { source: 'shared' | 'sms'; messageId: string | null } = { source: 'shared', messageId: null }): Promise<Transaction> {
    const account = this.accounts().find((a) => p.accountLast4 && a.last4 === p.accountLast4) ?? null;
    const txnAt = p.txnDate ? new Date(`${p.txnDate}T12:00:00`).toISOString() : new Date().toISOString();
    return this.store.transactions.add({
      bank_account_id: account?.id ?? null,
      direction: p.direction,
      amount: p.amount,
      txn_at: txnAt,
      channel: p.channel,
      counterparty: p.counterparty ?? (p.direction === 'credit' ? 'Credit' : 'Debit'),
      description: p.bank ? `${p.bank} alert` : 'Shared bank alert',
      reference: p.reference,
      category_id: null,
      is_self_transfer: false,
      source: origin.source,
      source_message_id: origin.messageId,
      status: p.confidence >= 0.85 ? 'confirmed' : 'suggested',
      dedupe_key: transactionDedupeKey({ accountLast4: p.accountLast4, direction: p.direction, amount: p.amount, txnAt, reference: p.reference }),
    });
  }

  confirm(id: string) {
    return this.store.transactions.patch(id, { status: 'confirmed' });
  }

  reject(id: string) {
    return this.store.transactions.patch(id, { status: 'rejected' });
  }

  setCategory(id: string, categoryId: string | null) {
    return this.store.transactions.patch(id, { category_id: categoryId });
  }

  setSelfTransfer(id: string, value: boolean) {
    return this.store.transactions.patch(id, { is_self_transfer: value });
  }

  remove(id: string) {
    return this.store.transactions.remove(id);
  }

  addBankAccount(row: NewRow<'bank_accounts'>) {
    return this.store.bankAccounts.add(row);
  }
}
