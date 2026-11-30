import { computed, inject, Injectable, signal } from '@angular/core';
import { SecureStore } from '../../core/native/secure-storage';
import { DataStore } from '../../core/state/data-store';
import { nonTransactionReason } from '../../shared/domain/txn-filter';
import { parseBankAlert, ParsedBankAlert } from '../../shared/domain/bank-alert-parser';
import { transactionDedupeKey } from '../../shared/domain/dedupe';
import { startOfMonth } from '../../shared/domain/dates';
import { bankWise, bucketBars, categoryWise, dailyBars, estimatedBalance, balanceTrend, monthSummary } from '../../shared/domain/summary';
import { BankAccount, NewRow, Paise, Transaction, TxnChannel, TxnDirection } from '../../shared/models/domain';

export type TxnTypeFilter = 'all' | 'income' | 'expense' | 'transfer' | 'review';

export interface TxnFilters {
  type: TxnTypeFilter;
  channel: TxnChannel | 'all';
  categoryId: string | 'all' | 'none';
  accountId: string | 'all';
}

export const NO_FILTERS: TxnFilters = { type: 'all', channel: 'all', categoryId: 'all', accountId: 'all' };

export interface CardSummary {
  card: BankAccount;
  /** Card spends (debits) in the month. Uses exactly the transactions the card history lists. */
  monthSpend: Paise;
  /** Payments and refunds credited to the card in the month. */
  monthCredits: Paise;
  /** Number of card transactions in the month (spends + credits), as listed in the history. */
  monthCount: number;
  /** Estimated amount owed: balance entered when added, plus spends minus payments since then. */
  outstanding: Paise;
  available: Paise | null;
  usedPct: number | null;
  count: number;
}

/** Bump when the SMS / email transaction rules change so imported alerts are re-checked once. */
export const TXN_RULES_VERSION = '3';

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

  /** Result of the last re-check of imported alerts (shown once on the Transactions screen). */
  readonly revalidation = signal<{ rejected: string[]; fixed: number } | null>(null);

  readonly confirmed = computed(() => this.transactions().filter((t) => t.status === 'confirmed'));
  readonly suggested = computed(() => this.transactions().filter((t) => t.status === 'suggested'));

  readonly summary = computed(() => monthSummary(this.month(), this.transactions(), this.store.expenses.items()));
  readonly bars = computed(() => bucketBars(dailyBars(this.month(), this.transactions()), 15));
  readonly byBank = computed(() => bankWise(this.month(), this.transactions(), this.accounts()));
  readonly byCategory = computed(() => categoryWise(this.month(), this.transactions(), this.store.expenses.items(), this.categories()));

  readonly openingBalance = computed(() => this.accounts().filter((a) => a.is_own && a.account_type !== 'credit_card').reduce((s, a) => s + a.opening_balance, 0));
  readonly balance = computed(() => estimatedBalance(this.transactions(), this.openingBalance()));
  readonly trend = computed(() => balanceTrend(this.transactions(), this.openingBalance()));

  readonly filters = signal<TxnFilters>(NO_FILTERS);
  readonly filtersActive = computed(() => {
    const f = this.filters();
    return f.type !== 'all' || f.channel !== 'all' || f.categoryId !== 'all' || f.accountId !== 'all';
  });

  readonly creditCards = computed(() => this.accounts().filter((a) => a.account_type === 'credit_card' && !a.deleted_at));
  readonly cardSummaries = computed(() => this.creditCards().map((c) => this.cardSummary(c)));

  readonly monthTransactions = computed(() => {
    const m = this.month();
    return this.transactions().filter((t) => {
      const d = new Date(t.txn_at);
      return t.status !== 'rejected' && d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth();
    });
  });

  /** Month transactions narrowed by the type / mode / category / account filters. */
  readonly filteredMonthTransactions = computed(() => applyFilters(this.monthTransactions(), this.filters()));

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

  /** "HDFC Bank ••4521 · Savings" */
  accountFull(id: string | null): string | null {
    const a = this.accounts().find((x) => x.id === id);
    return a ? `${a.bank_name} ••${a.last4} · ${ACCOUNT_TYPE_LABEL[a.account_type]}` : null;
  }

  setFilter<K extends keyof TxnFilters>(key: K, value: TxnFilters[K]): void {
    this.filters.update((f) => ({ ...f, [key]: value }));
  }

  clearFilters(): void {
    this.filters.set(NO_FILTERS);
  }

  /** Message (SMS / email) a transaction was read from, if it is still stored. */
  sourceMessage(t: Transaction) {
    return t.source_message_id ? (this.store.messages.items().find((m) => m.id === t.source_message_id) ?? null) : null;
  }

  loadMessages() {
    return this.store.messages.load();
  }

  cardTransactions(cardId: string): Transaction[] {
    return this.transactions().filter((t) => t.bank_account_id === cardId && t.status !== 'rejected' && !t.deleted_at);
  }

  /** Card transactions in one calendar month (the list the card history shows for that month). */
  cardMonthTransactions(cardId: string, month: Date = new Date()): Transaction[] {
    return this.cardTransactions(cardId).filter((t) => {
      const d = new Date(t.txn_at);
      return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth();
    });
  }

  cardSummary(card: BankAccount, month: Date = new Date()): CardSummary {
    const txns = this.cardTransactions(card.id);
    const inMonth = this.cardMonthTransactions(card.id, month);
    const since = new Date(card.created_at).getTime();
    let outstanding = card.opening_balance;
    for (const t of txns) {
      // The amount due entered when the card was added already includes earlier spends.
      if (new Date(t.txn_at).getTime() >= since) outstanding += (t.direction === 'debit' ? 1 : -1) * t.amount;
    }
    outstanding = Math.max(0, outstanding);
    const limit = card.credit_limit;
    return {
      card,
      monthSpend: inMonth.filter((t) => t.direction === 'debit').reduce((s, t) => s + t.amount, 0),
      monthCredits: inMonth.filter((t) => t.direction === 'credit').reduce((s, t) => s + t.amount, 0),
      monthCount: inMonth.length,
      outstanding,
      available: limit ? Math.max(0, limit - outstanding) : null,
      usedPct: limit ? Math.min(100, Math.round((outstanding / limit) * 100)) : null,
      count: txns.length,
    };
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

  /**
   * Re-checks every transaction that was created from an SMS / email / shared message with
   * the current rules. Messages that were never real money movement (IPO / mandate
   * requests, blocked amounts, collect requests, future or failed payments, bills, offers)
   * are moved out of the totals (status `rejected`, not deleted, so it can be undone).
   * SMS alerts parsed in the wrong direction are corrected. Runs once per rules version.
   */
  async revalidateImported(force = false): Promise<{ rejected: string[]; fixed: number }> {
    const key = 'txn.rules.version';
    if (!force && (await SecureStore.get({ key }).catch(() => ({ value: null }))).value === TXN_RULES_VERSION) return { rejected: [], fixed: 0 };
    await Promise.all([this.store.transactions.load(), this.store.messages.load()]);
    const messages = new Map(this.store.messages.items().map((m) => [m.id, m]));
    const rejected: string[] = [];
    let fixed = 0;
    for (const t of this.transactions()) {
      if (t.status === 'rejected' || t.deleted_at || !t.source_message_id || t.source === 'manual') continue;
      const m = messages.get(t.source_message_id);
      if (!m) continue;
      const text = `${m.subject}\n${m.snippet}`;
      const reason = nonTransactionReason(text) ?? nonTransactionReason(m.snippet);
      // SMS / shared alerts were parsed on the device: they must still parse with today's rules.
      const parsed = t.source === 'sms' || t.source === 'shared' ? parseBankAlert(m.snippet) : undefined;
      try {
        if (reason || parsed === null) {
          await this.store.transactions.patch(t.id, { status: 'rejected' });
          rejected.push(t.id);
        } else if (parsed && parsed.direction !== t.direction) {
          await this.store.transactions.patch(t.id, { direction: parsed.direction });
          fixed++;
        }
      } catch {
        /* offline or not allowed: try again next start */
        return { rejected, fixed };
      }
    }
    await SecureStore.set({ key, value: TXN_RULES_VERSION }).catch(() => undefined);
    if (rejected.length || fixed) this.revalidation.set({ rejected, fixed });
    return { rejected, fixed };
  }

  /** Puts transactions removed by the re-check back into the Review queue. */
  async undoRevalidation(): Promise<void> {
    const r = this.revalidation();
    if (!r) return;
    for (const id of r.rejected) await this.store.transactions.patch(id, { status: 'suggested' });
    this.revalidation.set(null);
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

  setAccount(id: string, bankAccountId: string | null) {
    return this.store.transactions.patch(id, { bank_account_id: bankAccountId });
  }

  setSelfTransfer(id: string, value: boolean) {
    return this.store.transactions.patch(id, { is_self_transfer: value });
  }

  remove(id: string) {
    return this.store.transactions.remove(id);
  }

  /**
   * Adds an account or card, then links earlier alerts that mention its last 4 digits
   * (e.g. "Card XX1234") but were saved before the account existed. Returns how many
   * transactions were linked.
   */
  async addBankAccount(row: NewRow<'bank_accounts'>): Promise<{ account: BankAccount; linked: number }> {
    const account = await this.store.bankAccounts.add(row);
    const linked = await this.linkUnassigned(account).catch(() => 0);
    return { account, linked };
  }

  updateBankAccount(id: string, patch: Partial<NewRow<'bank_accounts'>>) {
    return this.store.bankAccounts.patch(id, patch);
  }

  removeBankAccount(id: string) {
    return this.store.bankAccounts.remove(id);
  }

  private async linkUnassigned(account: BankAccount): Promise<number> {
    await this.store.messages.load();
    const messages = new Map(this.store.messages.items().map((m) => [m.id, m]));
    const digits = new RegExp(String.raw`(?:x+|\*+|•+|\.|ending(?:\s+with)?|no\.?|a/c|ac|card)\s*` + account.last4 + String.raw`\b`, 'i');
    let linked = 0;
    for (const t of this.transactions()) {
      if (t.bank_account_id || t.deleted_at) continue;
      const m = t.source_message_id ? messages.get(t.source_message_id) : undefined;
      if (!m) continue;
      const parsed = parseBankAlert(m.snippet);
      if (parsed?.accountLast4 === account.last4 || digits.test(m.snippet)) {
        await this.store.transactions.patch(t.id, { bank_account_id: account.id });
        linked++;
      }
    }
    return linked;
  }
}

export const ACCOUNT_TYPE_LABEL: Record<BankAccount['account_type'], string> = { savings: 'Savings', current: 'Current', credit_card: 'Credit card', wallet: 'Wallet', cash: 'Cash' };

export function applyFilters(list: readonly Transaction[], f: TxnFilters): Transaction[] {
  return list.filter((t) => {
    if (f.type === 'income' && (t.direction !== 'credit' || t.is_self_transfer)) return false;
    if (f.type === 'expense' && (t.direction !== 'debit' || t.is_self_transfer)) return false;
    if (f.type === 'transfer' && !t.is_self_transfer) return false;
    if (f.type === 'review' && t.status !== 'suggested') return false;
    if (f.channel !== 'all' && t.channel !== f.channel) return false;
    if (f.categoryId === 'none' && t.category_id) return false;
    if (f.categoryId !== 'all' && f.categoryId !== 'none' && t.category_id !== f.categoryId) return false;
    if (f.accountId !== 'all' && (f.accountId === 'none' ? t.bank_account_id !== null : t.bank_account_id !== f.accountId)) return false;
    return true;
  });
}
