import { BankAccount, Expense, Paise, Transaction, TransactionCategory } from '../models/domain';
import { fromIsoDate, isSameMonth, startOfMonth } from './dates';
import { percentChange } from './money';

export interface MonthSummary {
  income: Paise;
  expenses: Paise;
  savings: Paise;
  incomeChangePct: number | null;
  expenseChangePct: number | null;
}

/** Transactions that count toward income/expense: confirmed, not deleted, not own-account transfers. */
export function countable(t: Transaction): boolean {
  return t.status === 'confirmed' && !t.deleted_at && !t.is_self_transfer;
}

/**
 * Transactions in the month's income / expense figures: everything the Transactions list shows
 * (confirmed and still-to-review), not deleted, not rejected, not own-account transfers. So the
 * home screen totals always add up to the list.
 */
export function inTotals(t: Transaction): boolean {
  return t.status !== 'rejected' && !t.deleted_at && !t.is_self_transfer;
}

function totalsFor(month: Date, txns: readonly Transaction[], expenses: readonly Expense[]) {
  let income = 0;
  let spent = 0;
  for (const t of txns) {
    if (!inTotals(t) || !isSameMonth(new Date(t.txn_at), month)) continue;
    if (t.direction === 'credit') income += t.amount;
    else spent += t.amount;
  }
  for (const e of expenses) {
    if (!e.deleted_at && isSameMonth(fromIsoDate(e.spent_on), month)) spent += e.amount;
  }
  return { income, spent };
}

export function monthSummary(month: Date, txns: readonly Transaction[], expenses: readonly Expense[]): MonthSummary {
  const cur = totalsFor(month, txns, expenses);
  const prevMonth = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const prev = totalsFor(prevMonth, txns, expenses);
  return {
    income: cur.income,
    expenses: cur.spent,
    savings: cur.income - cur.spent,
    incomeChangePct: percentChange(cur.income, prev.income),
    expenseChangePct: percentChange(cur.spent, prev.spent),
  };
}

export interface DayBar {
  day: number;
  income: Paise;
  expense: Paise;
}

/** Income/expense per day of the month, used by the Transactions hero chart. */
export function dailyBars(month: Date, txns: readonly Transaction[]): DayBar[] {
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const bars: DayBar[] = Array.from({ length: days }, (_, i) => ({ day: i + 1, income: 0, expense: 0 }));
  for (const t of txns) {
    const at = new Date(t.txn_at);
    if (!inTotals(t) || !isSameMonth(at, month)) continue;
    const bar = bars[at.getDate() - 1];
    if (t.direction === 'credit') bar.income += t.amount;
    else bar.expense += t.amount;
  }
  return bars;
}

/** Groups days into `buckets` bars so the chart stays readable on a phone. */
export function bucketBars(bars: readonly DayBar[], buckets: number): DayBar[] {
  const size = Math.ceil(bars.length / buckets);
  const out: DayBar[] = [];
  for (let i = 0; i < bars.length; i += size) {
    const slice = bars.slice(i, i + size);
    out.push({
      day: slice[0].day,
      income: slice.reduce((s, b) => s + b.income, 0),
      expense: slice.reduce((s, b) => s + b.expense, 0),
    });
  }
  return out;
}

export interface BankSpend {
  account: BankAccount | null;
  label: string;
  income: Paise;
  expense: Paise;
}

export function bankWise(month: Date, txns: readonly Transaction[], accounts: readonly BankAccount[]): BankSpend[] {
  const map = new Map<string, BankSpend>();
  for (const t of txns) {
    if (!inTotals(t) || !isSameMonth(new Date(t.txn_at), month)) continue;
    const acc = accounts.find((a) => a.id === t.bank_account_id) ?? null;
    const key = acc?.id ?? 'unknown';
    const row = map.get(key) ?? { account: acc, label: acc ? `${acc.bank_name} ••${acc.last4}` : 'Other', income: 0, expense: 0 };
    if (t.direction === 'credit') row.income += t.amount;
    else row.expense += t.amount;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.expense - a.expense);
}

export interface CategorySpend {
  category: TransactionCategory | null;
  amount: Paise;
}

export function categoryWise(
  month: Date,
  txns: readonly Transaction[],
  expenses: readonly Expense[],
  categories: readonly TransactionCategory[],
): CategorySpend[] {
  const map = new Map<string, Paise>();
  const add = (id: string | null, amt: Paise) => map.set(id ?? 'none', (map.get(id ?? 'none') ?? 0) + amt);
  for (const t of txns) {
    if (inTotals(t) && t.direction === 'debit' && isSameMonth(new Date(t.txn_at), month)) add(t.category_id, t.amount);
  }
  for (const e of expenses) {
    if (!e.deleted_at && isSameMonth(fromIsoDate(e.spent_on), month)) add(e.category_id, e.amount);
  }
  return [...map.entries()]
    .map(([id, amount]) => ({ category: categories.find((c) => c.id === id) ?? null, amount }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Balance shown on Home: sum of confirmed credits minus debits across own accounts.
 * Without bank API access this is an estimate built from alerts, which the UI says.
 */
export function estimatedBalance(txns: readonly Transaction[], openingBalance: Paise): Paise {
  return txns.filter(countable).reduce((s, t) => s + (t.direction === 'credit' ? t.amount : -t.amount), openingBalance);
}

/** Last 8 weekly running balances for the hero sparkline. */
export function balanceTrend(txns: readonly Transaction[], openingBalance: Paise, today: Date = new Date()): Paise[] {
  const points: Paise[] = [];
  const start = startOfMonth(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  for (let i = 0; i <= 8; i++) {
    const cutoff = new Date(start.getTime() + i * 7 * 86_400_000);
    points.push(estimatedBalance(txns.filter((t) => new Date(t.txn_at) <= cutoff), openingBalance));
  }
  return points;
}

export interface ReportedBalance {
  balance: Paise;
  /** When the bank quoted it ("Avl Bal Rs …" in the alert). */
  at: string;
  /** The transaction that alert was about (already included in the quoted balance). */
  txnId: string;
}

export interface AccountBalanceRow {
  account: BankAccount;
  balance: Paise;
  /** `alert`: last balance the bank quoted, plus movements since. `estimate`: opening balance plus all movements. */
  source: 'alert' | 'estimate';
  at: string | null;
}

export interface BalanceSheet {
  total: Paise;
  rows: AccountBalanceRow[];
  /** Net of bank alerts not linked to any account yet (shown apart, not in the total). */
  unlinked: Paise;
  unlinkedCount: number;
}

const moves = (t: Transaction) => t.status !== 'rejected' && !t.deleted_at;
const net = (t: Transaction) => (t.direction === 'credit' ? t.amount : -t.amount);

/**
 * Money in the user's own bank accounts, debit cards and wallets: credit cards are left out
 * (their spends are owed, not money held). Per account: the balance the bank last quoted in an
 * alert plus everything after it, else the opening balance plus every credit and minus every
 * debit. Alerts not linked to an account are reported apart and left out of the total: they
 * may be credit card spends, and the total is money held in bank / debit card accounts only.
 * Two accounts quoting the very same balance at the same moment (a debit card and its bank
 * account) count once.
 */
export function balanceSheet(accounts: readonly BankAccount[], txns: readonly Transaction[], reported: (accountId: string) => ReportedBalance | null): BalanceSheet {
  const held = accounts.filter((a) => a.is_own && a.account_type !== 'credit_card' && !(a as { deleted_at?: string | null }).deleted_at);
  const allIds = new Set(accounts.map((a) => a.id));
  const rows: AccountBalanceRow[] = [];
  const seenQuotes = new Set<string>();
  for (const a of held) {
    const mine = txns.filter((t) => t.bank_account_id === a.id && moves(t));
    const r = reported(a.id);
    if (r) {
      const after = mine.filter((t) => t.id !== r.txnId && t.txn_at > r.at).reduce((s, t) => s + net(t), 0);
      const quote = `${r.at}|${r.balance}`;
      const dup = seenQuotes.has(quote);
      seenQuotes.add(quote);
      rows.push({ account: a, balance: dup ? after : r.balance + after, source: 'alert', at: r.at });
    } else {
      rows.push({ account: a, balance: a.opening_balance + mine.reduce((s, t) => s + net(t), 0), source: 'estimate', at: null });
    }
  }
  const loose = txns.filter((t) => moves(t) && !t.is_self_transfer && (!t.bank_account_id || !allIds.has(t.bank_account_id)));
  const unlinked = loose.reduce((s, t) => s + net(t), 0);
  return { total: rows.reduce((s, r) => s + r.balance, 0), rows, unlinked, unlinkedCount: loose.length };
}

/** Weekly points for the sparkline: today's total minus what moved in and out after each point. */
export function sheetTrend(total: Paise, accounts: readonly BankAccount[], txns: readonly Transaction[], today: Date = new Date()): Paise[] {
  const cards = new Set(accounts.filter((a) => a.account_type === 'credit_card').map((a) => a.id));
  const counted = txns.filter((t) => moves(t) && !(t.bank_account_id && cards.has(t.bank_account_id)));
  const start = startOfMonth(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const points: Paise[] = [];
  for (let i = 0; i <= 8; i++) {
    const cutoff = new Date(start.getTime() + i * 7 * 86_400_000).toISOString();
    points.push(total - counted.filter((t) => t.txn_at > cutoff).reduce((s, t) => s + net(t), 0));
  }
  return points;
}

/**
 * How much the money held (bank balance) grew this month, in percent: today's total against the
 * total on the 1st, worked back the same way as the sparkline. Null when the month started at
 * zero or below (no meaningful percentage).
 */
export function monthGrowth(total: Paise, accounts: readonly BankAccount[], txns: readonly Transaction[], today: Date = new Date()): number | null {
  const cards = new Set(accounts.filter((a) => a.account_type === 'credit_card').map((a) => a.id));
  const from = startOfMonth(today).toISOString();
  const moved = txns.filter((t) => moves(t) && !(t.bank_account_id && cards.has(t.bank_account_id)) && t.txn_at >= from).reduce((s, t) => s + net(t), 0);
  const start = total - moved;
  return start > 0 ? percentChange(total, start) : null;
}
