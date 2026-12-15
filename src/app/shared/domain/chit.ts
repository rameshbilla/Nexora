import { ChitFund, ChitInstallment, IsoDate, Paise } from '../models/domain';
import { addMonthsIso, dateInMonth, diffDays } from './day-math';

/**
 * Chit fund schedule and totals (pure). Instalment k (1…months) is due on `due_day` of the k-th
 * month counted from the start month. A recorded month (`chit_installments`) can lower what was
 * due by the auction dividend and holds what was paid; months without a row are due in full.
 */

export type InstallmentStatus = 'paid' | 'partial' | 'overdue' | 'due_soon' | 'upcoming';

export const INSTALLMENT_STATUS_LABEL: Record<InstallmentStatus, string> = {
  paid: 'Paid',
  partial: 'Part paid',
  overdue: 'Overdue',
  due_soon: 'Due soon',
  upcoming: 'Pending',
};

export interface ScheduleRow {
  month: number;
  due: IsoDate;
  amountDue: Paise;
  dividend: Paise;
  paid: Paise;
  paidOn: IsoDate | null;
  status: InstallmentStatus;
  record: ChitInstallment | null;
}

type ChitPlan = Pick<ChitFund, 'months' | 'installment' | 'start_date' | 'due_day'>;

/** Due date of instalment `month` (1-based). */
export function dueDateOf(chit: ChitPlan, month: number): IsoDate {
  const ym = addMonthsIso(`${chit.start_date.slice(0, 7)}-01`, month - 1).slice(0, 7);
  return dateInMonth(ym, chit.due_day);
}

/** Last instalment's due date (a sensible default end date). */
export function defaultEndDate(chit: ChitPlan): IsoDate {
  return dueDateOf(chit, chit.months);
}

export function chitSchedule(chit: ChitPlan & { id?: string }, rows: readonly ChitInstallment[], today: IsoDate): ScheduleRow[] {
  const byMonth = new Map(rows.filter((r) => !r.deleted_at && (!chit.id || r.chit_id === chit.id)).map((r) => [r.month_no, r]));
  const out: ScheduleRow[] = [];
  for (let m = 1; m <= chit.months; m++) {
    const rec = byMonth.get(m) ?? null;
    const due = rec?.due_date ?? dueDateOf(chit, m);
    const amountDue = rec ? rec.amount_due : chit.installment;
    const paid = rec?.paid_amount ?? 0;
    const status: InstallmentStatus =
      paid > 0 && paid >= amountDue ? 'paid' : paid > 0 ? 'partial' : amountDue === 0 ? 'paid' : due < today ? 'overdue' : diffDays(today, due) <= 7 ? 'due_soon' : 'upcoming';
    out.push({ month: m, due, amountDue, dividend: rec?.dividend ?? 0, paid, paidOn: rec?.paid_on ?? null, status: status === 'partial' && due < today ? 'overdue' : status, record: rec });
  }
  return out;
}

export interface ChitSummary {
  paidCount: number;
  pendingCount: number;
  overdueCount: number;
  overdueAmount: Paise;
  totalPaid: Paise;
  totalDividend: Paise;
  /** Still to pay (unpaid parts of every month). */
  remaining: Paise;
  next: ScheduleRow | null;
  completed: boolean;
  /** Payout received minus everything paid in (positive = gained). Null before the payout. */
  net: Paise | null;
  progress: number;
}

export function chitSummary(chit: ChitFund, rows: readonly ChitInstallment[], today: IsoDate): ChitSummary {
  const sched = chitSchedule(chit, rows, today);
  let paidCount = 0;
  let overdueCount = 0;
  let overdueAmount = 0;
  let totalPaid = 0;
  let totalDividend = 0;
  let remaining = 0;
  let next: ScheduleRow | null = null;
  for (const r of sched) {
    totalPaid += r.paid;
    totalDividend += r.dividend;
    const left = Math.max(0, r.amountDue - r.paid);
    remaining += left;
    if (r.status === 'paid') paidCount++;
    if (r.status === 'overdue') {
      overdueCount++;
      overdueAmount += left;
    }
    if (!next && left > 0 && r.status !== 'overdue') next = r;
  }
  const completed = chit.closed || paidCount === chit.months;
  return {
    paidCount,
    pendingCount: chit.months - paidCount,
    overdueCount,
    overdueAmount,
    totalPaid,
    totalDividend,
    remaining,
    next: completed ? null : next,
    completed,
    net: chit.payout_amount !== null && chit.payout_amount !== undefined ? chit.payout_amount - totalPaid : null,
    progress: chit.months ? paidCount / chit.months : 0,
  };
}

export interface ChitDashboard {
  active: number;
  completed: number;
  totalValue: Paise;
  monthlyCommitment: Paise;
  installmentsPaid: number;
  amountPaid: Paise;
  pendingInstallments: number;
  overdue: number;
  upcoming: { chit: ChitFund; row: ScheduleRow }[];
}

export function chitDashboard(chits: readonly ChitFund[], rows: readonly ChitInstallment[], today: IsoDate, horizonDays = 45): ChitDashboard {
  const d: ChitDashboard = { active: 0, completed: 0, totalValue: 0, monthlyCommitment: 0, installmentsPaid: 0, amountPaid: 0, pendingInstallments: 0, overdue: 0, upcoming: [] };
  for (const c of chits) {
    if (c.deleted_at) continue;
    const s = chitSummary(c, rows, today);
    d.installmentsPaid += s.paidCount;
    d.amountPaid += s.totalPaid;
    if (s.completed) {
      d.completed++;
      continue;
    }
    d.active++;
    d.totalValue += c.chit_value;
    d.monthlyCommitment += c.installment;
    d.pendingInstallments += s.pendingCount;
    d.overdue += s.overdueCount;
    for (const r of chitSchedule(c, rows, today)) {
      if (r.status === 'paid') continue;
      const days = diffDays(today, r.due);
      if (r.status === 'overdue' || days <= horizonDays) d.upcoming.push({ chit: c, row: r });
    }
  }
  d.upcoming.sort((a, b) => a.row.due.localeCompare(b.row.due));
  return d;
}

export interface ChitDraft {
  name: string;
  chit_value: Paise | null;
  months: number | null;
  installment: Paise | null;
  start_date: IsoDate;
  end_date: IsoDate;
  due_day: number | null;
  members: number | null;
  my_member_no: number | null;
  payout_month: number | null;
}

export function chitError(d: ChitDraft): string | null {
  if (!d.name.trim()) return 'Enter a name for the chit.';
  if (!d.chit_value || d.chit_value <= 0) return 'Enter the chit value.';
  if (!d.months || d.months < 1 || d.months > 240) return 'Enter the number of months (1–240).';
  if (!d.installment || d.installment <= 0) return 'Enter the monthly instalment.';
  if (d.installment > d.chit_value) return 'The instalment cannot be more than the chit value.';
  if (!d.start_date) return 'Enter the start date.';
  if (d.end_date && d.end_date < d.start_date) return 'The end date must be after the start date.';
  if (!d.due_day || d.due_day < 1 || d.due_day > 31) return 'Enter the due day of the month (1–31).';
  if (!d.members || d.members < 1 || d.members > 1000) return 'Enter the number of members.';
  if (d.my_member_no !== null && (d.my_member_no < 1 || d.my_member_no > d.members)) return 'Your member number must be between 1 and the number of members.';
  if (d.payout_month !== null && (d.payout_month < 1 || d.payout_month > d.months)) return 'The payout month must be within the chit’s months.';
  return null;
}

/** Checks one month's record: what was due after the dividend, and what was paid. */
export function installmentError(chit: Pick<ChitFund, 'installment'>, d: { dividend: Paise; paid: Paise; paidOn: IsoDate | null }, today: IsoDate): string | null {
  if (d.dividend < 0 || d.paid < 0) return 'Amounts cannot be negative.';
  if (d.dividend > chit.installment) return 'The dividend cannot be more than the instalment.';
  if (d.paid > 0 && !d.paidOn) return 'Enter the payment date.';
  if (d.paidOn && d.paidOn > today) return 'The payment date cannot be in the future.';
  if (d.paid > chit.installment * 2) return 'That is much more than the instalment. Check the amount.';
  return null;
}
