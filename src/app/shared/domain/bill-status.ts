import { Bill, BillPayment, BillRecurrence, BillStatus, IsoDate, Paise } from '../models/domain';
import { addMonths, daysBetween, fromIsoDate, toIsoDate } from './dates';

export const DUE_SOON_DAYS = 3;

export interface BillView {
  bill: Bill;
  status: BillStatus;
  paidAmount: Paise;
  daysToDue: number;
}

/**
 * Derives a bill's payment status.
 *
 * Only *confirmed* payments count. A suggested or AI-matched payment that the user
 * has not confirmed makes the bill `unconfirmed`, never `paid`.
 */
export function computeBillStatus(bill: Bill, payments: readonly BillPayment[], today: Date = new Date()): BillView {
  const mine = payments.filter((p) => p.bill_id === bill.id && !p.deleted_at);
  const confirmed = mine.filter((p) => p.confirmed);
  const paidAmount = confirmed.reduce((s, p) => s + p.paid_amount, 0);
  const daysToDue = daysBetween(today, fromIsoDate(bill.due_date));

  let status: BillStatus;
  if (bill.cancelled_at) return { bill, status: 'cancelled', paidAmount, daysToDue };
  // A bill saved without an amount counts as paid once any payment is recorded.
  if (paidAmount > 0 && paidAmount >= bill.expected_amount) status = 'paid';
  else if (paidAmount > 0) status = 'partially_paid';
  else if (mine.some((p) => !p.confirmed)) status = 'unconfirmed';
  else if (daysToDue < 0) status = 'overdue';
  else if (daysToDue <= DUE_SOON_DAYS) status = 'due_soon';
  else status = 'upcoming';

  return { bill, status, paidAmount, daysToDue };
}

export function isOpen(status: BillStatus): boolean {
  return status !== 'paid' && status !== 'cancelled';
}

/** Next due date for a recurring bill, or null when the bill does not repeat. */
export function nextDueDate(due: IsoDate, recurrence: BillRecurrence): IsoDate | null {
  const step: Record<BillRecurrence, number> = { monthly: 1, bimonthly: 2, quarterly: 3, yearly: 12, none: 0 };
  if (step[recurrence] === 0) return null;
  return toIsoDate(addMonths(fromIsoDate(due), step[recurrence]));
}

export const BILL_STATUS_LABEL: Record<BillStatus, string> = {
  upcoming: 'Upcoming',
  due_soon: 'Due soon',
  overdue: 'Overdue',
  paid: 'Paid',
  partially_paid: 'Partially paid',
  unconfirmed: 'Needs confirmation',
  cancelled: 'Cancelled',
};
