/**
 * Bills Manager rules (pure): categories, recurring cycles, daily items, month totals and
 * analytics. Amounts are integer paise. A bill's status always comes from its recorded payments.
 */
import { Bill, BillCategory, BillDailyEntry, BillFrequency, BillPayMethod, BillTemplate, BillType, IsoDate, NewRow, Paise, PayMode, TileColor } from '../models/domain';
import { BillView, isOpen } from './bill-status';
import { BILL_TYPES } from './catalog';
import { addDaysIso, addMonthsIso, diffDays, maxIso } from './day-math';

// ---------------------------------------------------------------- categories

interface DefaultCategory {
  slug: string;
  name: string;
  icon: string;
  color: TileColor;
  /** Closest type used by SMS bill reading, AI chat and the calendar. */
  type: BillType;
  /** Category of the expense in Daily Money, best first (the first one that exists is used). */
  money: readonly string[];
}

export const DEFAULT_BILL_CATEGORIES: readonly DefaultCategory[] = [
  { slug: 'electricity', name: 'Electricity Bill', icon: 'flash-outline', color: 'amber', type: 'electricity', money: ['Electricity', 'Utilities'] },
  { slug: 'water', name: 'Water Bill', icon: 'water-outline', color: 'blue', type: 'water', money: ['Utilities'] },
  { slug: 'internet', name: 'Internet / Broadband', icon: 'wifi', color: 'blue', type: 'internet', money: ['Utilities'] },
  { slug: 'milk', name: 'Milk Bill', icon: 'basket-outline', color: 'teal', type: 'other', money: ['Groceries'] },
  { slug: 'gas', name: 'Gas / LPG', icon: 'flame-outline', color: 'orange', type: 'gas', money: ['Utilities'] },
  { slug: 'mobile_recharge', name: 'Mobile Recharge', icon: 'phone-portrait-outline', color: 'green', type: 'mobile_prepaid', money: ['Utilities'] },
  { slug: 'mobile_postpaid', name: 'Mobile Postpaid', icon: 'call-outline', color: 'blue', type: 'mobile_postpaid', money: ['Utilities'] },
  { slug: 'cable_dth', name: 'Cable TV / DTH', icon: 'tv-outline', color: 'violet', type: 'dth', money: ['Utilities'] },
  { slug: 'maintenance', name: 'House Maintenance', icon: 'construct-outline', color: 'teal', type: 'maintenance', money: ['Utilities'] },
  { slug: 'school_fees', name: 'School Fees', icon: 'school-outline', color: 'green', type: 'education', money: ['Education'] },
  { slug: 'insurance', name: 'Insurance', icon: 'shield-checkmark-outline', color: 'violet', type: 'other', money: ['Insurance'] },
  { slug: 'property_tax', name: 'Property Tax', icon: 'business-outline', color: 'orange', type: 'other', money: ['Other'] },
  { slug: 'house_rent', name: 'House Rent', icon: 'home-outline', color: 'red', type: 'rent', money: ['Rent', 'Other'] },
  { slug: 'newspaper', name: 'Newspaper', icon: 'document-text-outline', color: 'amber', type: 'other', money: ['Other'] },
  { slug: 'groceries', name: 'Groceries', icon: 'cart-outline', color: 'green', type: 'other', money: ['Groceries'] },
  { slug: 'other', name: 'Other Bills', icon: 'receipt-outline', color: 'orange', type: 'other', money: ['Other'] },
];

const TYPE_SLUG: Partial<Record<BillType, string>> = {
  electricity: 'electricity', water: 'water', internet: 'internet', gas: 'gas', mobile_prepaid: 'mobile_recharge', mobile_postpaid: 'mobile_postpaid',
  dth: 'cable_dth', maintenance: 'maintenance', education: 'school_fees', rent: 'house_rent', other: 'other',
};

export function defaultCategoryRows(): NewRow<'bill_categories'>[] {
  return DEFAULT_BILL_CATEGORIES.map((c, i) => ({ slug: c.slug, name: c.name, icon: c.icon, color: c.color, description: '', active: true, sort_order: i }));
}

/** The bill's category: the chosen one, else the built-in one for its type (bills saved earlier). */
export function categoryOf(bill: Pick<Bill, 'category_id' | 'bill_type'>, cats: readonly BillCategory[]): BillCategory | null {
  return cats.find((c) => c.id === bill.category_id) ?? cats.find((c) => c.slug === (TYPE_SLUG[bill.bill_type] ?? 'other')) ?? null;
}

export function typeForCategory(c: Pick<BillCategory, 'slug'> | null | undefined): BillType {
  return DEFAULT_BILL_CATEGORIES.find((d) => d.slug === c?.slug)?.type ?? 'other';
}

/** Name of the Daily Money category for a bill's expense, out of the ones that exist. */
export function moneyCategoryFor(c: Pick<BillCategory, 'slug' | 'name'> | null, existing: readonly string[]): string | null {
  const wanted = [...(c && !c.slug ? [c.name] : []), ...(DEFAULT_BILL_CATEGORIES.find((d) => d.slug === c?.slug)?.money ?? []), 'Other', 'Utilities'];
  return wanted.find((w) => existing.includes(w)) ?? null;
}

// ---------------------------------------------------------------- labels

export const FREQUENCIES: readonly { key: BillFrequency | 'once'; label: string }[] = [
  { key: 'once', label: 'One-time' },
  { key: 'daily', label: 'Daily (milk, newspaper)' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'bimonthly', label: 'Every two months' },
  { key: 'quarterly', label: 'Quarterly' },
  { key: 'half_yearly', label: 'Half-yearly' },
  { key: 'yearly', label: 'Yearly' },
  { key: 'custom', label: 'Custom' },
];

export function frequencyLabel(t: Pick<BillTemplate, 'frequency' | 'interval_count' | 'interval_unit'>): string {
  if (t.frequency === 'daily') return 'Daily';
  if (t.frequency !== 'custom') return FREQUENCIES.find((f) => f.key === t.frequency)!.label;
  return t.interval_count === 1 ? `Every ${t.interval_unit}` : `Every ${t.interval_count} ${t.interval_unit}s`;
}

export const BILL_PAY_METHODS: readonly { key: BillPayMethod; label: string; icon: string }[] = [
  { key: 'upi', label: 'UPI', icon: 'phone-portrait-outline' },
  { key: 'cash', label: 'Cash', icon: 'cash-outline' },
  { key: 'bank_transfer', label: 'Bank transfer', icon: 'business-outline' },
  { key: 'debit_card', label: 'Debit card', icon: 'card-outline' },
  { key: 'credit_card', label: 'Credit card', icon: 'card-outline' },
  { key: 'net_banking', label: 'Net banking', icon: 'globe-outline' },
  { key: 'other', label: 'Other', icon: 'ellipsis-horizontal-outline' },
];

export function payMethodLabel(m: BillPayMethod | null | undefined): string {
  return BILL_PAY_METHODS.find((x) => x.key === m)?.label ?? '';
}

/** The Daily Money payment method closest to a bill's. */
export function payModeOf(m: BillPayMethod): PayMode {
  return m === 'cash' || m === 'upi' ? m : m === 'bank_transfer' || m === 'net_banking' ? 'bank' : 'other';
}

export const REMINDER_CHOICES: readonly { days: number; label: string }[] = [
  { days: 7, label: '7 days before' },
  { days: 3, label: '3 days before' },
  { days: 1, label: '1 day before' },
  { days: 0, label: 'On due date' },
  { days: -1, label: 'After due date' },
];
export const DEFAULT_REMIND_DAYS: readonly number[] = [3, 1, 0, -1];

export function billTitle(b: Pick<Bill, 'name' | 'provider' | 'bill_type'>): string {
  return b.name || b.provider || BILL_TYPES[b.bill_type].label;
}

// ---------------------------------------------------------------- recurring cycles

/** Date of cycle `k`, always counted from the first date so month ends and 29 Feb come back right. */
export function cycleDate(first: IsoDate, t: Pick<BillTemplate, 'frequency' | 'interval_count' | 'interval_unit'>, k: number): IsoDate {
  switch (t.frequency) {
    case 'daily':
      return addDaysIso(first, k);
    case 'weekly':
      return addDaysIso(first, 7 * k);
    case 'monthly':
      return addMonthsIso(first, k);
    case 'bimonthly':
      return addMonthsIso(first, 2 * k);
    case 'quarterly':
      return addMonthsIso(first, 3 * k);
    case 'half_yearly':
      return addMonthsIso(first, 6 * k);
    case 'yearly':
      return addMonthsIso(first, 12 * k);
    case 'custom': {
      const n = Math.max(1, t.interval_count) * k;
      return t.interval_unit === 'month' ? addMonthsIso(first, n) : addDaysIso(first, t.interval_unit === 'week' ? 7 * n : n);
    }
  }
}

export interface BillCycle {
  billing: IsoDate;
  due: IsoDate;
}

type Schedule = Pick<BillTemplate, 'frequency' | 'interval_count' | 'interval_unit' | 'start_date' | 'first_due_date' | 'end_date'>;

/** Cycles billed after `after` (null = from the start) and due by `until`. Daily items have none. */
export function cyclesBetween(t: Schedule, after: IsoDate | null, until: IsoDate): BillCycle[] {
  const out: BillCycle[] = [];
  if (t.frequency === 'daily') return out;
  for (let k = 0; k < 3000; k++) {
    const billing = cycleDate(t.start_date, t, k);
    const due = cycleDate(t.first_due_date, t, k);
    if (due > until || (t.end_date && billing > t.end_date)) break;
    if (!after || billing > after) out.push({ billing, due });
  }
  return out;
}

export function monthOf(d: IsoDate): string {
  return d.slice(0, 7);
}
export function monthStart(ym: string): IsoDate {
  return `${ym}-01`;
}
export function monthEnd(ym: string): IsoDate {
  return addDaysIso(addMonthsIso(monthStart(ym), 1), -1);
}
export function shiftMonth(ym: string, n: number): string {
  return monthOf(addMonthsIso(monthStart(ym), n));
}

/** Bills are created up to the end of this month, and always at least 10 days ahead (for reminders). */
export function createUntil(today: IsoDate): IsoDate {
  return maxIso(monthEnd(monthOf(today)), addDaysIso(today, 10));
}

export function cycleKey(templateId: string, billing: IsoDate): string {
  return `tpl:${templateId}:${billing}`;
}

/**
 * Cycles that still need a bill. Skips a cycle when the template already has a bill close to it
 * (the schedule was moved by a few days, or the biller's SMS added the bill first).
 */
export function missingCycles(t: BillTemplate, bills: readonly Bill[], today: IsoDate): BillCycle[] {
  if (t.status !== 'active' || t.deleted_at) return [];
  const half = Math.max(1, diffDays(t.start_date, cycleDate(t.start_date, t, 1))) / 2;
  const mine = bills.filter((b) => b.template_id === t.id && !b.deleted_at).map((b) => b.due_date);
  return cyclesBetween(t, t.generated_until, createUntil(today)).filter((c) => !mine.some((d) => Math.abs(diffDays(d, c.due)) < half));
}

/** The next bill's dates, for the Recurring screen; null when none will follow. */
export function nextCycle(t: BillTemplate): BillCycle | null {
  if (t.status !== 'active' || t.frequency === 'daily') return null;
  for (let k = 0; k < 3000; k++) {
    const billing = cycleDate(t.start_date, t, k);
    if (t.end_date && billing > t.end_date) return null;
    if (!t.generated_until || billing > t.generated_until) return { billing, due: cycleDate(t.first_due_date, t, k) };
  }
  return null;
}

/** Amount for a new cycle: fixed, or the last real bill as an estimate to be confirmed. */
export function cycleAmount(t: BillTemplate, bills: readonly Bill[]): { amount: Paise; estimated: boolean } {
  if (t.amount_type === 'fixed') return { amount: t.amount, estimated: false };
  const last = bills.filter((b) => b.template_id === t.id && !b.deleted_at && !b.cancelled_at && !b.amount_estimated).sort((a, b) => b.due_date.localeCompare(a.due_date))[0];
  return { amount: last?.expected_amount ?? t.amount, estimated: true };
}

// ---------------------------------------------------------------- daily items

/** Quantity × price, rounded to the paisa exactly as the database checks it (3 decimals of quantity). */
export function entryAmount(quantity: number, unitPrice: Paise): Paise {
  return Math.round((Math.round(quantity * 1000) * unitPrice) / 1000);
}

/** "1.5" → 1.5; null unless it is a positive number with at most 3 decimals. */
export function parseQty(v: string | number | null | undefined): number | null {
  const s = String(v ?? '').trim();
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/** Days to fill in for a daily item that adds itself: after the last filled day, up to today. */
export function missingDays(t: BillTemplate, today: IsoDate): IsoDate[] {
  if (t.frequency !== 'daily' || !t.auto_entries || t.status !== 'active' || t.deleted_at) return [];
  const out: IsoDate[] = [];
  let d = t.generated_until ? maxIso(addDaysIso(t.generated_until, 1), t.start_date) : t.start_date;
  for (; d <= today && !(t.end_date && d > t.end_date) && out.length < 400; d = addDaysIso(d, 1)) out.push(d);
  return out;
}

export interface DailyMonth {
  ym: string;
  days: number;
  quantity: number;
  amount: Paise;
}

export function dailyMonths(entries: readonly BillDailyEntry[]): DailyMonth[] {
  const m = new Map<string, { days: Set<string>; milli: number; amount: number }>();
  for (const e of entries) {
    const ym = monthOf(e.entry_date);
    const r = m.get(ym) ?? { days: new Set<string>(), milli: 0, amount: 0 };
    r.days.add(e.entry_date);
    r.milli += Math.round(e.quantity * 1000);
    r.amount += e.amount;
    m.set(ym, r);
  }
  return [...m.entries()].map(([ym, r]) => ({ ym, days: r.days.size, quantity: r.milli / 1000, amount: r.amount })).sort((a, b) => b.ym.localeCompare(a.ym));
}

// ---------------------------------------------------------------- totals

/** What is still to be paid. Never negative; nothing for cancelled bills. */
export function pendingOf(v: BillView): Paise {
  return v.status === 'cancelled' ? 0 : Math.max(0, v.bill.expected_amount - v.paidAmount);
}

/** Past its due date with money still to pay (also when part of it was paid). */
export function isOverdue(v: BillView): boolean {
  return isOpen(v.status) && v.daysToDue < 0;
}

export interface BillTotals {
  count: number;
  total: Paise;
  paid: Paise;
  pending: Paise;
  overdue: Paise;
  paidCount: number;
  /** Not fully paid and not yet overdue. */
  pendingCount: number;
  overdueCount: number;
  cancelledCount: number;
  /** Share of the billed amount that is paid, 0–100 (100 only when everything is paid). */
  pct: number;
}

export function billTotals(views: readonly BillView[]): BillTotals {
  const t: BillTotals = { count: 0, total: 0, paid: 0, pending: 0, overdue: 0, paidCount: 0, pendingCount: 0, overdueCount: 0, cancelledCount: 0, pct: 0 };
  for (const v of views) {
    if (v.status === 'cancelled') {
      t.cancelledCount++;
      continue;
    }
    t.count++;
    t.total += v.bill.expected_amount;
    t.paid += v.paidAmount;
    t.pending += pendingOf(v);
    if (v.status === 'paid') t.paidCount++;
    else if (isOverdue(v)) {
      t.overdueCount++;
      t.overdue += pendingOf(v);
    } else t.pendingCount++;
  }
  t.pct = t.total > 0 ? (t.pending === 0 ? 100 : Math.min(99, Math.floor(((t.total - t.pending) / t.total) * 100))) : 0;
  return t;
}

export interface BillFilters {
  from?: IsoDate | null;
  to?: IsoDate | null;
  categoryId?: string | null;
  provider?: string | null;
  status?: 'paid' | 'partially_paid' | 'unpaid' | 'overdue' | 'cancelled' | null;
  text?: string;
}

export function filterBills(views: readonly BillView[], f: BillFilters, cats: readonly BillCategory[]): BillView[] {
  const text = (f.text ?? '').trim().toLowerCase();
  return views.filter((v) => {
    const b = v.bill;
    if (f.from && b.due_date < f.from) return false;
    if (f.to && b.due_date > f.to) return false;
    if (f.categoryId && categoryOf(b, cats)?.id !== f.categoryId) return false;
    if (f.provider && b.provider !== f.provider) return false;
    if (f.status === 'overdue' ? !isOverdue(v) : f.status === 'unpaid' ? !isOpen(v.status) || v.status === 'partially_paid' : f.status ? v.status !== f.status : false) return false;
    return !text || `${billTitle(b)} ${b.provider} ${categoryOf(b, cats)?.name ?? ''}`.toLowerCase().includes(text);
  });
}

// ---------------------------------------------------------------- analytics

export interface BillAnalytics {
  totals: BillTotals;
  /** Every month of the range: what was billed (by due date) and how much of it is paid. */
  months: { ym: string; billed: Paise; paid: Paise }[];
  years: { year: string; billed: Paise; paid: Paise }[];
  categories: { id: string; name: string; color: TileColor; icon: string; amount: Paise; pct: number }[];
  recurring: Paise;
  oneTime: Paise;
  /** Change of the last month with bills against the one before, in percent. */
  trendPct: number | null;
  averageMonth: Paise;
}

export function isRecurring(b: Bill): boolean {
  return !!b.template_id || b.recurrence !== 'none';
}

export function billAnalytics(views: readonly BillView[], cats: readonly BillCategory[], from: IsoDate, to: IsoDate): BillAnalytics {
  const inRange = views.filter((v) => v.bill.due_date >= from && v.bill.due_date <= to && v.status !== 'cancelled');
  const months: BillAnalytics['months'] = [];
  for (let ym = monthOf(from); ym <= monthOf(to) && months.length < 120; ym = shiftMonth(ym, 1)) months.push({ ym, billed: 0, paid: 0 });
  const byMonth = new Map(months.map((m) => [m.ym, m]));
  const years = new Map<string, { year: string; billed: Paise; paid: Paise }>();
  const byCat = new Map<string, BillAnalytics['categories'][number]>();
  let recurring = 0;
  let oneTime = 0;
  for (const v of inRange) {
    const amt = v.bill.expected_amount;
    const m = byMonth.get(monthOf(v.bill.due_date));
    if (m) {
      m.billed += amt;
      m.paid += v.paidAmount;
    }
    const y = v.bill.due_date.slice(0, 4);
    const yr = years.get(y) ?? { year: y, billed: 0, paid: 0 };
    yr.billed += amt;
    yr.paid += v.paidAmount;
    years.set(y, yr);
    const c = categoryOf(v.bill, cats);
    const key = c?.id ?? 'none';
    const row = byCat.get(key) ?? { id: key, name: c?.name ?? 'Other Bills', color: c?.color ?? 'orange', icon: c?.icon ?? 'receipt-outline', amount: 0, pct: 0 };
    row.amount += amt;
    byCat.set(key, row);
    if (isRecurring(v.bill)) recurring += amt;
    else oneTime += amt;
  }
  const totals = billTotals(inRange);
  const used = months.filter((m) => m.billed > 0);
  const [prev, last] = used.slice(-2);
  return {
    totals,
    months,
    years: [...years.values()].sort((a, b) => a.year.localeCompare(b.year)),
    categories: [...byCat.values()].map((c) => ({ ...c, pct: totals.total ? Math.round((c.amount / totals.total) * 100) : 0 })).sort((a, b) => b.amount - a.amount),
    recurring,
    oneTime,
    trendPct: last && prev ? Math.round(((last.billed - prev.billed) / prev.billed) * 100) : null,
    averageMonth: used.length ? Math.round(totals.total / used.length) : 0,
  };
}

/** "••••3301": the number is never shown in full in lists or exports. */
export function maskedRef(last4: string | null | undefined): string {
  return last4 ? `••••${last4}` : '';
}
