import { IsoDate, LendingRecord, Paise } from '../models/domain';
import { addMonthsIso, diffDays, maxIso } from './day-math';
import { ledger, LedgerPayment, LedgerRate, LedgerRecord, LedgerRow, LedgerState, LendingStatus, LendingSummary, periodsFrom, rateOn, summarise } from './lending';

/**
 * Interest the way people settle it: by finished months only.
 *
 * Every amount given (the first one, and each "lend more") counts its own months from its own
 * date: ₹1,00,000 given on 27 Apr completes a month on 27 May, 27 Jun, and so on. A month is
 * counted when it is finished, on what is still outstanding of that amount, at the rate in force
 * when the month began. So principal repaid during a month is not charged for that month, and a
 * new rate counts from each amount's next month. Repayments reduce the oldest amount first.
 * A month's interest is a whole rupee (EMI loans keep paise, to match their plan).
 *
 * The days since the last finished month are worked out only to be shown on their own, and to be
 * charged when someone chooses a full settlement. Payments settle the oldest interest first.
 *
 * Compound interest is the exception: unpaid interest joins the principal there, so its months
 * are read from the day-by-day ledger.
 */
export interface InterestSplit {
  /** Pending for finished months. */
  months: Paise;
  /** Finished months that still have interest pending. */
  monthCount: number;
  /** Pending for the days since the last finished month. */
  days: Paise;
  /** Days in the running month, and its first day; null when the amounts given run on different dates. */
  dayCount: number | null;
  daysFrom: IsoDate | null;
}

export interface InterestMonth {
  from: IsoDate;
  to: IsoDate;
  /** The amounts this month's interest is on, together; null for compound interest. */
  on: Paise | null;
  interest: Paise;
  pending: Paise;
}

export interface InterestDetail extends InterestSplit {
  /** The loan's months, latest first: all amounts together, each once its own month is finished. */
  list: InterestMonth[];
  /** Interest of all finished months, before payments. */
  accrued: Paise;
  /** Interest of the running month so far, before payments. */
  daysInterest: Paise;
}

const RUPEE = 100;
const unitOf = (rec: LedgerRecord): Paise => (rec.schedule === 'emi' ? 1 : RUPEE);
const finished = (start: IsoDate, asOf: IsoDate) => Math.floor(periodsFrom(start, asOf, 'monthly') + 1e-9);

/** Interest on `amount` for the month `from`–`to`, or for its first `days` days. */
function monthInterest(rec: LedgerRecord, amount: Paise, rate_bps: number, from: IsoDate, to: IsoDate, days?: number): Paise {
  const length = diffDays(from, to);
  const periods = rec.frequency === 'daily' ? length : rec.frequency === 'yearly' ? 1 / 12 : 1;
  const unit = unitOf(rec);
  return Math.round((amount * rate_bps * periods * ((days ?? length) / length)) / 10_000 / unit) * unit;
}

/** `state` is the ledger at its own date (`state.asOf`), from the same payments and rates. */
export function interestDetail(rec: LedgerRecord, payments: readonly LedgerPayment[], rates: readonly LedgerRate[], state: LedgerState): InterestDetail {
  if (rec.method === 'compound') return compoundDetail(rec, payments, rates, state);
  const asOf = state.asOf;
  const start = rec.start_date;
  const pays = payments.filter((p) => p.paid_on <= asOf);
  const given = [
    { from: start, amount: rec.principal },
    ...pays.filter((p) => p.kind === 'disbursement').map((p) => ({ from: maxIso(p.paid_on, start), amount: p.amount })).sort((a, b) => a.from.localeCompare(b.from)),
  ];
  const repaid = (upTo: (d: IsoDate) => boolean) => pays.reduce((t, p) => t + (p.kind === 'payment' && upTo(p.paid_on) ? p.principal_part : 0), 0);
  /** What interest counts on for the i-th amount, after `paid` of principal came back. */
  const left = (i: number, paid: Paise, on: IsoDate) => {
    if (rec.method === 'flat') return given.reduce((t, g) => t + (g.from <= on ? g.amount : 0), 0) > paid ? given[i].amount : 0;
    const older = given.slice(0, i).reduce((t, g) => t + g.amount, 0);
    return Math.max(0, given[i].amount - Math.max(0, paid - older));
  };

  /** `month` is the loan's own month in which this amount's month began. */
  const months: { i: number; month: number; to: IsoDate; on: Paise; interest: Paise; pending: Paise }[] = [];
  const running: { from: IsoDate; days: number }[] = [];
  let daysInterest = 0;
  given.forEach((g, i) => {
    const n = finished(g.from, asOf);
    const first = finished(start, g.from);
    for (let k = 1; k <= n; k++) {
      const from = addMonthsIso(g.from, k - 1);
      const to = addMonthsIso(g.from, k);
      // A repayment on the month's last day comes after that month.
      const on = left(i, repaid((d) => d < to), to);
      if (on > 0) months.push({ i, month: first + k - 1, to, on, interest: monthInterest(rec, on, rateOn(rec.rate_bps, rates, from), from, to), pending: 0 });
    }
    const on = left(i, repaid(() => true), asOf);
    if (on <= 0) return;
    const from = addMonthsIso(g.from, n);
    const days = Math.max(0, diffDays(from, asOf));
    running.push({ from, days });
    daysInterest += monthInterest(rec, on, rateOn(rec.rate_bps, rates, from), from, addMonthsIso(g.from, n + 1), days);
  });

  months.sort((a, b) => a.to.localeCompare(b.to) || a.i - b.i);
  const accrued = months.reduce((t, m) => t + m.interest, 0);
  let paid = state.interestReceived;
  for (const m of months) {
    m.pending = Math.max(0, m.interest - paid);
    paid = Math.max(0, paid - m.interest);
  }
  // One row for each month of the loan, with all the amounts together.
  const byMonth = new Map<number, InterestMonth>();
  for (const m of months) {
    const row = byMonth.get(m.month) ?? { from: addMonthsIso(start, m.month), to: addMonthsIso(start, m.month + 1), on: 0, interest: 0, pending: 0 };
    byMonth.set(m.month, { ...row, on: row.on! + m.on, interest: row.interest + m.interest, pending: row.pending + m.pending });
  }
  const list = [...byMonth].sort(([a], [b]) => b - a).map(([, row]) => row);
  const same = running.every((r) => r.from === running[0].from);
  return {
    months: Math.max(0, accrued - state.interestReceived),
    monthCount: list.filter((m) => m.pending > 0).length,
    days: Math.max(0, daysInterest - paid),
    dayCount: same ? (running[0]?.days ?? 0) : null,
    daysFrom: same ? (running[0]?.from ?? null) : null,
    list,
    accrued,
    daysInterest,
  };
}

/** Compound interest: the ledger's own interest, cut at the end of each month from the start date. */
function compoundDetail(rec: LedgerRecord, payments: readonly LedgerPayment[], rates: readonly LedgerRate[], state: LedgerState): InterestDetail {
  const asOf = state.asOf;
  const n = finished(rec.start_date, asOf);
  // Interest already paid, or added to the principal.
  const settled = state.interestAccrued - state.interestPending;
  const list: InterestMonth[] = [];
  let before = 0;
  for (let i = 1; i <= n; i++) {
    const to = addMonthsIso(rec.start_date, i);
    const accrued = ledger(rec, payments, rates, to).interestAccrued;
    const interest = accrued - before;
    list.push({ from: addMonthsIso(rec.start_date, i - 1), to, on: null, interest, pending: Math.min(interest, Math.max(0, accrued - settled)) });
    before = accrued;
  }
  const daysInterest = state.interestAccrued - before;
  const days = Math.min(daysInterest, state.interestPending);
  const daysFrom = addMonthsIso(rec.start_date, n);
  return {
    months: state.interestPending - days, monthCount: list.filter((m) => m.pending > 0).length, days, dayCount: Math.max(0, diffDays(daysFrom, asOf)), daysFrom,
    list: list.reverse(), accrued: before, daysInterest,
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
  const compound = rec.method === 'compound';
  const raw = summarise(rec, pays, changes, today);
  const at = (d: IsoDate) => {
    const s = ledger(rec, pays, changes, d);
    return { s, int: interestDetail(rec, pays, changes, s) };
  };
  const s = raw.state;
  const int = interestDetail(rec, pays, changes, s);
  const totalDue = s.principalOutstanding + int.months;

  const onDate = new Map<IsoDate, InterestDetail>();
  const detailOn = (d: IsoDate) => {
    if (!onDate.has(d)) onDate.set(d, at(d).int);
    return onDate.get(d)!;
  };
  let received = 0;
  const rows = s.rows.map((r) => {
    const then = detailOn(r.date);
    const before = received;
    received += r.interest;
    return compound
      ? { ...r, interestDueBefore: Math.max(0, r.interestDueBefore - then.daysInterest), interestPendingAfter: Math.max(0, r.interestPendingAfter - then.daysInterest) }
      : { ...r, interestDueBefore: Math.max(0, then.accrued - before), interestPendingAfter: Math.max(0, then.accrued - received) };
  });
  // Days paid with a full settlement are interest of the loan, not an advance on a next month.
  const over = compound ? s.interestAdvance + int.daysInterest - int.days : Math.max(0, s.interestReceived - int.accrued);
  const extraIsFinal = !compound && s.principalOutstanding <= 0;
  const state: LedgerState = {
    ...s,
    interestAccrued: int.accrued + (extraIsFinal ? over : 0),
    interestPending: int.months,
    interestAdvance: extraIsFinal ? 0 : over,
    totalDue,
    rows,
  };

  const end = at(rec.due_date && rec.due_date > today ? rec.due_date : today);
  const expectedInterest = Math.max(end.int.accrued, extraIsFinal ? state.interestAccrued : 0);
  if (rec.closed_on || totalDue <= 0) return { int, sum: { state, status: 'settled', nextDue: null, nextAmount: 0, overdueAmount: 0, expectedInterest } };

  const totalAt = (d: IsoDate) => {
    const x = at(d);
    return x.s.principalOutstanding + x.int.months;
  };
  let nextDue: IsoDate | null = null;
  let nextAmount = 0;
  let overdueAmount = 0;
  if (rec.schedule === 'emi') {
    // The instalments decide; a leftover balance after the last one is what finished months owe.
    ({ nextDue, nextAmount, overdueAmount } = raw);
    if (nextAmount === s.totalDue) nextAmount = totalDue;
  } else if (rec.due_date && rec.due_date < today) {
    overdueAmount = totalDue;
  } else if (rec.schedule === 'monthly_interest') {
    // Interest falls due on the start day of every month; principal on the due date.
    const n = finished(rec.start_date, today);
    if (n > 0) overdueAmount = Math.max(0, at(addMonthsIso(rec.start_date, n)).int.accrued - s.interestReceived);
    const next = addMonthsIso(rec.start_date, n + 1);
    if (rec.due_date === today) overdueAmount = totalDue;
    else if (rec.due_date && next >= rec.due_date) [nextDue, nextAmount] = [rec.due_date, totalAt(rec.due_date)];
    else [nextDue, nextAmount] = [next, Math.max(0, at(next).int.accrued - s.interestReceived)];
  } else if (rec.due_date) {
    [nextDue, nextAmount] = [rec.due_date, totalAt(rec.due_date)];
  }
  const status: LendingStatus = overdueAmount > 0 ? 'overdue' : nextDue && diffDays(today, nextDue) <= 7 ? 'due_soon' : 'active';
  return { int, sum: { state, status, nextDue, nextAmount, overdueAmount, expectedInterest } };
}

export interface MoneyEntry {
  /** The payment to open; missing for the first amount, which belongs to the record itself. */
  id?: string;
  date: IsoDate;
  /** The part of the payment that belongs to this group. */
  amount: Paise;
  /** The whole payment, when only a part of it is in this group. */
  partOf: Paise | null;
  /** Interest due (interest group) or principal outstanding (the others) right after it. */
  after: Paise;
}

export interface MoneyGroup {
  key: 'interest' | 'principal' | 'given';
  total: Paise;
  /** Latest first. */
  rows: MoneyEntry[];
}

/** Interest, principal and the money given, apart. A payment of both is in both, with its own part in each. */
export function moneyGroups(rec: Pick<LendingRecord, 'principal' | 'start_date'>, rows: readonly LedgerRow[]): MoneyGroup[] {
  const pays = rows.filter((r) => r.kind === 'payment');
  const entry = (r: LedgerRow, amount: Paise, after: Paise): MoneyEntry => ({ id: r.id, date: r.date, amount, partOf: amount === r.amount ? null : r.amount, after });
  const group = (key: MoneyGroup['key'], list: MoneyEntry[]): MoneyGroup => ({ key, total: list.reduce((t, e) => t + e.amount, 0), rows: list.reverse() });
  return [
    group('given', [{ date: rec.start_date, amount: rec.principal, partOf: null, after: rec.principal }, ...rows.filter((r) => r.kind === 'disbursement').map((r) => entry(r, r.amount, r.principalAfter))]),
    group('principal', pays.filter((r) => r.principal).map((r) => entry(r, r.principal, r.principalAfter))),
    group('interest', pays.filter((r) => r.interest).map((r) => entry(r, r.interest, r.interestPendingAfter))),
  ];
}

/** Adds up several records (a person, or the whole Lent tab). */
export function sumInterest(items: readonly Pick<InterestSplit, 'months' | 'days'>[]): { months: Paise; days: Paise } {
  return items.reduce((s, i) => ({ months: s.months + i.months, days: s.days + i.days }), { months: 0, days: 0 });
}

export const countText = (n: number, unit: 'month' | 'day') => `${n} ${unit}${n === 1 ? '' : 's'}`;
