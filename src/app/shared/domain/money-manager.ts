import { Expense, IsoDate, Paise, PayMode, TileColor, Transaction, TransactionCategory, TxnChannel } from '../models/domain';
import { addDaysIso, addMonthsIso, dayNo, fromDayNo, todayIso } from './day-math';
import { inTotals } from './summary';

/**
 * Daily Money Manager rules (pure). Works on the app's existing transactions (plus the older
 * `expenses` rows), so its totals match the Finance tab: everything not rejected, not deleted,
 * and not a transfer between the user's own accounts.
 */

export type PeriodKey = 'today' | 'week' | 'month' | 'last_month' | 'year' | 'custom';
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'year', label: 'This year' },
  { key: 'custom', label: 'Custom' },
];

export interface DateRange {
  from: IsoDate;
  to: IsoDate;
}

/** Inclusive date range for a period (weeks start on Monday). */
export function periodRange(key: PeriodKey, today: IsoDate = todayIso(), custom?: DateRange): DateRange {
  switch (key) {
    case 'today':
      return { from: today, to: today };
    case 'week': {
      const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
      return { from: addDaysIso(today, -dow), to: today };
    }
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'last_month': {
      const from = addMonthsIso(`${today.slice(0, 7)}-01`, -1);
      return { from, to: addDaysIso(`${today.slice(0, 7)}-01`, -1) };
    }
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'custom':
      return custom && custom.from <= custom.to ? custom : { from: today, to: today };
  }
}

export const PAY_MODES: { key: PayMode; label: string; icon: string }[] = [
  { key: 'cash', label: 'Cash', icon: 'cash-outline' },
  { key: 'bank', label: 'Bank / card', icon: 'card-outline' },
  { key: 'upi', label: 'UPI', icon: 'phone-portrait-outline' },
  { key: 'other', label: 'Other', icon: 'ellipsis-horizontal-outline' },
];

/** The four payment methods over the app's detailed channels. */
export function methodOf(channel: TxnChannel): PayMode {
  if (channel === 'cash') return 'cash';
  if (channel === 'upi') return 'upi';
  if (channel === 'other') return 'other';
  return 'bank';
}

/** Channel to save for a method; keeps the original channel when the method did not change. */
export function channelFor(method: PayMode, previous?: TxnChannel): TxnChannel {
  if (previous && methodOf(previous) === method) return previous;
  return method === 'cash' ? 'cash' : method === 'upi' ? 'upi' : method === 'bank' ? 'netbanking' : 'other';
}

export type EntryType = 'income' | 'expense' | 'transfer';

/** One line of the money list: a transaction or an older cash-expense row. */
export interface MoneyEntry {
  id: string;
  source: 'txn' | 'expense';
  type: EntryType;
  amount: Paise;
  at: string;
  date: IsoDate;
  categoryId: string | null;
  method: PayMode;
  accountId: string | null;
  title: string;
  note: string;
  /** Pending review (found in a message and not yet confirmed). */
  suggested: boolean;
  transferGroup: string | null;
}

const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function transferGroupOf(t: Pick<Transaction, 'reference'>): string | null {
  return t.reference?.startsWith('transfer:') ? t.reference.slice(9) : null;
}

export function toEntries(txns: readonly Transaction[], expenses: readonly Expense[] = []): MoneyEntry[] {
  const out: MoneyEntry[] = [];
  for (const t of txns) {
    if (t.deleted_at || t.status === 'rejected') continue;
    out.push({
      id: t.id,
      source: 'txn',
      type: t.is_self_transfer ? 'transfer' : t.direction === 'credit' ? 'income' : 'expense',
      amount: t.amount,
      at: t.txn_at,
      date: localDate(t.txn_at),
      categoryId: t.category_id,
      method: methodOf(t.channel),
      accountId: t.bank_account_id,
      title: t.counterparty || t.description || 'Transaction',
      note: [t.description !== t.counterparty ? t.description : '', t.note ?? ''].filter(Boolean).join(' · '),
      suggested: t.status === 'suggested',
      transferGroup: transferGroupOf(t),
    });
  }
  for (const e of expenses) {
    if (e.deleted_at) continue;
    out.push({
      id: e.id,
      source: 'expense',
      type: 'expense',
      amount: e.amount,
      at: `${e.spent_on}T12:00:00`,
      date: e.spent_on,
      categoryId: e.category_id,
      method: e.payment_mode === 'card' ? 'bank' : e.payment_mode,
      accountId: null,
      title: e.note || 'Cash expense',
      note: '',
      suggested: false,
      transferGroup: null,
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export interface MoneyFilters {
  query: string;
  type: EntryType | 'all';
  categoryId: string | null;
  method: PayMode | null;
  min: Paise | null;
  max: Paise | null;
}
export const NO_MONEY_FILTERS: MoneyFilters = { query: '', type: 'all', categoryId: null, method: null, min: null, max: null };

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function filterEntries(list: readonly MoneyEntry[], range: DateRange, f: MoneyFilters, categoryName: (id: string | null) => string = () => ''): MoneyEntry[] {
  const words = fold(f.query.trim()).split(/\s+/).filter(Boolean);
  return list.filter((e) => {
    if (e.date < range.from || e.date > range.to) return false;
    if (f.type !== 'all' && e.type !== f.type) return false;
    if (f.categoryId && e.categoryId !== f.categoryId) return false;
    if (f.method && e.method !== f.method) return false;
    if (f.min !== null && e.amount < f.min) return false;
    if (f.max !== null && e.amount > f.max) return false;
    if (!words.length) return true;
    const rupees = (e.amount / 100).toString();
    const hay = fold(`${e.title} ${e.note} ${categoryName(e.categoryId)} ${rupees} ${(e.amount / 100).toLocaleString('en-IN')}`);
    return words.every((w) => hay.includes(w.replace(/[₹,]/g, '')));
  });
}

export interface MoneyTotals {
  income: Paise;
  expense: Paise;
  savings: Paise;
  /** Savings as a share of income (null without income). */
  savingsRate: number | null;
  count: number;
}

export function totals(list: readonly MoneyEntry[]): MoneyTotals {
  let income = 0;
  let expense = 0;
  let count = 0;
  for (const e of list) {
    if (e.type === 'transfer') continue;
    count++;
    if (e.type === 'income') income += e.amount;
    else expense += e.amount;
  }
  return { income, expense, savings: income - expense, savingsRate: income > 0 ? Math.round(((income - expense) / income) * 100) : null, count };
}

export interface CategorySlice {
  id: string | null;
  name: string;
  color: TileColor;
  icon: string;
  amount: Paise;
  pct: number;
  count: number;
}

export function categoryBreakdown(list: readonly MoneyEntry[], categories: readonly TransactionCategory[], type: 'expense' | 'income' = 'expense'): CategorySlice[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const map = new Map<string, CategorySlice>();
  let total = 0;
  for (const e of list) {
    if (e.type !== type) continue;
    total += e.amount;
    const c = e.categoryId ? byId.get(e.categoryId) : undefined;
    const key = c?.id ?? 'none';
    const s = map.get(key) ?? { id: c?.id ?? null, name: c?.name ?? 'Uncategorised', color: c?.color ?? 'violet', icon: c?.icon ?? 'help-circle-outline', amount: 0, pct: 0, count: 0 };
    s.amount += e.amount;
    s.count++;
    map.set(key, s);
  }
  const out = [...map.values()].sort((a, b) => b.amount - a.amount);
  for (const s of out) s.pct = total ? Math.round((s.amount / total) * 1000) / 10 : 0;
  return out;
}

export type ReportBy = 'day' | 'week' | 'month';

export interface ReportRow {
  key: string;
  label: string;
  income: Paise;
  expense: Paise;
}

/** Income and expense per day / week (Monday start) / month within the range, oldest first. */
export function reportRows(list: readonly MoneyEntry[], range: DateRange, by: ReportBy): ReportRow[] {
  const keyOf = (d: IsoDate) => (by === 'day' ? d : by === 'month' ? d.slice(0, 7) : weekStart(d));
  const rows = new Map<string, ReportRow>();
  // Every bucket in the range, so empty days still show.
  for (let n = dayNo(range.from); n <= dayNo(range.to); n++) {
    const k = keyOf(fromDayNo(n));
    if (!rows.has(k)) rows.set(k, { key: k, label: bucketLabel(k, by), income: 0, expense: 0 });
    if (rows.size > 400) break;
  }
  for (const e of list) {
    if (e.type === 'transfer' || e.date < range.from || e.date > range.to) continue;
    const r = rows.get(keyOf(e.date));
    if (!r) continue;
    if (e.type === 'income') r.income += e.amount;
    else r.expense += e.amount;
  }
  return [...rows.values()];
}

export function weekStart(d: IsoDate): IsoDate {
  const dow = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDaysIso(d, -dow);
}

function bucketLabel(key: string, by: ReportBy): string {
  if (by === 'month') return new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const d = new Date(`${key}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return by === 'week' ? `Wk ${d}` : d;
}

/** Sensible report grouping for a range: days up to a month, weeks up to ~3 months, else months. */
export function defaultReportBy(range: DateRange): ReportBy {
  const days = dayNo(range.to) - dayNo(range.from) + 1;
  return days <= 31 ? 'day' : days <= 92 ? 'week' : 'month';
}

/** Validation for the add / edit form. */
export function moneyError(d: { type: EntryType; amount: Paise | null; date: IsoDate; title: string; fromAccount: string | null; toAccount: string | null }, today: IsoDate): string | null {
  if (!d.amount || d.amount <= 0) return 'Enter the amount.';
  if (d.amount > 1_000_000_000_00) return 'Amount is too large.';
  if (!d.date) return 'Enter the date.';
  if (d.date > addDaysIso(today, 1)) return 'The date cannot be in the future.';
  if (d.type === 'transfer') {
    if (!d.fromAccount || !d.toAccount) return 'Choose both accounts for a transfer.';
    if (d.fromAccount === d.toAccount) return 'Choose two different accounts.';
  } else if (!d.title.trim()) return d.type === 'income' ? 'Enter who it was from.' : 'Enter what it was for or who was paid.';
  return null;
}
