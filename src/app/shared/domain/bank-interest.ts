import { BankInterestEntry, CreditFrequency, InterestAccount, InterestAccountType, InterestEntryKind, IsoDate, Paise } from '../models/domain';
import { addDaysIso, addMonthsIso, dayNo, diffDays, fromDayNo, minIso } from './day-math';

/**
 * Bank interest tracking (pure).
 *
 * The balance moves only with what the user records: deposits, withdrawals, interest actually
 * credited, and balance corrections. Estimated interest is worked out separately each day on
 * that day's opening balance, either balance × annual rate ÷ day basis, or a fixed amount a
 * day (useful for accounts like Slice that show the daily interest). Estimates are never mixed
 * with credited interest: the institution's own calculation and credit dates decide what is
 * actually paid.
 */

export const ACCOUNT_TYPE_LABEL: Record<InterestAccountType, string> = { savings: 'Savings account', fd: 'Fixed deposit', rd: 'Recurring deposit', other: 'Other savings' };
export const CREDIT_FREQUENCY_LABEL: Record<CreditFrequency, string> = {
  daily: 'Daily',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  half_yearly: 'Every 6 months',
  yearly: 'Yearly',
  maturity: 'At maturity',
};
export const ENTRY_KIND_LABEL: Record<InterestEntryKind, string> = {
  credit: 'Interest credited',
  accrual: 'Interest accrued (as shown by bank)',
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  balance: 'Balance correction',
};

type Account = Pick<InterestAccount, 'opening_balance' | 'opening_date' | 'rate_bps' | 'day_basis' | 'calc_method' | 'fixed_daily' | 'account_type' | 'maturity_date' | 'credit_frequency'>;
type Entry = Pick<BankInterestEntry, 'entry_date' | 'kind' | 'amount'> & { deleted_at?: string | null };

/** Estimated interest for one day on `balance` (unrounded paise). */
export function dailyEstimate(acc: Pick<Account, 'rate_bps' | 'day_basis' | 'calc_method' | 'fixed_daily'>, balance: Paise): number {
  if (balance <= 0) return 0;
  if (acc.calc_method === 'fixed_daily') return acc.fixed_daily ?? 0;
  return (balance * acc.rate_bps) / 10_000 / acc.day_basis;
}

/** Annual rate (bps) that gives `daily` interest on `balance`: ₹7.41 on ₹51,000 → 5.30%. */
export function rateFromDaily(balance: Paise, daily: Paise, basis = 365): number {
  if (balance <= 0) return 0;
  return Math.round(((daily * basis) / balance) * 10_000);
}

export interface DayRow {
  date: IsoDate;
  opening: Paise;
  /** Estimated interest for the day (paise, rounded). */
  estimated: Paise;
  credited: Paise;
  /** Interest the institution shows as earned that day (recorded, not credited). */
  accrued: Paise;
  deposits: Paise;
  withdrawals: Paise;
  closing: Paise;
  /** What was recorded that day ('estimate' when nothing was). */
  types: (InterestEntryKind | 'estimate')[];
}

/** Day-by-day history from the opening date to `asOf` (inclusive). */
export function dailyHistory(acc: Account, entries: readonly Entry[], asOf: IsoDate): DayRow[] {
  const live = entries.filter((e) => !e.deleted_at);
  const byDay = new Map<string, Entry[]>();
  for (const e of live) byDay.set(e.entry_date, [...(byDay.get(e.entry_date) ?? []), e]);
  const last = acc.maturity_date ? minIso(asOf, acc.maturity_date) : asOf;
  const rows: DayRow[] = [];
  let bal = acc.opening_balance;
  for (let n = dayNo(acc.opening_date); n <= dayNo(last); n++) {
    const date = fromDayNo(n);
    const opening = bal;
    const est = Math.round(dailyEstimate(acc, opening));
    let credited = 0;
    let accrued = 0;
    let deposits = 0;
    let withdrawals = 0;
    const types: DayRow['types'] = [];
    let corrected: Paise | null = null;
    for (const e of byDay.get(date) ?? []) {
      types.push(e.kind);
      if (e.kind === 'credit') credited += e.amount;
      else if (e.kind === 'accrual') accrued += e.amount;
      else if (e.kind === 'deposit') deposits += e.amount;
      else if (e.kind === 'withdrawal') withdrawals += e.amount;
      else if (e.kind === 'balance') corrected = e.amount;
    }
    bal = corrected ?? opening + deposits - withdrawals + credited;
    if (!types.length) types.push('estimate');
    rows.push({ date, opening, estimated: est, credited, accrued, deposits, withdrawals, closing: bal, types });
  }
  return rows;
}

export interface InterestTotals {
  balance: Paise;
  todayEstimate: Paise;
  /** 30 × today's estimate. */
  monthEstimate: Paise;
  /** 365 × today's estimate (day basis for rate-based accounts). */
  yearEstimate: Paise;
  estimatedToDate: Paise;
  estimatedThisMonth: Paise;
  estimatedThisYear: Paise;
  credited: Paise;
  creditedThisMonth: Paise;
  creditedThisYear: Paise;
  /** Estimated since the last credit (what may still be credited). */
  pendingEstimate: Paise;
  lastCredit: IsoDate | null;
}

export function interestTotals(acc: Account, entries: readonly Entry[], today: IsoDate): InterestTotals {
  const rows = dailyHistory(acc, entries, today);
  const ym = today.slice(0, 7);
  const y = today.slice(0, 4);
  const t: InterestTotals = {
    balance: rows.length ? rows[rows.length - 1].closing : acc.opening_balance,
    todayEstimate: 0,
    monthEstimate: 0,
    yearEstimate: 0,
    estimatedToDate: 0,
    estimatedThisMonth: 0,
    estimatedThisYear: 0,
    credited: 0,
    creditedThisMonth: 0,
    creditedThisYear: 0,
    pendingEstimate: 0,
    lastCredit: null,
  };
  let sinceCredit = 0;
  for (const r of rows) {
    t.estimatedToDate += r.estimated;
    t.credited += r.credited;
    if (r.date.startsWith(ym)) {
      t.estimatedThisMonth += r.estimated;
      t.creditedThisMonth += r.credited;
    }
    if (r.date.startsWith(y)) {
      t.estimatedThisYear += r.estimated;
      t.creditedThisYear += r.credited;
    }
    if (r.credited > 0) {
      t.lastCredit = r.date;
      sinceCredit = 0;
    } else sinceCredit += r.estimated;
  }
  const matured = !!acc.maturity_date && acc.maturity_date < today;
  const daily = matured ? 0 : dailyEstimate(acc, t.balance);
  t.todayEstimate = Math.round(daily);
  t.monthEstimate = Math.round(daily * 30);
  t.yearEstimate = Math.round(daily * (acc.calc_method === 'fixed_daily' ? 365 : acc.day_basis === 360 ? 360 : 365));
  t.pendingEstimate = sinceCredit;
  return t;
}

export interface PeriodRow {
  key: string;
  estimated: Paise;
  credited: Paise;
  accrued: Paise;
}

/** Totals per day ('day'), month ('YYYY-MM') or year ('YYYY'), newest first. */
export function periodReport(rows: readonly DayRow[], by: 'day' | 'month' | 'year'): PeriodRow[] {
  const len = by === 'day' ? 10 : by === 'month' ? 7 : 4;
  const map = new Map<string, PeriodRow>();
  for (const r of rows) {
    const key = r.date.slice(0, len);
    const p = map.get(key) ?? { key, estimated: 0, credited: 0, accrued: 0 };
    p.estimated += r.estimated;
    p.credited += r.credited;
    p.accrued += r.accrued;
    map.set(key, p);
  }
  return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
}

const PER_YEAR: Record<CreditFrequency, number> = { daily: 365, monthly: 12, quarterly: 4, half_yearly: 2, yearly: 1, maturity: 4 };

/**
 * Fixed deposit value at `at` (cumulative, compounded by the credit frequency; 'maturity'
 * compounds quarterly as most Indian banks do). Part periods are simple interest.
 */
export function fdValue(principal: Paise, rate_bps: number, start: IsoDate, at: IsoDate, freq: CreditFrequency): Paise {
  const days = Math.max(0, diffDays(start, at));
  const r = rate_bps / 10_000;
  const n = PER_YEAR[freq];
  const years = days / 365;
  const whole = Math.floor(years * n + 1e-9);
  const rest = years - whole / n;
  return Math.round(principal * Math.pow(1 + r / n, whole) * (1 + r * rest));
}

/** Recurring deposit maturity: each monthly deposit compounds quarterly until maturity. */
export function rdMaturity(monthly: Paise, rate_bps: number, months: number): Paise {
  const r = rate_bps / 10_000;
  let total = 0;
  for (let k = 0; k < months; k++) total += monthly * Math.pow(1 + r / 4, (4 * (months - k)) / 12);
  return Math.round(total);
}

/** Months between two dates, rounded (for RD tenure). */
export function tenureMonths(start: IsoDate, end: IsoDate): number {
  let m = 0;
  while (addMonthsIso(start, m + 1) <= end && m < 1200) m++;
  return m;
}

export interface AccountDraft {
  institution: string;
  opening_balance: Paise | null;
  opening_date: IsoDate;
  rate_bps: number | null;
  calc_method: 'daily_balance' | 'fixed_daily';
  fixed_daily: Paise | null;
  account_type: InterestAccountType;
  maturity_date: IsoDate | null;
  monthly_deposit: Paise | null;
}

export function accountError(d: AccountDraft, today: IsoDate): string | null {
  if (!d.institution.trim()) return 'Enter the bank or institution name.';
  if (d.opening_balance === null || d.opening_balance < 0) return 'Enter the opening balance.';
  if (!d.opening_date) return 'Enter the opening date.';
  if (d.opening_date > today) return 'The opening date cannot be in the future.';
  if (d.calc_method === 'fixed_daily') {
    if (d.fixed_daily === null || d.fixed_daily < 0) return 'Enter the daily interest amount.';
  } else if (d.rate_bps === null || d.rate_bps < 0 || d.rate_bps > 5000) return 'Enter an annual interest rate between 0 and 50%.';
  if (d.maturity_date && d.maturity_date <= d.opening_date) return 'The maturity date must be after the opening date.';
  if (d.account_type === 'rd' && (!d.monthly_deposit || d.monthly_deposit <= 0)) return 'Enter the monthly deposit for the RD.';
  if ((d.account_type === 'fd' || d.account_type === 'rd') && !d.maturity_date) return 'Enter the maturity date.';
  return null;
}

export function entryError(e: { entry_date: IsoDate; amount: Paise | null; kind: InterestEntryKind }, openingDate: IsoDate, today: IsoDate): string | null {
  if (!e.entry_date) return 'Enter the date.';
  if (e.entry_date < openingDate) return 'The date is before the account was opened here.';
  if (e.entry_date > today) return 'The date cannot be in the future.';
  if (e.amount === null || e.amount < 0) return 'Enter the amount.';
  if (e.amount === 0 && e.kind !== 'balance') return 'Enter an amount more than zero.';
  return null;
}

/** Dates in the last `days` days with no interest recorded (for "fill in" prompts on daily-credit accounts). */
export function missingCreditDays(acc: Pick<Account, 'opening_date'>, entries: readonly Entry[], today: IsoDate, days = 7): IsoDate[] {
  const have = new Set(entries.filter((e) => !e.deleted_at && e.kind === 'credit').map((e) => e.entry_date));
  const out: IsoDate[] = [];
  for (let i = days; i >= 1; i--) {
    const d = addDaysIso(today, -i);
    if (d >= acc.opening_date && !have.has(d)) out.push(d);
  }
  return out;
}
