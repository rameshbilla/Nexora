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
