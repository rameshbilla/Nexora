import { computed, inject, Injectable } from '@angular/core';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { transactionDedupeKey } from '../../shared/domain/dedupe';
import { channelFor, EntryType, MoneyEntry, toEntries, transferGroupOf } from '../../shared/domain/money-manager';
import { NewRow, Paise, PayMode, Transaction } from '../../shared/models/domain';
import { FinanceService } from '../finance/finance.service';
import { FinanceFilesService } from './shared/finance-files.service';

export interface MoneyInput {
  type: EntryType;
  amount: Paise;
  date: string;
  time: string;
  categoryId: string | null;
  method: PayMode;
  accountId: string | null;
  /** Transfers: the account the money went to (`accountId` is where it came from). */
  toAccountId: string | null;
  title: string;
  notes: string;
}

/**
 * Daily Money Manager: income, expenses and transfers stored in the app's existing
 * transactions (the same ledger the Finance tab, budgets and reports use). A transfer between
 * own accounts is a debit and a credit sharing `reference = transfer:<id>`, saved in one
 * insert so both are written or neither.
 */
@Injectable({ providedIn: 'root' })
export class MoneyService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly finance = inject(FinanceService);
  private readonly files = inject(FinanceFilesService);

  readonly entries = computed<MoneyEntry[]>(() => toEntries(this.store.transactions.items(), this.store.expenses.items()));
  readonly accounts = computed(() => this.store.bankAccounts.items().filter((a) => !a.deleted_at && a.is_own));
  readonly categories = this.store.categories.items;
  readonly loading = computed(() => this.store.transactions.loading());
  readonly error = this.store.transactions.error;
  /** Balance across own bank accounts and cash (credit cards not included), as on Home. */
  readonly balance = this.finance.balance;

  load(force = false): Promise<unknown> {
    return Promise.all([this.finance.load(force), this.files.load()]);
  }

  txn(id: string): Transaction | undefined {
    return this.store.transactions.items().find((t) => t.id === id && !t.deleted_at);
  }

  /** The other half of a transfer. */
  partner(t: Transaction): Transaction | undefined {
    const g = transferGroupOf(t);
    return g ? this.store.transactions.items().find((x) => x.id !== t.id && !x.deleted_at && transferGroupOf(x) === g) : undefined;
  }

  categoryName = (id: string | null): string => (id ? (this.store.categories.items().find((c) => c.id === id)?.name ?? '') : '');

  accountLabel(id: string | null): string {
    const a = id ? this.store.bankAccounts.items().find((x) => x.id === id) : undefined;
    if (!a) return 'Cash / other';
    return `${a.nickname || a.bank_name}${a.last4 ? ` ••${a.last4}` : ''}`;
  }

  private transferCategory(): string | null {
    return this.store.categories.items().find((c) => c.kind === 'transfer')?.id ?? null;
  }

  private at(date: string, time: string): string {
    return new Date(`${date}T${/^\d{2}:\d{2}$/.test(time) ? time : '12:00'}:00`).toISOString();
  }

  /** Adds a new entry (two rows for a transfer). Returns the main row (the debit for transfers). */
  async add(v: MoneyInput): Promise<Transaction> {
    if (v.type === 'transfer') return this.addTransfer(v, crypto.randomUUID());
    const txnAt = this.at(v.date, v.time);
    const account = this.accounts().find((a) => a.id === v.accountId);
    const direction = v.type === 'income' ? 'credit' : 'debit';
    const row: NewRow<'transactions'> = {
      bank_account_id: v.accountId,
      direction,
      amount: v.amount,
      txn_at: txnAt,
      channel: channelFor(v.method),
      counterparty: v.title.trim().slice(0, 120),
      description: v.title.trim().slice(0, 300),
      reference: null,
      category_id: v.categoryId ?? this.finance.learnedCategory(v.title),
      is_self_transfer: false,
      source: 'manual',
      source_message_id: null,
      status: 'confirmed',
      dedupe_key: transactionDedupeKey({ accountLast4: account?.last4 ?? null, direction, amount: v.amount, txnAt, reference: `manual-${crypto.randomUUID()}` }),
      note: v.notes.trim() || null,
    };
    return this.store.transactions.add(row);
  }

  private transferRows(v: MoneyInput, group: string): NewRow<'transactions'>[] {
    const txnAt = this.at(v.date, v.time);
    const from = this.accountLabel(v.accountId);
    const to = this.accountLabel(v.toAccountId);
    const base = {
      amount: v.amount,
      txn_at: txnAt,
      channel: channelFor(v.method),
      reference: `transfer:${group}`,
      category_id: this.transferCategory(),
      is_self_transfer: true,
      source: 'manual' as const,
      source_message_id: null,
      status: 'confirmed' as const,
      note: v.notes.trim() || null,
    };
    return [
      { ...base, bank_account_id: v.accountId, direction: 'debit', counterparty: `To ${to}`.slice(0, 120), description: `Transfer to ${to}`.slice(0, 300), dedupe_key: `transfer:${group}:out` },
      { ...base, bank_account_id: v.toAccountId, direction: 'credit', counterparty: `From ${from}`.slice(0, 120), description: `Transfer from ${from}`.slice(0, 300), dedupe_key: `transfer:${group}:in` },
    ];
  }

  private async addTransfer(v: MoneyInput, group: string): Promise<Transaction> {
    const rows = this.transferRows(v, group);
    try {
      // One insert statement: both legs are written together or not at all.
      const saved = await this.gateway.insertMany('transactions', rows);
      this.store.transactions.addSaved(saved);
      return saved.find((t) => t.direction === 'debit') ?? saved[0];
    } catch (e) {
      if (!(e instanceof DataError) || e.code !== 'offline') throw e;
      // Offline: queue both legs; they replay in order when the phone reconnects.
      const out = await this.store.transactions.add(rows[0]);
      await this.store.transactions.add(rows[1]);
      return out;
    }
  }

  /** Saves changes to an entry, including switching between income / expense and transfer. */
  async update(t: Transaction, v: MoneyInput): Promise<Transaction> {
    const partner = this.partner(t);
    const group = transferGroupOf(t);
    if (v.type === 'transfer') {
      const g = group ?? crypto.randomUUID();
      const [out, inn] = this.transferRows(v, g);
      // Keep each leg's dedupe key; update the rows in place.
      const debit = t.direction === 'debit' || !partner ? t : partner;
      const credit = debit === t ? partner : t;
      const strip = ({ dedupe_key: _, source: __, source_message_id: ___, status: ____, ...rest }: NewRow<'transactions'>) => rest;
      const saved = await this.store.transactions.patch(debit.id, { ...strip(out), direction: 'debit' });
      if (credit) await this.store.transactions.patch(credit.id, { ...strip(inn), direction: 'credit' });
      else await this.store.transactions.add(inn);
      return saved;
    }
    // Income or expense: a former transfer loses its other half.
    if (partner) await this.remove(partner, false);
    return this.store.transactions.patch(t.id, {
      direction: v.type === 'income' ? 'credit' : 'debit',
      amount: v.amount,
      txn_at: this.at(v.date, v.time),
      channel: channelFor(v.method, t.channel),
      counterparty: v.title.trim().slice(0, 120),
      description: v.title.trim().slice(0, 300),
      category_id: v.categoryId,
      bank_account_id: v.accountId,
      is_self_transfer: false,
      reference: group ? null : t.reference,
      note: v.notes.trim() || null,
    });
  }

  /** Deletes an entry (both halves of a transfer) and its receipts. */
  async remove(t: Transaction, withPartner = true): Promise<void> {
    const partner = withPartner ? this.partner(t) : undefined;
    await this.store.transactions.remove(t.id);
    if (partner) await this.store.transactions.remove(partner.id);
    await this.files.removeAllOf('transaction', [t.id, ...(partner ? [partner.id] : [])]).catch(() => undefined);
  }
}
