import { computed, inject, Injectable, signal } from '@angular/core';
import { DataStore } from '../../../core/state/data-store';
import { transactionDedupeKey } from '../../../shared/domain/dedupe';
import { atNowOn } from '../../../shared/domain/dates';
import { addDaysIso } from '../../../shared/domain/day-math';
import { channelFor } from '../../../shared/domain/money-manager';
import { BankAccount, Bill, BillPayment, IsoDate, LendingPayment, LendingRecord, NewRow, Paise, PayMode, Transaction, TxnDirection, Uuid } from '../../../shared/models/domain';
import { FinanceService } from '../../finance/finance.service';
import { formatInr } from '../../../shared/domain/money';

/** Where a payment came from / went into: an account id, cash (no account), or not recorded in Finance. */
export type PaySource = string;
export const PAY_CASH = 'cash';
export const PAY_NONE = 'none';

export interface PayAccountOption {
  id: Uuid;
  label: string;
  kind: 'bank' | 'card' | 'wallet';
  /** "Savings · balance ₹12,340" / "Credit card · ₹4,200 due". */
  detail: string;
  /** "₹12,340" / "₹4,200 due" (short, for the picker). */
  money: string;
}

export interface PaymentLink {
  bank_account_id: Uuid | null;
  transaction_id: Uuid | null;
}

export interface PaymentLinkInput {
  source: PaySource;
  direction: TxnDirection;
  amount: Paise;
  date: IsoDate;
  method: PayMode;
  /** Shown in Finance ("Office chit · month 3"). */
  title: string;
  /** Category name to use, if it exists ("Chit Payment"). */
  category: string | null;
  note: string;
}

export interface LinkResult extends PaymentLink {
  /** True when an existing bank-SMS transaction was linked instead of adding a new one. */
  adopted: boolean;
}

const OUR_REF = 'payment:';
const LAST_KEY = 'nx.fin.paidFrom';
const TYPE_LABEL: Record<BankAccount['account_type'], string> = {
  savings: 'Savings',
  current: 'Current',
  credit_card: 'Credit card',
  debit_card: 'Debit card',
  wallet: 'Wallet',
  cash: 'Cash',
};

/**
 * Links chit and lending payments to the Finance ledger: the payment says which bank account or
 * card was used, and a Finance transaction records the money moving. If the bank's SMS already
 * produced that transaction, it is linked rather than added again, so nothing is counted twice.
 */
@Injectable({ providedIn: 'root' })
export class PaymentLinkService {
  private readonly store = inject(DataStore);
  private readonly finance = inject(FinanceService);

  /** A lending payment to open for editing: set from its Finance entry, taken by the loan's page. */
  readonly toEdit = signal<Uuid | null>(null);

  readonly accounts = computed(() =>
    this.store.bankAccounts
      .items()
      .filter((a) => !a.deleted_at && a.is_own && a.account_type !== 'cash')
      .sort((a, b) => kindOf(a).localeCompare(kindOf(b)) || this.name(a).localeCompare(this.name(b))),
  );

  readonly options = computed<PayAccountOption[]>(() => {
    const sheet = new Map(this.finance.sheet().rows.map((r) => [r.account.id, r.balance]));
    return this.accounts().map((a) => {
      let money = '';
      if (a.account_type === 'credit_card') money = `${formatInr(this.finance.cardSummary(a).outstanding)} due`;
      else if (sheet.has(a.id)) money = formatInr(sheet.get(a.id)!);
      const detail = [TYPE_LABEL[a.account_type], money && a.account_type !== 'credit_card' ? `balance ${money}` : money].filter(Boolean).join(' · ');
      return { id: a.id, label: this.name(a), kind: kindOf(a), detail, money };
    });
  });

  load(): Promise<unknown> {
    return this.finance.load().catch(() => undefined);
  }

  name(a: BankAccount): string {
    return `${a.nickname || a.bank_name}${a.last4 ? ` ••${a.last4}` : ''}`;
  }

  /** "HDFC Bank ••4521", "Cash", or '' when nothing was recorded. */
  label(link: Partial<PaymentLink> | null | undefined): string {
    if (!link) return '';
    const a = link.bank_account_id ? this.store.bankAccounts.items().find((x) => x.id === link.bank_account_id) : undefined;
    if (a) return this.name(a);
    return this.txn(link.transaction_id) ? 'Cash' : '';
  }

  isCard(source: PaySource): boolean {
    return this.accounts().some((a) => a.id === source && (a.account_type === 'credit_card' || a.account_type === 'debit_card'));
  }

  /** The source a saved payment used, for re-opening it in a form. */
  sourceOf(link: Partial<PaymentLink> | null | undefined): PaySource {
    if (link?.bank_account_id && this.accounts().some((a) => a.id === link.bank_account_id)) return link.bank_account_id;
    return link?.transaction_id ? PAY_CASH : PAY_NONE;
  }

  /** The last source used, so the next payment starts there. */
  lastSource(): PaySource {
    try {
      const v = localStorage.getItem(LAST_KEY);
      if (v === PAY_CASH || v === PAY_NONE) return v;
      if (v && this.accounts().some((a) => a.id === v)) return v;
    } catch {
      /* storage unavailable */
    }
    return PAY_CASH;
  }

  private remember(source: PaySource): void {
    try {
      localStorage.setItem(LAST_KEY, source);
    } catch {
      /* storage unavailable */
    }
  }

  private txn(id: Uuid | null | undefined): Transaction | undefined {
    return id ? this.store.transactions.items().find((t) => t.id === id && !t.deleted_at) : undefined;
  }

  /** The amount Finance shows for a payment, when the entry was added in the app (not by the bank). */
  enteredAmount(link: Partial<PaymentLink> | null | undefined): Paise | null {
    const t = this.txn(link?.transaction_id);
    return t?.source === 'manual' ? t.amount : null;
  }

  loadLoanPayments(): Promise<unknown> {
    return Promise.all([this.store.lendingPayments.load(), this.store.lendingRecords.load()]).catch(() => undefined);
  }

  /** The lending payment a Finance transaction belongs to: its amount is changed there, so both stay equal. */
  loanPaymentOf(txnId: Uuid): { payment: LendingPayment; rec: LendingRecord } | null {
    const payment = this.store.lendingPayments.items().find((p) => p.transaction_id === txnId && !p.deleted_at);
    const rec = payment && this.store.lendingRecords.items().find((r) => r.id === payment.record_id && !r.deleted_at);
    return payment && rec ? { payment, rec } : null;
  }

  loadBillPayments(): Promise<unknown> {
    return Promise.all([this.store.billPayments.load(), this.store.bills.load()]).catch(() => undefined);
  }

  /** The bill payment a Finance transaction belongs to (null once the bill is deleted). */
  billPaymentOf(txnId: Uuid): { payment: BillPayment; bill: Bill } | null {
    const payment = this.store.billPayments.items().find((p) => p.transaction_id === txnId && !p.deleted_at);
    const bill = payment && this.store.bills.items().find((b) => b.id === payment.bill_id && !b.deleted_at);
    return payment && bill ? { payment, bill } : null;
  }

  private ours(t: Transaction): boolean {
    return t.source === 'manual' && !!t.reference?.startsWith(OUR_REF);
  }

  /** Transactions already linked to a chit instalment, lending payment or bill payment (other than `except`). */
  private linkedIds(except: Uuid | null): Set<Uuid> {
    const ids = new Set<Uuid>();
    for (const r of this.store.chitInstallments.items()) if (!r.deleted_at && r.transaction_id) ids.add(r.transaction_id);
    for (const p of this.store.lendingPayments.items()) if (!p.deleted_at && p.transaction_id) ids.add(p.transaction_id);
    for (const p of this.store.billPayments.items()) if (!p.deleted_at && p.transaction_id) ids.add(p.transaction_id);
    if (except) ids.delete(except);
    return ids;
  }

  /**
   * A bank-SMS / email transaction for the same money: same account, direction and amount,
   * within two days, and not already linked to another payment.
   */
  findMatch(accountId: Uuid, direction: TxnDirection, amount: Paise, date: IsoDate, except: Uuid | null = null): Transaction | undefined {
    const taken = this.linkedIds(except);
    const from = addDaysIso(date, -2);
    const to = addDaysIso(date, 2);
    return this.store.transactions
      .items()
      .filter((t) => !t.deleted_at && t.status !== 'rejected' && t.bank_account_id === accountId && t.direction === direction && t.amount === amount && !this.ours(t) && !taken.has(t.id))
      .map((t) => ({ t, day: localDay(t.txn_at) }))
      .filter((x) => x.day >= from && x.day <= to)
      .sort((a, b) => Math.abs(diff(a.day, date)) - Math.abs(diff(b.day, date)))[0]?.t;
  }

  /**
   * Makes the Finance ledger match the payment and returns the link to store on it.
   * `current` is the payment's link before this save (null for a new payment).
   */
  async sync(current: Partial<PaymentLink> | null, v: PaymentLinkInput): Promise<LinkResult> {
    const accountId = v.source !== PAY_CASH && v.source !== PAY_NONE && this.accounts().some((a) => a.id === v.source) ? v.source : null;
    this.remember(v.source);
    const existing = this.txn(current?.transaction_id);

    if (v.source === PAY_NONE || v.amount <= 0) {
      if (existing && this.ours(existing)) await this.store.transactions.remove(existing.id);
      return { bank_account_id: accountId, transaction_id: null, adopted: false };
    }

    const categoryId = v.category ? (this.store.categories.items().find((c) => c.name === v.category)?.id ?? null) : null;
    // Saved now on the picked day; an edit that keeps the same day keeps its original time.
    const txnAt = existing && this.ours(existing) && localDay(existing.txn_at) === v.date ? existing.txn_at : atNowOn(v.date);

    if (existing && this.ours(existing)) {
      await this.store.transactions.patch(existing.id, {
        bank_account_id: accountId,
        direction: v.direction,
        amount: v.amount,
        txn_at: txnAt,
        channel: channelFor(v.method, existing.channel),
        counterparty: v.title.slice(0, 120),
        description: v.title.slice(0, 300),
        category_id: existing.category_id ?? categoryId,
        note: v.note.trim() || null,
      });
      return { bank_account_id: accountId, transaction_id: existing.id, adopted: false };
    }

    // A bank-SMS transaction linked earlier still describes this payment: keep it.
    if (existing && existing.bank_account_id === accountId && existing.amount === v.amount && existing.direction === v.direction) {
      return { bank_account_id: accountId, transaction_id: existing.id, adopted: true };
    }

    if (accountId) {
      const match = this.findMatch(accountId, v.direction, v.amount, v.date, current?.transaction_id ?? null);
      if (match) {
        if (!match.category_id && categoryId) await this.store.transactions.patch(match.id, { category_id: categoryId }).catch(() => undefined);
        return { bank_account_id: accountId, transaction_id: match.id, adopted: true };
      }
    }

    // The linked entry was not added by us. One typed in by hand follows the payment; the bank's
    // own record keeps its amount. Adding another entry would count the money twice.
    if (existing?.source === 'manual') {
      await this.store.transactions.patch(existing.id, { bank_account_id: accountId, direction: v.direction, amount: v.amount, txn_at: localDay(existing.txn_at) === v.date ? existing.txn_at : txnAt, channel: channelFor(v.method, existing.channel) });
      return { bank_account_id: accountId, transaction_id: existing.id, adopted: true };
    }
    if (existing && existing.bank_account_id === accountId && existing.direction === v.direction) {
      return { bank_account_id: accountId, transaction_id: existing.id, adopted: true };
    }

    const account = accountId ? this.accounts().find((a) => a.id === accountId) : undefined;
    const reference = `${OUR_REF}${crypto.randomUUID()}`;
    const row: NewRow<'transactions'> = {
      bank_account_id: accountId,
      direction: v.direction,
      amount: v.amount,
      txn_at: txnAt,
      channel: channelFor(v.method),
      counterparty: v.title.slice(0, 120),
      description: v.title.slice(0, 300),
      reference,
      category_id: categoryId,
      is_self_transfer: false,
      source: 'manual',
      source_message_id: null,
      status: 'confirmed',
      dedupe_key: transactionDedupeKey({ accountLast4: account?.last4 ?? null, direction: v.direction, amount: v.amount, txnAt, reference }),
      note: v.note.trim() || null,
    };
    const saved = await this.store.transactions.add(row);
    return { bank_account_id: accountId, transaction_id: saved.id, adopted: false };
  }

  /** The payment was deleted: remove the Finance entry the app added (a bank-SMS one stays). */
  async unlink(link: Partial<PaymentLink> | null | undefined): Promise<void> {
    const t = this.txn(link?.transaction_id);
    if (t && this.ours(t)) await this.store.transactions.remove(t.id);
  }
}

function kindOf(a: BankAccount): 'bank' | 'card' | 'wallet' {
  return a.account_type === 'credit_card' || a.account_type === 'debit_card' ? 'card' : a.account_type === 'wallet' ? 'wallet' : 'bank';
}

function localDay(at: string): IsoDate {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function diff(a: IsoDate, b: IsoDate): number {
  return (Date.parse(a) - Date.parse(b)) / 86_400_000;
}
