import { computed, inject, Injectable, signal } from '@angular/core';
import { DataError } from '../../core/data/data-gateway';
import { SecureStore } from '../../core/native/secure-storage';
import { DataStore } from '../../core/state/data-store';
import { nonTransactionReason } from '../../shared/domain/txn-filter';
import { BankBrand, counterpartyOf, describeTransaction, detectBank, TxnDescription } from '../../shared/domain/txn-label';
import { parseBankAlert, ParsedBankAlert, resolveTxnAt } from '../../shared/domain/bank-alert-parser';
import { matchAccount } from '../../shared/domain/account-match';
import { canCheckBalance, parseBalanceReply } from '../../shared/domain/balance-enquiry';
import { isCardBillPaymentDebit, parseCardStatement } from '../../shared/domain/card-statement';
import { isCategoryRule, learnedCategory, payeeKey, samePayee } from '../../shared/domain/category-rules';
import { duplicateCopies, transactionDedupeKey } from '../../shared/domain/dedupe';
import { atNowOn, newestFirst, startOfMonth, toIsoDate } from '../../shared/domain/dates';
import { emiEffect, isCardPaymentCredit } from '../../shared/domain/card-emi';
import { balanceSheet, bankWise, bucketBars, categoryWise, dailyBars, monthSummary, sheetTrend } from '../../shared/domain/summary';
import { BankAccount, CardEmi, NewRow, Paise, Transaction, TxnChannel, TxnDirection } from '../../shared/models/domain';

/** Transaction comments kept on this phone until the server has the `note` column. */
const NOTES_KEY = 'txn.notes';

export type TxnTypeFilter = 'all' | 'income' | 'expense' | 'transfer' | 'review';

export interface TxnFilters {
  type: TxnTypeFilter;
  channel: TxnChannel | 'all';
  categoryId: string | 'all' | 'none';
  accountId: string | 'all';
}

export const NO_FILTERS: TxnFilters = { type: 'all', channel: 'all', categoryId: 'all', accountId: 'all' };

/** One bank on the Banks screen: its accounts and cards, and the money available in it. */
export interface BankGroup {
  /** URL-safe id of the bank (brand key, else the name). */
  key: string;
  name: string;
  brand: BankBrand | null;
  accounts: BankAccount[];
  /** Savings / current / wallet / debit-card balances added up; null when the bank has only credit cards. */
  balance: Paise | null;
  /** True when no account of this bank has a balance quoted by the bank (balance is an estimate). */
  estimated: boolean;
  /** Latest time the bank quoted a balance. */
  at: string | null;
  /** Estimated amount owed on this bank's credit cards. */
  dues: Paise;
  /** Credit limit still available on this bank's cards; null when no card has a limit entered. */
  cardAvailable: Paise | null;
}

/**
 * One tile on Home / Banks: a bank's accounts (balance), or its credit cards (payable), so a
 * bank where the user has both shows two tiles and the credit card one is clearly labelled.
 */
export interface BankTile {
  key: string;
  kind: 'bank' | 'credit';
  name: string;
  brand: BankBrand | null;
  /** "Credit card ••1234", "2 credit cards"; null for a bank tile. */
  label: string | null;
  /** Bank tile: account balances added up (null when not known). */
  balance: Paise | null;
  estimated: boolean;
  at: string | null;
  /** Credit tile: what is owed now. */
  payable: Paise;
  /** Credit tile: limit still free (null when no limit entered). */
  available: Paise | null;
  link: string[];
}

/** Groups "HDFC Bank", "hdfc" and "HDFC Credit Card" under one bank. */
export function bankKey(a: Pick<BankAccount, 'bank_name'>): string {
  const brand = detectBank(a.bank_name);
  if (brand) return brand.key;
  return a.bank_name.trim().toLowerCase().replace(/\s+bank$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bank';
}

export interface CardSummary {
  card: BankAccount;
  /** Card spends (debits) in the month. Uses exactly the transactions the card history lists. */
  monthSpend: Paise;
  /** Payments and refunds credited to the card in the month. */
  monthCredits: Paise;
  /** Number of card transactions in the month (spends + credits), as listed in the history. */
  monthCount: number;
  /**
   * Payable: what is owed on the card now. Every card spend counts until it is paid: card spends
   * minus bill payments (credited to the card or made from a bank). Refunds do not reduce it.
   * EMI purchases count by instalment. When an
   * amount due was entered while adding the card, it is the start and only later transactions count.
   */
  outstanding: Paise;
  /** How the payable adds up (shown on the card page). */
  breakdown: {
    opening: Paise;
    spends: Paise;
    /** Bill payments credited to the card (refunds are not counted here). */
    credits: Paise;
    /** Refunds / cashback on the card: shown, but they do not reduce the payable. */
    refunds: Paise;
    billPayments: Paise;
    /** EMI purchases taken out of the payable, instalments added back, principal still blocking the limit. */
    emiRemoved: Paise;
    emiBilled: Paise;
    emiBlocked: Paise;
    from: string | null;
  };
  available: Paise | null;
  usedPct: number | null;
  count: number;
  /** Debit cards / accounts: latest "Avl Bal" quoted by the bank in an SMS, with that SMS's time. */
  balance: { balance: Paise; at: string } | null;
}

/** Bump when the SMS / email transaction rules change so imported alerts are re-checked once. */
export const TXN_RULES_VERSION = '10';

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
  readonly revalidation = signal<{ rejected: string[]; fixed: number; added: number; redated?: number } | null>(null);

  readonly confirmed = computed(() => this.transactions().filter((t) => t.status === 'confirmed'));
  readonly suggested = computed(() => this.transactions().filter((t) => t.status === 'suggested'));

  readonly summary = computed(() => monthSummary(this.month(), this.transactions(), this.store.expenses.items()));

  /** Income / expenses for any month (the Finance screen's `summary` follows the selected month). */
  summaryFor(month: Date) {
    return monthSummary(month, this.transactions(), this.store.expenses.items());
  }
  readonly bars = computed(() => bucketBars(dailyBars(this.month(), this.transactions()), 15));
  readonly byBank = computed(() => bankWise(this.month(), this.transactions(), this.accounts()));
  readonly byCategory = computed(() => categoryWise(this.month(), this.transactions(), this.store.expenses.items(), this.categories()));

  readonly openingBalance = computed(() => this.accounts().filter((a) => a.is_own && a.account_type !== 'credit_card').reduce((s, a) => s + a.opening_balance, 0));
  /** Money in own bank accounts / debit cards / wallets (credit cards excluded), after every expense. */
  readonly sheet = computed(() => {
    this.store.messages.items(); // re-read quoted balances when new alerts arrive
    return balanceSheet(this.accounts(), this.transactions(), (id) => this.reportedBalance(id));
  });
  readonly balance = computed(() => this.sheet().total);
  readonly trend = computed(() => sheetTrend(this.sheet().total, this.accounts(), this.transactions()));

  /** Own accounts and cards grouped by bank, biggest balance first. */
  readonly banks = computed<BankGroup[]>(() => {
    const sheetRows = new Map(this.sheet().rows.map((r) => [r.account.id, r]));
    const groups = new Map<string, BankGroup>();
    for (const a of this.accounts()) {
      if (a.deleted_at || !a.is_own) continue;
      const key = bankKey(a);
      let g = groups.get(key);
      if (!g) {
        const brand = detectBank(a.bank_name);
        g = { key, name: brand?.name ?? a.bank_name.trim(), brand, accounts: [], balance: null, estimated: true, at: null, dues: 0, cardAvailable: null };
        groups.set(key, g);
      }
      g.accounts.push(a);
      const row = sheetRows.get(a.id);
      if (row) {
        g.balance = (g.balance ?? 0) + row.balance;
        if (row.source === 'alert') {
          g.estimated = false;
          if (row.at && (!g.at || row.at > g.at)) g.at = row.at;
        }
      }
      if (a.account_type === 'credit_card') {
        const c = this.cardSummary(a);
        g.dues += c.outstanding;
        if (c.available !== null) g.cardAvailable = (g.cardAvailable ?? 0) + c.available;
      }
    }
    return [...groups.values()].sort((x, y) => (y.balance ?? -Infinity) - (x.balance ?? -Infinity) || x.name.localeCompare(y.name));
  });

  /** Home / Banks tiles: per bank, an accounts tile and a credit cards tile (when it has them). */
  readonly bankTiles = computed<BankTile[]>(() => {
    const out: BankTile[] = [];
    for (const g of this.banks()) {
      const credit = g.accounts.filter((a) => a.account_type === 'credit_card');
      const base = { name: g.name, brand: g.brand };
      if (credit.length < g.accounts.length) {
        out.push({ ...base, key: g.key, kind: 'bank', label: null, balance: g.balance, estimated: g.estimated, at: g.at, payable: 0, available: null, link: ['/finance/accounts', g.key] });
      }
      if (credit.length) {
        out.push({
          ...base,
          key: `${g.key}~cc`,
          kind: 'credit',
          label: credit.length === 1 ? `Credit card${credit[0].last4 ? ' ••' + credit[0].last4 : ''}` : `${credit.length} credit cards`,
          balance: null,
          estimated: true,
          at: null,
          payable: g.dues,
          available: g.cardAvailable,
          link: credit.length === 1 ? ['/finance/cards', credit[0].id] : ['/finance/accounts', g.key],
        });
      }
    }
    return out;
  });

  bank(key: string): BankGroup | undefined {
    return this.banks().find((b) => b.key === key);
  }

  readonly filters = signal<TxnFilters>(NO_FILTERS);
  readonly filtersActive = computed(() => {
    const f = this.filters();
    return f.type !== 'all' || f.channel !== 'all' || f.categoryId !== 'all' || f.accountId !== 'all';
  });

  readonly creditCards = computed(() => this.accounts().filter((a) => a.account_type === 'credit_card' && !a.deleted_at));
  readonly cardSummaries = computed(() => this.creditCards().map((c) => this.cardSummary(c)));
  /** What is owed on all credit cards right now (sum of each card's estimated outstanding). */
  readonly cardDues = computed(() => this.cardSummaries().reduce((s, c) => s + c.outstanding, 0));
  readonly debitCards = computed(() => this.accounts().filter((a) => a.account_type === 'debit_card' && !a.deleted_at));
  readonly debitCardSummaries = computed(() => this.debitCards().map((c) => this.cardSummary(c)));
  /** Credit and debit cards (card detail / edit screens work for both). */
  readonly allCards = computed(() => [...this.creditCards(), ...this.debitCards()]);

  readonly monthTransactions = computed(() => {
    const m = this.month();
    const list = this.transactions().filter((t) => {
      const d = new Date(t.txn_at);
      return t.status !== 'rejected' && d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth();
    });
    return newestFirst(list, (t) => t.txn_at);
  });

  /** Month transactions narrowed by the type / mode / category / account filters. */
  readonly filteredMonthTransactions = computed(() => applyFilters(this.monthTransactions(), this.filters()));

  /** Label + bank badge for every transaction ("Debited to Swiggy"), from the payee, account and original message. */
  readonly descriptions = computed(() => {
    const messages = new Map(this.store.messages.items().map((m) => [m.id, m]));
    const accounts = new Map(this.accounts().map((a) => [a.id, a]));
    return new Map(
      this.transactions().map((t) => [
        t.id,
        describeTransaction(t, t.source_message_id ? (messages.get(t.source_message_id) ?? null) : null, t.bank_account_id ? (accounts.get(t.bank_account_id) ?? null) : null),
      ]),
    );
  });

  describe(t: Transaction): TxnDescription {
    return this.descriptions().get(t.id) ?? describeTransaction(t, null, null);
  }

  async load(force = false) {
    void this.store.messages.load(force);
    const r = await Promise.all([
      this.store.transactions.load(force),
      this.store.bankAccounts.load(force),
      this.store.categories.load(force),
      this.store.expenses.load(force),
      this.store.rules.load(force).catch(() => undefined),
      // Missing until migration 0036 is applied: cards then work without EMIs.
      this.store.cardEmis.load(force).catch(() => undefined),
    ]);
    await this.setAsideDuplicates().catch(() => 0);
    return r;
  }

  private dedupeRunning = false;

  /**
   * The same payment saved twice (same bank reference, e.g. by SMS and by e-mail) is counted
   * once: extra copies are moved out of the totals (status `rejected`, can be restored from Review).
   */
  async setAsideDuplicates(): Promise<number> {
    if (this.dedupeRunning) return 0;
    this.dedupeRunning = true;
    try {
      const ids = duplicateCopies(this.transactions());
      for (const id of ids) await this.store.transactions.patch(id, { status: 'rejected' });
      return ids.length;
    } finally {
      this.dedupeRunning = false;
    }
  }

  /** Category the user taught for this payee ("Swiggy → Food & Dining"), if any. */
  learnedCategory(counterparty: string | null | undefined): string | null {
    return learnedCategory(this.store.rules.items(), counterparty);
  }

  // ---- next / previous on the transaction screen (the list it was opened from)

  readonly navIds = signal<string[]>([]);
  readonly navLabel = signal('');
  /** Side the next transaction slides in from after a swipe (read once by the new screen). */
  readonly enterFrom = signal<'left' | 'right' | null>(null);

  setNav(ids: string[], label: string): void {
    this.navIds.set(ids);
    this.navLabel.set(label);
  }

  // ---- comments

  /** Comments saved on this phone while the server had no `note` column yet: id → text. */
  private readonly localNotes = signal<Readonly<Record<string, string>>>({});
  private notesLoaded = false;

  async loadNotes(): Promise<void> {
    if (this.notesLoaded) return;
    this.notesLoaded = true;
    try {
      this.localNotes.set(JSON.parse((await SecureStore.get({ key: NOTES_KEY })).value ?? '{}') as Record<string, string>);
    } catch {
      /* none */
    }
  }

  /** The user's comment on a transaction (server copy first, else the one kept on this phone). */
  noteFor(t: Transaction): string {
    return t.note ?? this.localNotes()[t.id] ?? '';
  }

  /**
   * Saves a comment. Needs the 2026-12-04 `note` column; until that migration is applied the
   * server refuses it and the comment is kept on this phone instead (moved to the server on
   * the next save once the column exists). Returns where it was saved.
   */
  async setNote(id: string, text: string): Promise<'server' | 'phone'> {
    const note = text.trim().slice(0, 1000) || null;
    await this.loadNotes();
    try {
      await this.store.transactions.patch(id, { note });
      if (this.localNotes()[id] !== undefined) await this.saveLocalNote(id, null);
      return 'server';
    } catch {
      await this.saveLocalNote(id, note);
      return 'phone';
    }
  }

  private async saveLocalNote(id: string, note: string | null): Promise<void> {
    const next = { ...this.localNotes() };
    if (note) next[id] = note;
    else delete next[id];
    this.localNotes.set(next);
    await SecureStore.set({ key: NOTES_KEY, value: JSON.stringify(next) }).catch(() => undefined);
  }

  setMonth(m: Date): void {
    this.month.set(startOfMonth(m));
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

  /** EMIs on a card (not deleted), oldest first. */
  cardEmis(cardId: string): CardEmi[] {
    return this.store.cardEmis.items().filter((e) => e.card_id === cardId && !e.deleted_at);
  }

  emi(id: string): CardEmi | undefined {
    return this.store.cardEmis.items().find((e) => e.id === id && !e.deleted_at);
  }

  /** The EMI a card spend was converted into, if any. */
  emiForTransaction(txnId: string): CardEmi | undefined {
    return this.store.cardEmis.items().find((e) => e.transaction_id === txnId && !e.deleted_at);
  }

  loadEmis(force = false) {
    return this.store.cardEmis.load(force);
  }

  saveEmi(id: string | null, row: NewRow<'card_emis'>): Promise<CardEmi> {
    return id ? this.store.cardEmis.patch(id, row) : this.store.cardEmis.add(row);
  }

  /** Soft delete: the purchase counts in full on the card again. */
  removeEmi(id: string): Promise<void> {
    return this.store.cardEmis.remove(id);
  }

  cardSummary(card: BankAccount, month: Date = new Date()): CardSummary {
    const txns = this.cardTransactions(card.id);
    const inMonth = this.cardMonthTransactions(card.id, month);
    // An amount due entered when the card was added already includes earlier spends, so counting
    // starts then. Without one, every transaction on record counts (spends read from older SMS too).
    const fromAdded = card.opening_balance > 0;
    const since = fromAdded ? new Date(card.created_at).getTime() : -Infinity;
    const messages = new Map(this.store.messages.items().map((m) => [m.id, m]));
    const msgText = (t: Transaction) => {
      const m = t.source_message_id ? messages.get(t.source_message_id) : undefined;
      return m ? `${m.subject ?? ''}\n${m.snippet}` : '';
    };
    const isCredit = card.account_type === 'credit_card';
    let spends = 0;
    let credits = 0;
    let refunds = 0;
    const counted = new Set<string>();
    for (const t of txns) {
      if (new Date(t.txn_at).getTime() < since) continue;
      counted.add(t.id);
      if (t.direction === 'debit') spends += t.amount;
      // Credit cards: refunds / cashback do not reduce what is payable, only bill payments do.
      else if (!isCredit || isCardPaymentCredit(t, msgText(t))) credits += t.amount;
      else refunds += t.amount;
    }
    let billPayments = 0;
    // Bill payments read from "payment received on your card" SMS, or matched to the bank debit that
    // paid the bill, reduce what is owed. Skipped when the same payment is already a credit on this card.
    if (isCredit && card.last4) {
      const onCard = new Set(txns.map((t) => t.id));
      const cardMsgs = new Set(txns.map((t) => t.source_message_id).filter(Boolean).map((id) => `msg:${id}`));
      const billIds = new Set(
        this.store.bills
          .items()
          .filter((b) => !b.deleted_at && b.bill_type === 'credit_card' && b.consumer_ref_last4 === card.last4)
          .map((b) => b.id),
      );
      for (const p of this.store.billPayments.items()) {
        if (p.deleted_at || !billIds.has(p.bill_id) || new Date(p.paid_at).getTime() < since) continue;
        if ((p.transaction_id && onCard.has(p.transaction_id)) || (p.reference && cardMsgs.has(p.reference))) continue;
        billPayments += p.paid_amount;
      }
    }
    // EMIs: a converted spend stops counting in full; instalments count from their dates.
    const today = toIsoDate(new Date());
    let emiRemoved = 0;
    let emiBilled = 0;
    let emiBlocked = 0;
    if (isCredit) {
      for (const e of this.cardEmis(card.id)) {
        const spend = e.transaction_id ? txns.find((t) => t.id === e.transaction_id) : undefined;
        const fx = emiEffect(e, !!spend && spend.direction === 'debit' && counted.has(spend.id), today);
        emiRemoved += fx.removed;
        emiBilled += fx.billed;
        emiBlocked += fx.blocked;
      }
    }
    const outstanding = Math.max(0, card.opening_balance + spends - credits - billPayments - emiRemoved + emiBilled);
    const limit = card.credit_limit;
    return {
      card,
      monthSpend: inMonth.filter((t) => t.direction === 'debit').reduce((s, t) => s + t.amount, 0),
      monthCredits: inMonth.filter((t) => t.direction === 'credit').reduce((s, t) => s + t.amount, 0),
      monthCount: inMonth.length,
      outstanding,
      breakdown: { opening: card.opening_balance, spends, credits, refunds, billPayments, emiRemoved, emiBilled, emiBlocked, from: fromAdded ? card.created_at : null },
      available: limit ? Math.max(0, limit - outstanding - emiBlocked) : null,
      usedPct: limit ? Math.min(100, Math.round(((outstanding + emiBlocked) / limit) * 100)) : null,
      count: txns.length,
      balance: card.account_type === 'credit_card' ? null : this.reportedBalance(card.id),
    };
  }

  categoryName(id: string | null): string {
    return this.categories().find((c) => c.id === id)?.name ?? 'Uncategorized';
  }

  async addManual(input: ManualTxnInput): Promise<Transaction> {
    const account = this.accounts().find((a) => a.id === input.bankAccountId);
    const txnAt = atNowOn(input.date);
    const row: NewRow<'transactions'> = {
      bank_account_id: input.bankAccountId,
      direction: input.direction,
      amount: input.amount,
      txn_at: txnAt,
      channel: input.channel,
      counterparty: input.counterparty.trim(),
      description: input.description.trim() || input.counterparty.trim(),
      reference: input.reference?.trim() || null,
      category_id: input.categoryId ?? this.learnedCategory(input.counterparty),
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
   * A pasted / shared balance message ("Bal for your A/c XX1234 - INR 5,000"): the balance and
   * the account it belongs to (null when that account isn't added yet).
   */
  parseSharedBalance(text: string): { balance: Paise; accountLast4: string | null; account: BankAccount | null } | null {
    if (parseBankAlert(text)) return null; // a transaction alert, handled as one
    const r = parseBalanceReply(text);
    if (!r) return null;
    const accounts = this.accounts().filter((a) => !a.deleted_at && canCheckBalance(a));
    return { ...r, account: matchAccount({ accountLast4: r.accountLast4, bank: null, text }, accounts) };
  }

  /** Saves a pasted balance message so it becomes the account's latest bank-reported balance. */
  async saveSharedBalance(text: string): Promise<void> {
    const clean = text.replace(/\s+/g, ' ').trim().slice(0, 500);
    const at = new Date().toISOString();
    await this.store.messages.add({
      connected_account_id: null,
      channel: 'shared',
      external_id: `shared:balance:${crypto.randomUUID()}`,
      sender: detectBank(clean)?.short ?? 'Shared',
      subject: 'Balance update',
      snippet: clean,
      received_at: at,
      category: 'banking',
      category_source: 'rule',
      confidence: null,
      is_important: false,
      is_read: true,
      is_archived: false,
    });
  }

  /**
   * Saves a parsed alert. High-confidence parses are confirmed; others go to the Review
   * queue as suggestions. The dedupe key stops the same alert being stored twice.
   */
  async saveParsed(
    p: ParsedBankAlert,
    origin: { source: 'shared' | 'sms' | 'manual'; messageId: string | null; receivedAt?: string | null; text?: string | null; sender?: string | null } = { source: 'shared', messageId: null },
  ): Promise<Transaction> {
    // Card last 4, a debit card's linked account number, or bank + holder name for UPI alerts.
    const account = matchAccount({ accountLast4: p.accountLast4, bank: p.bank, text: origin.text ?? '', sender: origin.sender }, this.accounts());
    // When the SMS / email arrived, not when it was imported.
    const txnAt = resolveTxnAt(p.txnDate, origin.receivedAt ?? null);
    // Payee from the parser, else the name the message gives ("To Susmitha Billa On …").
    const party =
      p.counterparty ??
      (origin.text ? counterpartyOf({ counterparty: '', description: '', direction: p.direction } as unknown as Transaction, { subject: '', snippet: origin.text }) : null);
    // Money credited to one of the user's credit cards settles its bill: a transfer, never income.
    // Refunds / cashback on the card are real credits and stay as they are.
    // The bank debit that paid a card bill is the same kind of transfer (the card spends were already expenses).
    const cardSettlement =
      (p.direction === 'credit' && account?.account_type === 'credit_card' && !/\b(?:refund|reversal|reversed|cash\s*back|chargeback)\b/i.test(origin.text ?? '')) ||
      (p.direction === 'debit' && account?.account_type !== 'credit_card' && isCardBillPaymentDebit(origin.text ?? ''));
    return this.store.transactions.add({
      bank_account_id: account?.id ?? null,
      direction: p.direction,
      amount: p.amount,
      txn_at: txnAt,
      channel: p.channel,
      counterparty: party ?? (p.direction === 'credit' ? 'Credit' : 'Debit'),
      description: cardSettlement ? 'Credit card bill payment' : p.bank ? `${p.bank} alert` : 'Shared bank alert',
      reference: p.reference,
      // Learned from the user's earlier choice for this payee.
      category_id: cardSettlement ? null : this.learnedCategory(party),
      is_self_transfer: cardSettlement,
      source: origin.source,
      source_message_id: origin.messageId,
      status: p.confidence >= 0.85 ? 'confirmed' : 'suggested',
      // One transaction per alert message: two same-amount withdrawals on one day are both kept.
      dedupe_key: transactionDedupeKey({ accountLast4: p.accountLast4, direction: p.direction, amount: p.amount, txnAt, reference: p.reference, messageId: origin.messageId, counterparty: party }),
    });
  }

  /**
   * Re-checks every transaction that was created from an SMS / email / shared message with
   * the current rules. Messages that were never real money movement (IPO / mandate
   * requests, blocked amounts, collect requests, future or failed payments, bills, offers)
   * are moved out of the totals (status `rejected`, not deleted, so it can be undone).
   * SMS alerts parsed in the wrong direction are corrected. Runs once per rules version.
   */
  async revalidateImported(force = false): Promise<{ rejected: string[]; fixed: number; added: number }> {
    const key = 'txn.rules.version';
    if (!force && (await SecureStore.get({ key }).catch(() => ({ value: null }))).value === TXN_RULES_VERSION) return { rejected: [], fixed: 0, added: 0 };
    await Promise.all([this.store.transactions.load(), this.store.messages.load()]);
    const messages = new Map(this.store.messages.items().map((m) => [m.id, m]));
    const rejected: string[] = [];
    let fixed = 0;
    let redated = 0;
    for (const t of this.transactions()) {
      if (t.status === 'rejected' || t.deleted_at || !t.source_message_id || t.source === 'manual') continue;
      const m = messages.get(t.source_message_id);
      if (!m) continue;
      const text = `${m.subject}\n${m.snippet}`;
      // A credit card statement ("Total due… Due date…") is a bill, never a spend or income.
      const reason = nonTransactionReason(text) ?? nonTransactionReason(m.snippet) ?? (parseCardStatement(m.snippet, new Date(m.received_at), m.sender) ? 'credit card statement' : null);
      // SMS / shared alerts were parsed on the device: they must still parse with today's rules.
      const parsed = t.source === 'sms' || t.source === 'shared' ? parseBankAlert(m.snippet, new Date(m.received_at)) : undefined;
      try {
        if (reason || parsed === null) {
          await this.store.transactions.patch(t.id, { status: 'rejected' });
          rejected.push(t.id);
        } else {
          if (parsed && parsed.direction !== t.direction) {
            await this.store.transactions.patch(t.id, { direction: parsed.direction });
            fixed++;
          }
          // A bank debit that paid a credit card bill: a transfer, not a second expense.
          if ((parsed?.direction ?? t.direction) === 'debit' && !t.is_self_transfer && isCardBillPaymentDebit(m.snippet)) {
            const acct = t.bank_account_id ? this.accounts().find((a) => a.id === t.bank_account_id) : null;
            if (acct?.account_type !== 'credit_card') {
              await this.store.transactions.patch(t.id, { is_self_transfer: true, category_id: null });
              fixed++;
            }
          }
          // Dates: an alert happened when its SMS arrived (or the plausible date written in it),
          // never when the app imported it. Email dates come from the server; fix only impossible ones.
          const current = new Date(t.txn_at).getTime();
          const received = new Date(m.received_at).getTime();
          const expected = parsed
            ? new Date(resolveTxnAt(parsed.txnDate, m.received_at)).getTime()
            : current > received + 36 * 3600_000
              ? received
              : current;
          if (Math.abs(expected - current) > 36 * 3600_000) {
            await this.store.transactions.patch(t.id, { txn_at: new Date(expected).toISOString() });
            redated++;
          }
        }
      } catch {
        /* offline or not allowed: try again next start */
        return { rejected, fixed, added: 0 };
      }
    }
    const added = await this.recoverFromMessages().catch(() => 0);
    await this.linkUnassigned().catch(() => 0);
    await SecureStore.set({ key, value: TXN_RULES_VERSION }).catch(() => undefined);
    if (rejected.length || fixed || added || redated) this.revalidation.set({ rejected, fixed, added, redated });
    return { rejected, fixed, added };
  }

  /**
   * SMS / shared alerts saved earlier but never turned into a transaction (older rules missed
   * their wording, e.g. "charged" or "successfully processed" on a card) are parsed again with
   * today's rules and added. Duplicates are prevented by the dedupe key.
   */
  async recoverFromMessages(): Promise<number> {
    const linked = new Set(this.transactions().map((t) => t.source_message_id).filter(Boolean));
    let added = 0;
    for (const m of this.store.messages.items()) {
      if (m.deleted_at || linked.has(m.id) || (m.channel !== 'sms' && m.channel !== 'shared') || m.category === 'otp' || m.category === 'personal' || m.category_source === 'user') continue;
      if (parseCardStatement(m.snippet, new Date(m.received_at), m.sender)) continue;
      const p = parseBankAlert(m.snippet, new Date(m.received_at));
      if (!p) continue;
      try {
        await this.saveParsed(p, { source: m.channel === 'sms' ? 'sms' : 'shared', messageId: m.id, receivedAt: m.received_at, text: m.snippet, sender: m.sender });
        if (m.category === 'uncategorized') await this.store.messages.patch(m.id, { category: 'banking', category_source: 'rule' }).catch(() => undefined);
        added++;
      } catch {
        /* duplicate of an alert already saved (dedupe key) or offline */
      }
    }
    return added;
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

  /**
   * Sets the category and learns it for the payee: future alerts from the same payee get it
   * automatically, and earlier uncategorised ones are updated now. Returns how many others
   * were updated.
   */
  async setCategory(id: string, categoryId: string | null): Promise<{ others: number; payee: string | null }> {
    await this.store.transactions.patch(id, { category_id: categoryId });
    const t = this.transactions().find((x) => x.id === id);
    const payee = t ? this.partyName(t) : null;
    const key = payeeKey(payee);
    if (!t || !key || !categoryId) return { others: 0, payee: null };
    try {
      await this.store.rules.load();
      const existing = this.store.rules.items().find((r) => !r.deleted_at && isCategoryRule(r) && r.match.payee === key);
      if (existing) await this.store.rules.patch(existing.id, { action: { category_id: categoryId }, enabled: true });
      else await this.store.rules.add({ match: { kind: 'category', payee: key }, action: { category_id: categoryId }, enabled: true, priority: 100 });
    } catch {
      /* learning is best effort: the category itself is saved */
    }
    let others = 0;
    const same = this.transactions().filter((o) => o.id !== t.id && !o.deleted_at && !o.category_id && o.status !== 'rejected' && samePayee(payeeKey(this.partyName(o)), key));
    for (const o of same) {
      await this.store.transactions.patch(o.id, { category_id: categoryId }).catch(() => undefined);
      others++;
    }
    return { others, payee };
  }

  /** Who the money went to / came from: the saved payee, or the name read from the original message. */
  partyName(t: Transaction): string | null {
    return payeeKey(t.counterparty) ? t.counterparty : this.describe(t).party;
  }

  setAccount(id: string, bankAccountId: string | null) {
    return this.store.transactions.patch(id, { bank_account_id: bankAccountId });
  }

  /**
   * Changes the date (and time) of a transaction the user added. Alerts from the bank keep the
   * bank's time: only manual entries can be re-dated.
   */
  async setDate(id: string, date: string, time = '12:00'): Promise<void> {
    const t = this.store.transactions.items().find((x) => x.id === id);
    if (!t) throw new DataError('Transaction not found.', 'not_found');
    if (t.source !== 'manual') throw new DataError('Only transactions you added can be re-dated.', 'validation');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new DataError('Enter a valid date and time.', 'validation');
    const at = new Date(`${date}T${time}:00`);
    if (Number.isNaN(at.getTime())) throw new DataError('Enter a valid date and time.', 'validation');
    if (at.getTime() > Date.now() + 5 * 60_000) throw new DataError('The date cannot be in the future.', 'validation');
    await this.store.transactions.patch(id, { txn_at: at.toISOString() });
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
    const linked = await this.linkUnassigned().catch(() => 0);
    return { account, linked };
  }

  /** Saves the change, then links alerts that now match (e.g. the account number was added). */
  async updateBankAccount(id: string, patch: Partial<NewRow<'bank_accounts'>>): Promise<{ linked: number }> {
    await this.store.bankAccounts.patch(id, patch);
    return { linked: await this.linkUnassigned().catch(() => 0) };
  }

  /**
   * Latest balance quoted in this account's alerts ("Avl Bal Rs 12,345"), so a debit card /
   * bank account shows what the bank last reported. Null when no alert quoted one.
   */
  reportedBalance(accountId: string): { balance: Paise; at: string; txnId: string } | null {
    const messages = new Map(this.store.messages.items().map((m) => [m.id, m]));
    const list = this.cardTransactions(accountId).sort((a, b) => b.txn_at.localeCompare(a.txn_at));
    let fromAlert: { balance: Paise; at: string; txnId: string } | null = null;
    for (const t of list) {
      const m = t.source_message_id ? messages.get(t.source_message_id) : undefined;
      if (!m) continue;
      const b = parseBankAlert(m.snippet, new Date(m.received_at))?.balance;
      if (b !== null && b !== undefined) {
        fromAlert = { balance: b, at: m.received_at, txnId: t.id };
        break;
      }
    }
    // A newer balance-only SMS (the reply to a missed-call balance check) wins.
    const reply = this.balanceReplies().get(accountId);
    return reply && (!fromAlert || reply.at > fromAlert.at) ? { balance: reply.balance, at: reply.at, txnId: '' } : fromAlert;
  }

  /**
   * Latest balance-only SMS per account: the bank's answer to a missed-call balance check.
   * Matched to the account like alerts are (account digits, else the bank).
   */
  readonly balanceReplies = computed(() => {
    const out = new Map<string, { balance: Paise; at: string }>();
    const accounts = this.accounts().filter((a) => !a.deleted_at && canCheckBalance(a));
    if (!accounts.length) return out;
    for (const m of this.store.messages.items()) {
      if (m.channel === 'email' || m.deleted_at || (m.category !== 'banking' && m.category !== 'uncategorized')) continue;
      const r = parseBalanceReply(m.snippet);
      if (!r) continue;
      const a = matchAccount({ accountLast4: r.accountLast4, bank: null, text: m.snippet, sender: m.sender }, accounts);
      if (!a) continue;
      const prev = out.get(a.id);
      if (!prev || m.received_at > prev.at) out.set(a.id, { balance: r.balance, at: m.received_at });
    }
    return out;
  });

  removeBankAccount(id: string) {
    return this.store.bankAccounts.remove(id);
  }

  /**
   * Links alerts saved without an account (or before the card / account number was added)
   * to the account they match now: card last 4, a debit card's linked account number, or
   * bank + holder name for UPI alerts. Returns how many transactions were linked.
   */
  private async linkUnassigned(): Promise<number> {
    await this.store.messages.load();
    const messages = new Map(this.store.messages.items().map((m) => [m.id, m]));
    const live = new Set(this.accounts().filter((a) => !a.deleted_at).map((a) => a.id));
    let linked = 0;
    for (const t of this.transactions()) {
      if (t.deleted_at || t.status === 'rejected' || (t.bank_account_id && live.has(t.bank_account_id))) continue;
      const m = t.source_message_id ? messages.get(t.source_message_id) : undefined;
      if (!m) continue;
      const parsed = parseBankAlert(m.snippet, new Date(m.received_at));
      const last4 = parsed?.accountLast4 ?? /(?:a\/c|acct|account|card)\s*(?:no\.?\s*)?(?:ending\s*(?:with\s*)?)?[x*•.\s]*(\d{4})\b/i.exec(m.snippet)?.[1] ?? null;
      const account = matchAccount({ accountLast4: last4, bank: parsed?.bank ?? null, text: `${m.subject}\n${m.snippet}`, sender: m.sender }, this.accounts());
      if (account && account.id !== t.bank_account_id) {
        await this.store.transactions.patch(t.id, { bank_account_id: account.id });
        linked++;
      }
    }
    return linked;
  }
}

export const ACCOUNT_TYPE_LABEL: Record<BankAccount['account_type'], string> = { savings: 'Savings', current: 'Current', credit_card: 'Credit card', debit_card: 'Debit card', wallet: 'Wallet', cash: 'Cash' };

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
