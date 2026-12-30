import { IsoDate, LendingRecord, Paise } from '../models/domain';
import { addMonthsIso, diffDays } from './day-math';
import { ledger, LedgerPayment, LedgerRate, LedgerRecord, LedgerState, LendingSummary, periodsFrom, summarise } from './lending';

/**
 * Pending interest, shown the way people settle it: finished months, and apart from them the days
 * of the running month. Only a different view of the ledger: the two parts always add up to its
 * pending interest. Payments settle the oldest interest first.
 */
export interface InterestSplit {
  /** Pending for finished months (counted from the start date: 15 Jan → 15 Feb). */
  months: Paise;
  /** Finished months that still have interest pending. */
  monthCount: number;
  /** Pending for the days since the last finished month. */
  days: Paise;
  dayCount: number;
  /** First day of the running month. */
  daysFrom: IsoDate;
}

export interface InterestMonth {
  from: IsoDate;
  to: IsoDate;
  interest: Paise;
  pending: Paise;
}

export interface InterestDetail extends InterestSplit {
  /** Finished months, latest first. */
  list: InterestMonth[];
  /** Interest of the running month so far, before payments. */
  daysInterest: Paise;
  /** Length of the running month. */
  daysInMonth: number;
}

const startOfMonth = (rec: LedgerRecord, n: number) => addMonthsIso(rec.start_date, n);
const finished = (rec: LedgerRecord, asOf: IsoDate) => Math.floor(periodsFrom(rec.start_date, asOf, 'monthly') + 1e-9);

/** `state` is the ledger at its own date (`state.asOf`), from the same payments and rates. */
export function interestDetail(rec: LedgerRecord, payments: readonly LedgerPayment[], rates: readonly LedgerRate[], state: LedgerState): InterestDetail {
  const asOf = state.asOf;
  const n = finished(rec, asOf);
  // Interest already paid, or added to the principal (compound).
  const settled = state.interestAccrued - state.interestPending;
  const list: InterestMonth[] = [];
  let before = 0;
  for (let i = 1; i <= n; i++) {
    const to = startOfMonth(rec, i);
    const accrued = ledger(rec, payments, rates, to).interestAccrued;
    const interest = accrued - before;
    list.push({ from: startOfMonth(rec, i - 1), to, interest, pending: Math.min(interest, Math.max(0, accrued - settled)) });
    before = accrued;
  }
  const daysInterest = state.interestAccrued - before;
  const days = Math.min(daysInterest, state.interestPending);
  const daysFrom = startOfMonth(rec, n);
  return {
    months: state.interestPending - days, monthCount: list.filter((m) => m.pending > 0).length, days, dayCount: Math.max(0, diffDays(daysFrom, asOf)), daysFrom,
    list: list.reverse(), daysInterest, daysInMonth: diffDays(daysFrom, startOfMonth(rec, n + 1)),
  };
}

/**
 * The summary the owner's screens show: interest counts once its month is finished. The days of
 * the running month are in no amount here (due, overdue, next, balances after a payment), only in
 * `int.days`, to be shown on their own. Interest paid beyond the finished months is `interestAdvance`.
 */
export function summariseByMonth(rec: LendingRecord, payments: readonly LedgerPayment[], rates: readonly LedgerRate[], today: IsoDate): { sum: LendingSummary; int: InterestDetail } {
  const kept = <T>(rows: readonly T[]) => rows.filter((p) => !(p as { deleted_at?: string | null }).deleted_at);
  const pays = kept(payments);
  const changes = kept(rates);
  const raw = summarise(rec, pays, changes, today);
  const at = (d: IsoDate) => {
    const s = ledger(rec, pays, changes, d);
    return { s, int: interestDetail(rec, pays, changes, s) };
  };
  const s = raw.state;
  const int = interestDetail(rec, pays, changes, s);
  const totalDue = s.principalOutstanding + int.months;

  const daysOn = new Map<IsoDate, Paise>();
  const withoutDays = (d: IsoDate, amount: Paise) => {
    if (!daysOn.has(d)) daysOn.set(d, at(d).int.daysInterest);
    return Math.max(0, amount - daysOn.get(d)!);
  };
  const state: LedgerState = {
    ...s,
    interestAccrued: s.interestAccrued - int.daysInterest,
    interestPending: int.months,
    interestAdvance: s.interestAdvance + int.daysInterest - int.days,
    totalDue,
    rows: s.rows.map((r) => ({ ...r, interestDueBefore: withoutDays(r.date, r.interestDueBefore), interestPendingAfter: withoutDays(r.date, r.interestPendingAfter) })),
  };

  let { nextAmount, overdueAmount, status } = raw;
  if (raw.nextDue && raw.nextDue === rec.due_date && rec.schedule !== 'emi') {
    const due = at(raw.nextDue);
    nextAmount = due.s.principalOutstanding + due.int.months;
  } else if (nextAmount === s.totalDue) nextAmount = totalDue;
  if (rec.schedule === 'one_time' && overdueAmount) overdueAmount = totalDue;
  if (status === 'overdue' && !overdueAmount) status = 'active';
  const end = at(rec.due_date && rec.due_date > today ? rec.due_date : today);
  return { int, sum: { ...raw, state, status, nextAmount, overdueAmount, expectedInterest: end.s.interestAccrued - end.int.daysInterest } };
}

/** Adds up several records (a person, or the whole Lent tab). */
export function sumInterest(items: readonly Pick<InterestSplit, 'months' | 'days'>[]): { months: Paise; days: Paise } {
  return items.reduce((s, i) => ({ months: s.months + i.months, days: s.days + i.days }), { months: 0, days: 0 });
}

export const countText = (n: number, unit: 'month' | 'day') => `${n} ${unit}${n === 1 ? '' : 's'}`;
