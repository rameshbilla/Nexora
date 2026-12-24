/**
 * Analytics screen numbers: spending / income by category, month-by-month totals, top payees.
 * Pure. Uses the same rules as the Transactions list (inTotals) so the figures match it.
 */
import { Expense, Paise, Transaction, TransactionCategory } from '../models/domain';
import { fromIsoDate, isSameMonth } from './dates';
import { percentChange } from './money';
import { inTotals } from './summary';

/** Segment colours, in rank order (biggest first); the last is "Others". */
export const SLICE_COLORS = ['#ff4f8b', '#8b5cf6', '#f59e0b', '#3b82f6', '#22c55e', '#14b8a6', '#94a3b8'];

export interface Slice {
  key: string;
  name: string;
  icon: string;
  amount: Paise;
  count: number;
  /** Whole percent of the total (rounded so the list adds up to 100). */
  pct: number;
  color: string;
}

export interface Breakdown {
  total: Paise;
  count: number;
  slices: Slice[];
}

interface Bucket {
  key: string;
  name: string;
  icon: string;
  amount: Paise;
  count: number;
}

/** The bucket a category id falls into: its own id, or 'none' when unset or unknown. */
function bucketKey(id: string | null, known: ReadonlySet<string>): string {
  return id && known.has(id) ? id : 'none';
}

/** One transaction (or cash expense) behind a category slice. */
export interface SliceItem {
  id: string;
  source: 'txn' | 'expense';
  title: string;
  /** Sort key and display time (ISO). */
  at: string;
  amount: Paise;
  categoryId: string | null;
}

/**
 * The transactions and cash expenses counted in a slice of `month`, newest first. Uses the same
 * rules as the slices, so the list adds up to the slice amount. For the "Others" slice pass
 * `shownKeys`: the keys of the other slices on screen.
 */
export function sliceItems(
  month: Date,
  direction: 'debit' | 'credit',
  key: string,
  txns: readonly Transaction[],
  expenses: readonly Expense[],
  categories: readonly TransactionCategory[],
  shownKeys: readonly string[] = [],
): SliceItem[] {
  const known = new Set(categories.map((c) => c.id));
  const shown = new Set(shownKeys);
  const hit = (id: string | null) => {
    const k = bucketKey(id, known);
    return key === 'others' ? !shown.has(k) : k === key;
  };
  const out: SliceItem[] = [];
  for (const t of txns) {
    if (!inTotals(t) || t.direction !== direction || !isSameMonth(new Date(t.txn_at), month) || !hit(t.category_id)) continue;
    out.push({ id: t.id, source: 'txn', title: (t.counterparty || t.description || 'Transaction').trim(), at: t.txn_at, amount: t.amount, categoryId: t.category_id });
  }
  if (direction === 'debit') {
    for (const e of expenses) {
      if (e.deleted_at || !isSameMonth(fromIsoDate(e.spent_on), month) || !hit(e.category_id)) continue;
      out.push({ id: e.id, source: 'expense', title: e.note || 'Cash expense', at: fromIsoDate(e.spent_on).toISOString(), amount: e.amount, categoryId: e.category_id });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

function buckets(
  month: Date,
  direction: 'debit' | 'credit',
  txns: readonly Transaction[],
  expenses: readonly Expense[],
  categories: readonly TransactionCategory[],
): Bucket[] {
  const cats = new Map(categories.map((c) => [c.id, c]));
  const known = new Set(cats.keys());
  const map = new Map<string, Bucket>();
  const add = (id: string | null, amount: Paise) => {
    const key = bucketKey(id, known);
    const c = key === 'none' ? null : cats.get(key)!;
    const b = map.get(key) ?? { key, name: c?.name ?? (direction === 'debit' ? 'Uncategorized' : 'Other income'), icon: c?.icon ?? 'ellipsis-horizontal', amount: 0, count: 0 };
    b.amount += amount;
    b.count++;
    map.set(key, b);
  };
  for (const t of txns) {
    if (inTotals(t) && t.direction === direction && isSameMonth(new Date(t.txn_at), month)) add(t.category_id, t.amount);
  }
  if (direction === 'debit') {
    for (const e of expenses) if (!e.deleted_at && isSameMonth(fromIsoDate(e.spent_on), month)) add(e.category_id, e.amount);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

/** Whole percents that add up to exactly 100 (largest remainder). */
export function wholePercents(amounts: readonly number[]): number[] {
  const total = amounts.reduce((s, a) => s + a, 0);
  if (total <= 0) return amounts.map(() => 0);
  const raw = amounts.map((a) => (a / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((s, x) => s + x, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f);
  for (const o of order) {
    if (left <= 0) break;
    out[o.i]++;
    left--;
  }
  return out;
}

function toBreakdown(list: Bucket[], top: number): Breakdown {
  const total = list.reduce((s, b) => s + b.amount, 0);
  const count = list.reduce((s, b) => s + b.count, 0);
  let shown = list;
  if (list.length > top + 1) {
    const rest = list.slice(top);
    shown = [...list.slice(0, top), { key: 'others', name: 'Others', icon: 'ellipsis-horizontal', amount: rest.reduce((s, b) => s + b.amount, 0), count: rest.reduce((s, b) => s + b.count, 0) }];
  }
  const pcts = wholePercents(shown.map((b) => b.amount));
  return {
    total,
    count,
    slices: shown.map((b, i) => ({ ...b, pct: pcts[i], color: b.key === 'others' ? SLICE_COLORS[SLICE_COLORS.length - 1] : SLICE_COLORS[i % (SLICE_COLORS.length - 1)] })),
  };
}

/** Spending by category for the donut: the top `top`, the rest as "Others". */
export function spendBreakdown(month: Date, txns: readonly Transaction[], expenses: readonly Expense[], categories: readonly TransactionCategory[], top = 5): Breakdown {
  return toBreakdown(buckets(month, 'debit', txns, expenses, categories), top);
}

/** Every spending category (no "Others"), biggest first. */
export function allSpend(month: Date, txns: readonly Transaction[], expenses: readonly Expense[], categories: readonly TransactionCategory[]): Breakdown {
  return toBreakdown(buckets(month, 'debit', txns, expenses, categories), Number.MAX_SAFE_INTEGER);
}

export function incomeBreakdown(month: Date, txns: readonly Transaction[], categories: readonly TransactionCategory[], top = 5): Breakdown {
  return toBreakdown(buckets(month, 'credit', txns, [], categories), top);
}

export interface MonthPoint {
  /** First day of the month. */
  month: Date;
  label: string;
  income: Paise;
  expense: Paise;
}

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Income and spending for the `count` months ending with `last` (oldest first). */
export function monthSeries(last: Date, count: number, txns: readonly Transaction[], expenses: readonly Expense[]): MonthPoint[] {
  const pts: MonthPoint[] = [];
  const index = new Map<string, MonthPoint>();
  for (let i = count - 1; i >= 0; i--) {
    const m = new Date(last.getFullYear(), last.getMonth() - i, 1);
    const p = { month: m, label: SHORT[m.getMonth()], income: 0, expense: 0 };
    pts.push(p);
    index.set(`${m.getFullYear()}-${m.getMonth()}`, p);
  }
  for (const t of txns) {
    if (!inTotals(t)) continue;
    const d = new Date(t.txn_at);
    const p = index.get(`${d.getFullYear()}-${d.getMonth()}`);
    if (!p) continue;
    if (t.direction === 'credit') p.income += t.amount;
    else p.expense += t.amount;
  }
  for (const e of expenses) {
    if (e.deleted_at) continue;
    const d = fromIsoDate(e.spent_on);
    const p = index.get(`${d.getFullYear()}-${d.getMonth()}`);
    if (p) p.expense += e.amount;
  }
  return pts;
}

/** Change against the month before, in whole percent (null when there is nothing to compare). */
export function changeVsPrevious(series: readonly MonthPoint[], kind: 'income' | 'expense'): number | null {
  if (series.length < 2) return null;
  return percentChange(series[series.length - 1][kind], series[series.length - 2][kind]);
}

export interface Payee {
  name: string;
  amount: Paise;
  count: number;
}

/** Biggest payees (spending) or payers (income) of the month. */
export function topPayees(month: Date, direction: 'debit' | 'credit', txns: readonly Transaction[], n = 8): Payee[] {
  const map = new Map<string, Payee>();
  for (const t of txns) {
    if (!inTotals(t) || t.direction !== direction || !isSameMonth(new Date(t.txn_at), month)) continue;
    const name = (t.counterparty || t.description || 'Unknown').trim();
    const key = name.toLowerCase();
    const p = map.get(key) ?? { name, amount: 0, count: 0 };
    p.amount += t.amount;
    p.count++;
    map.set(key, p);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount).slice(0, n);
}

/** SVG donut arcs: each slice's dash length and start angle on a circle of circumference `c`. */
export function donutArcs(slices: readonly { amount: number }[], c: number, gap = 2): Array<{ len: number; rotate: number }> {
  const total = slices.reduce((s, x) => s + x.amount, 0);
  if (total <= 0) return [];
  let at = 0;
  return slices.map((x) => {
    const share = x.amount / total;
    const arc = { len: Math.max(0, share * c - (slices.length > 1 ? gap : 0)), rotate: (at / total) * 360 - 90 };
    at += x.amount;
    return arc;
  });
}
