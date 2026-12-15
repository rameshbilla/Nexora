import { InterestFrequency, InterestMethod, IsoDate, LendingKind, LendingPayment, LendingRateChange, LendingRecord, LendingSchedule, Paise, PayMode } from '../models/domain';
import { addMonthsIso, dayNo, diffDays, fromDayNo, maxIso, monthsBetween } from './day-math';

/**
 * Lending & borrowing calculations (pure, no I/O).
 *
 * Rates are per the record's period: 2% a month = 200 bps with frequency 'monthly'.
 * - simple:   interest on the outstanding principal, never compounded.
 * - reducing: the same accrual as simple (on the reducing balance), repaid by equal EMIs.
 * - flat:     interest on the full amount given, for as long as any principal is outstanding.
 * - compound: unpaid interest is added to the principal at the end of every period.
 * Periods are counted from the start date: a monthly rate accrues by calendar month (15 Jan →
 * 15 Feb is exactly one month), with part-months pro rata by days; yearly likewise by year.
 *
 * Payments keep principal and interest apart. Interest paid first settles pending interest
 * (more than pending is kept as interest paid in advance). A rate change applies from its
 * effective date only, so interest already accrued before it never changes. Extra principal
 * given later ('disbursement') starts accruing from its own date.
 */

export const METHOD_LABEL: Record<InterestMethod, string> = {
  simple: 'Simple interest',
  compound: 'Compound interest',
  flat: 'Flat interest',
  reducing: 'Reducing balance',
};
export const FREQUENCY_LABEL: Record<InterestFrequency, string> = { daily: 'per day', monthly: 'per month', yearly: 'per year' };
export const SCHEDULE_LABEL: Record<LendingSchedule, string> = {
  one_time: 'All at once on the due date',
  monthly_interest: 'Interest every month, principal at the end',
  emi: 'Equal monthly instalments (EMI)',
};
export const PAY_MODE_LABEL: Record<PayMode, string> = { cash: 'Cash', bank: 'Bank', upi: 'UPI', other: 'Other' };

export type LedgerRecord = Pick<LendingRecord, 'principal' | 'rate_bps' | 'method' | 'frequency' | 'start_date' | 'due_date' | 'schedule' | 'tenure_months'>;
export type LedgerPayment = Pick<LendingPayment, 'kind' | 'paid_on' | 'amount' | 'principal_part' | 'interest_part'> & { id?: string; created_at?: string };
export type LedgerRate = Pick<LendingRateChange, 'effective_date' | 'rate_bps'>;

export interface LedgerRow {
  id?: string;
  date: IsoDate;
  kind: 'payment' | 'disbursement';
  amount: Paise;
  principal: Paise;
  interest: Paise;
  /** Interest that had accrued and was unpaid just before this entry. */
  interestDueBefore: Paise;
  principalAfter: Paise;
  interestPendingAfter: Paise;
}

export interface LedgerState {
  asOf: IsoDate;
  /** Principal given in total (first amount + any later amounts). */
  disbursed: Paise;
  principalReceived: Paise;
  /** Outstanding principal (with compound interest that was added to it). */
  principalOutstanding: Paise;
  /** Interest accrued from the start to `asOf`. */
  interestAccrued: Paise;
  interestReceived: Paise;
  /** Accrued and not yet paid (never negative). */
  interestPending: Paise;
  /** Interest paid beyond what had accrued (used up as interest accrues). */
  interestAdvance: Paise;
  /** Interest added to the principal (compound only). */
  capitalised: Paise;
  totalDue: Paise;
  rate_bps: number;
  rows: LedgerRow[];
}

const r2 = (x: number) => Math.round(x);

/** Elapsed periods from `start` to `d` for a frequency (fractional, additive over the timeline). */
export function periodsFrom(start: IsoDate, d: IsoDate, f: InterestFrequency): number {
  if (dayNo(d) <= dayNo(start)) return 0;
  if (f === 'daily') return diffDays(start, d);
  const months = monthsBetween(start, d);
  return f === 'monthly' ? months : yearsFrom(start, d);
}

function yearsFrom(start: IsoDate, d: IsoDate): number {
  let whole = Number(d.slice(0, 4)) - Number(start.slice(0, 4));
  if (dayNo(addMonthsIso(start, whole * 12)) > dayNo(d)) whole--;
  const from = addMonthsIso(start, whole * 12);
  const to = addMonthsIso(start, (whole + 1) * 12);
  return whole + diffDays(from, d) / diffDays(from, to);
}

/** Period boundary k (k ≥ 1) from the start: where compound interest is added to principal. */
function boundary(start: IsoDate, k: number, f: InterestFrequency): IsoDate {
  if (f === 'daily') return fromDayNo(dayNo(start) + k);
  return addMonthsIso(start, f === 'monthly' ? k : k * 12, Number(start.slice(8, 10)));
}

/** Rate in force on a day (changes apply from their effective date). */
export function rateOn(base: number, changes: readonly LedgerRate[], d: IsoDate): number {
  let rate = base;
  for (const c of [...changes].sort((a, b) => a.effective_date.localeCompare(b.effective_date))) if (c.effective_date <= d) rate = c.rate_bps;
  return rate;
}

/**
 * Walks the record from its start to `asOf`: accrues interest between events (payments, extra
 * principal, rate changes, compounding dates) and applies each payment.
 */
export function ledger(rec: LedgerRecord, payments: readonly LedgerPayment[], rates: readonly LedgerRate[], asOf: IsoDate): LedgerState {
  const f = rec.frequency;
  const start = rec.start_date;
  const end = maxIso(asOf, start);
  const pays = [...payments]
    .filter((p) => p.paid_on <= end)
    .sort((a, b) => a.paid_on.localeCompare(b.paid_on) || (a.kind === b.kind ? (a.created_at ?? '').localeCompare(b.created_at ?? '') : a.kind === 'disbursement' ? -1 : 1));
  const changes = [...rates].filter((c) => c.effective_date > start).sort((a, b) => a.effective_date.localeCompare(b.effective_date));

  // Event dates in order (accrual is split at each).
  const dates = new Set<string>([end]);
  for (const p of pays) dates.add(maxIso(p.paid_on, start));
  for (const c of changes) if (c.effective_date <= end) dates.add(c.effective_date);
  if (rec.method === 'compound') {
    for (let k = 1; ; k++) {
      const b = boundary(start, k, f);
      if (b > end) break;
      dates.add(b);
    }
  }
  const timeline = [...dates].sort();

  let P = rec.principal; // outstanding principal (incl. capitalised interest)
  let disbursed = rec.principal;
  let I = 0; // accrued unpaid interest (negative = paid in advance)
  let accrued = 0;
  let received = 0;
  let principalReceived = 0;
  let capitalised = 0;
  let rate = rateOn(rec.rate_bps, rates, start);
  let atPeriods = 0;
  let pi = 0;
  const rows: LedgerRow[] = [];

  for (const d of timeline) {
    // 1. Accrue from `at` to `d` at the rate in force.
    const toPeriods = periodsFrom(start, d, f);
    const span = toPeriods - atPeriods;
    if (span > 0) {
      const base = rec.method === 'flat' ? (P > 0.5 ? disbursed : 0) : Math.max(0, P);
      const add = (base * rate * span) / 10_000;
      I += add;
      accrued += add;
    }
    atPeriods = toPeriods;
    // 2. Rate change effective today applies from today on.
    rate = rateOn(rec.rate_bps, rates, d);
    // 3. Payments on this day (a payment on the period end is in time: it settles that interest).
    while (pi < pays.length && maxIso(pays[pi].paid_on, start) === d) {
      const p = pays[pi++];
      const dueBefore = Math.max(0, I);
      if (p.kind === 'disbursement') {
        P += p.amount;
        disbursed += p.amount;
      } else {
        I -= p.interest_part;
        received += p.interest_part;
        P -= p.principal_part;
        principalReceived += p.principal_part;
      }
      rows.push({
        id: p.id,
        date: p.paid_on,
        kind: p.kind,
        amount: p.amount,
        principal: p.principal_part,
        interest: p.interest_part,
        interestDueBefore: r2(dueBefore),
        principalAfter: r2(Math.max(0, P)),
        interestPendingAfter: r2(Math.max(0, I)),
      });
    }
    // 4. Compound: interest still unpaid at a period end joins the principal.
    if (rec.method === 'compound' && d !== start && isBoundary(start, d, f) && I > 0) {
      P += I;
      capitalised += I;
      I = 0;
    }
  }

  const principalOutstanding = r2(Math.max(0, P));
  const interestPending = r2(Math.max(0, I));
  return {
    asOf: end,
    disbursed,
    principalReceived,
    principalOutstanding,
    interestAccrued: r2(accrued),
    interestReceived: received,
    interestPending,
    interestAdvance: r2(Math.max(0, -I)),
    capitalised: r2(capitalised),
    totalDue: principalOutstanding + interestPending,
    rate_bps: rate,
    rows,
  };
}

function isBoundary(start: IsoDate, d: IsoDate, f: InterestFrequency): boolean {
  if (f === 'daily') return true;
  const p = periodsFrom(start, d, f);
  return Math.abs(p - Math.round(p)) < 1e-9;
}

/**
 * How a new payment on `date` would usually be split: pending interest first, the rest to
 * principal (never more principal than is outstanding).
 */
export function suggestSplit(state: LedgerState, amount: Paise): { interest: Paise; principal: Paise; excess: Paise } {
  const interest = Math.min(amount, state.interestPending);
  const principal = Math.min(amount - interest, state.principalOutstanding);
  return { interest, principal, excess: amount - interest - principal };
}

// ---------------------------------------------------------------- EMI schedule

export interface EmiRow {
  no: number;
  due: IsoDate;
  emi: Paise;
  interest: Paise;
  principal: Paise;
  balance: Paise;
}

/** Monthly rate (fraction) for a rate given per day / month / year. */
export function monthlyRate(rate_bps: number, f: InterestFrequency): number {
  const r = rate_bps / 10_000;
  return f === 'monthly' ? r : f === 'yearly' ? r / 12 : (r * 365) / 12;
}

/** Equal monthly instalment for `principal` over `n` months. */
export function emiAmount(principal: Paise, rate_bps: number, f: InterestFrequency, n: number, method: InterestMethod): Paise {
  const r = monthlyRate(rate_bps, f);
  if (n <= 0) return principal;
  if (method === 'flat') return Math.round((principal + principal * r * n) / n);
  if (r === 0) return Math.round(principal / n);
  const k = Math.pow(1 + r, n);
  return Math.round((principal * r * k) / (k - 1));
}

/** The planned EMI schedule (first instalment one month after the start). */
export function emiSchedule(rec: LedgerRecord): EmiRow[] {
  const n = rec.tenure_months ?? 0;
  if (rec.schedule !== 'emi' || n <= 0) return [];
  const emi = emiAmount(rec.principal, rec.rate_bps, rec.frequency, n, rec.method);
  const r = monthlyRate(rec.rate_bps, rec.frequency);
  const rows: EmiRow[] = [];
  let bal = rec.principal;
  for (let i = 1; i <= n; i++) {
    const interest = Math.round(rec.method === 'flat' ? rec.principal * r : bal * r);
    let principal = emi - interest;
    let pay = emi;
    if (i === n || principal > bal) {
      principal = bal;
      pay = principal + interest;
    }
    bal -= principal;
    rows.push({ no: i, due: addMonthsIso(rec.start_date, i), emi: pay, interest, principal, balance: Math.max(0, bal) });
  }
  return rows;
}

// ---------------------------------------------------------------- status & dues

export type LendingStatus = 'settled' | 'overdue' | 'due_soon' | 'active';

export interface LendingSummary {
  state: LedgerState;
  status: LendingStatus;
  /** Next date something is due, and how much. */
  nextDue: IsoDate | null;
  nextAmount: Paise;
  /** Amount past its due date right now. */
  overdueAmount: Paise;
  /** Interest expected by the due date if nothing more is paid (accrued so far for open-ended loans). */
  expectedInterest: Paise;
}

/** Everything a list or dashboard shows for one record as of `today`. */
export function summarise(rec: LendingRecord, payments: readonly LedgerPayment[], rates: readonly LedgerRate[], today: IsoDate): LendingSummary {
  const live = payments.filter((p) => !(p as { deleted_at?: string | null }).deleted_at);
  const liveRates = rates.filter((p) => !(p as { deleted_at?: string | null }).deleted_at);
  const state = ledger(rec, live, liveRates, today);
  const expectedAt = rec.due_date && rec.due_date > today ? rec.due_date : today;
  const expectedInterest = ledger(rec, live, liveRates, expectedAt).interestAccrued;
  const settled = !!rec.closed_on || (state.principalOutstanding <= 0 && state.interestPending <= 0);
  let nextDue: IsoDate | null = null;
  let nextAmount = 0;
  let overdueAmount = 0;

  if (!settled) {
    if (rec.schedule === 'emi') {
      const paid = live.filter((p) => p.kind === 'payment').reduce((s, p) => s + p.amount, 0);
      let cum = 0;
      for (const row of emiSchedule(rec)) {
        cum += row.emi;
        if (row.due <= today && cum > paid) overdueAmount = cum - paid;
        if (row.due > today && cum > paid && !nextDue) {
          nextDue = row.due;
          nextAmount = Math.min(row.emi, cum - paid);
        }
      }
      if (!nextDue && overdueAmount === 0 && state.totalDue > 0) {
        nextDue = rec.due_date ?? today;
        nextAmount = state.totalDue;
      }
    } else if (rec.schedule === 'monthly_interest') {
      // Interest falls due every month on the start day; principal on the due date.
      const months = Math.floor(periodsFrom(rec.start_date, today, 'monthly') + 1e-9);
      const lastDue = months > 0 ? addMonthsIso(rec.start_date, months) : null;
      if (lastDue) {
        const dueThen = ledger(rec, live.filter((p) => p.paid_on <= lastDue), liveRates, lastDue).interestAccrued;
        overdueAmount = Math.max(0, dueThen - state.interestReceived);
      }
      const next = addMonthsIso(rec.start_date, months + 1);
      const principalDue = rec.due_date && rec.due_date <= today;
      if (principalDue) overdueAmount += state.principalOutstanding;
      if (rec.due_date && next >= rec.due_date && !principalDue) {
        nextDue = rec.due_date;
        nextAmount = ledger(rec, live, liveRates, rec.due_date).totalDue;
      } else if (!principalDue) {
        nextDue = next;
        nextAmount = Math.max(0, ledger(rec, live, liveRates, next).interestAccrued - state.interestReceived);
      }
    } else if (rec.due_date) {
      if (rec.due_date < today) overdueAmount = state.totalDue;
      else {
        nextDue = rec.due_date;
        nextAmount = ledger(rec, live, liveRates, rec.due_date).totalDue;
      }
    }
  }

  const soon = nextDue !== null && diffDays(today, nextDue) <= 7;
  const status: LendingStatus = settled ? 'settled' : overdueAmount > 0 ? 'overdue' : soon ? 'due_soon' : 'active';
  return { state, status, nextDue, nextAmount, overdueAmount, expectedInterest };
}

// ---------------------------------------------------------------- people & totals

export interface PersonReport {
  key: string;
  name: string;
  kind: LendingKind;
  mobile: string | null;
  records: number;
  given: Paise;
  principalReceived: Paise;
  interestReceived: Paise;
  principalOutstanding: Paise;
  interestPending: Paise;
  overdue: Paise;
}

export const personKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

export function personReports(items: readonly { rec: LendingRecord; sum: LendingSummary }[]): PersonReport[] {
  const map = new Map<string, PersonReport>();
  for (const { rec, sum } of items) {
    const key = `${rec.kind}:${personKey(rec.person_name)}`;
    const p = map.get(key) ?? {
      key,
      name: rec.person_name.trim(),
      kind: rec.kind,
      mobile: rec.mobile,
      records: 0,
      given: 0,
      principalReceived: 0,
      interestReceived: 0,
      principalOutstanding: 0,
      interestPending: 0,
      overdue: 0,
    };
    p.records++;
    p.mobile = p.mobile ?? rec.mobile;
    p.given += sum.state.disbursed;
    p.principalReceived += sum.state.principalReceived;
    p.interestReceived += sum.state.interestReceived;
    p.principalOutstanding += sum.state.principalOutstanding;
    p.interestPending += sum.state.interestPending;
    p.overdue += sum.overdueAmount;
    map.set(key, p);
  }
  return [...map.values()].sort((a, b) => b.principalOutstanding + b.interestPending - (a.principalOutstanding + a.interestPending) || a.name.localeCompare(b.name));
}

export interface LendingTotals {
  given: Paise;
  principalOutstanding: Paise;
  interestExpected: Paise;
  interestReceived: Paise;
  pending: Paise;
  overdue: Paise;
  overdueCount: number;
  open: number;
}

export function lendingTotals(items: readonly { rec: LendingRecord; sum: LendingSummary }[], kind: LendingKind): LendingTotals {
  const t: LendingTotals = { given: 0, principalOutstanding: 0, interestExpected: 0, interestReceived: 0, pending: 0, overdue: 0, overdueCount: 0, open: 0 };
  for (const { rec, sum } of items) {
    if (rec.kind !== kind) continue;
    t.given += sum.state.disbursed;
    t.principalOutstanding += sum.state.principalOutstanding;
    t.interestExpected += sum.expectedInterest;
    t.interestReceived += sum.state.interestReceived;
    t.pending += sum.state.totalDue;
    t.overdue += sum.overdueAmount;
    if (sum.status === 'overdue') t.overdueCount++;
    if (sum.status !== 'settled') t.open++;
  }
  return t;
}

// ---------------------------------------------------------------- validation

export interface LendingDraft {
  person_name: string;
  mobile: string;
  principal: Paise | null;
  rate_bps: number | null;
  start_date: IsoDate;
  due_date: IsoDate | null;
  schedule: LendingSchedule;
  tenure_months: number | null;
}

export function lendingError(d: LendingDraft): string | null {
  if (!d.person_name.trim()) return 'Enter the person’s name.';
  if (d.person_name.trim().length > 80) return 'Name is too long (80 characters at most).';
  if (d.mobile.trim() && !/^\+?[0-9]{6,15}$/.test(d.mobile.replace(/[\s-]/g, ''))) return 'Enter a valid mobile number (digits only).';
  if (!d.principal || d.principal <= 0) return 'Enter the amount.';
  if (d.rate_bps === null || d.rate_bps < 0 || d.rate_bps > 100_000) return 'Enter an interest rate between 0 and 1000%.';
  if (!d.start_date) return 'Enter the date.';
  if (d.due_date && d.due_date < d.start_date) return 'The repayment date must be on or after the start date.';
  if (d.schedule === 'emi' && (!d.tenure_months || d.tenure_months < 1 || d.tenure_months > 600)) return 'Enter the number of monthly instalments (1–600).';
  return null;
}

export interface PaymentDraft {
  paid_on: IsoDate;
  amount: Paise | null;
  principal: Paise | null;
  interest: Paise | null;
}

/** Checks a payment against the balances on its date. */
export function paymentError(d: PaymentDraft, state: LedgerState, startDate: IsoDate, today: IsoDate): string | null {
  if (!d.paid_on) return 'Enter the payment date.';
  if (d.paid_on < startDate) return 'The payment date is before the loan started.';
  if (d.paid_on > today) return 'The payment date cannot be in the future.';
  if (!d.amount || d.amount <= 0) return 'Enter the amount received.';
  const p = d.principal ?? 0;
  const i = d.interest ?? 0;
  if (p < 0 || i < 0) return 'Amounts cannot be negative.';
  if (p + i !== d.amount) return 'Principal + interest must equal the amount.';
  if (p > state.principalOutstanding) return `Only ${(state.principalOutstanding / 100).toLocaleString('en-IN')} of principal is outstanding on that date.`;
  return null;
}

/** "2% per month" */
export function rateLabel(rate_bps: number, f: InterestFrequency): string {
  return `${(rate_bps / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}% ${FREQUENCY_LABEL[f]}`;
}
