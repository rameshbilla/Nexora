import { ChitFund, ChitInstallment, IsoDate } from '../models/domain';
import { DueEvent } from './calendar-events';
import { chitSchedule } from './chit';
import { formatInr } from './money';

/**
 * Chit instalments on the calendar: one item per month on its due date, from the first month
 * to the last (e.g. all 30 months of a 30-month chit). Paid months show as paid on their due
 * date; unpaid ones as overdue, due today or upcoming with what is still to pay. A closed chit
 * keeps its paid history but shows nothing more to pay. The payout shows on the day it was
 * received. Nothing is stored: the items are worked out from the chit each time.
 */
/** "Office" → "Office chit"; a name that already says chit is kept as it is. */
export const chitName = (name: string) => (/\bchit(s|ti|ty)?\b/i.test(name) ? name.trim() : `${name.trim()} chit`);

export function chitDueEvents(chits: readonly ChitFund[], rows: readonly ChitInstallment[], from: IsoDate, to: IsoDate, today: IsoDate): DueEvent[] {
  const out: DueEvent[] = [];
  for (const c of chits) {
    if (c.deleted_at) continue;
    const base = { kind: 'chit' as const, entityId: c.id, icon: 'people-outline', color: 'violet' as const, link: `/chits/${c.id}` };
    for (const r of chitSchedule(c, rows, today)) {
      if (r.due < from || r.due > to) continue;
      const of = `Month ${r.month} of ${c.months}`;
      if (r.status === 'paid') {
        out.push({ ...base, id: `chit-${c.id}-${r.month}`, date: r.due, title: `${c.name} instalment`, subtitle: `${of}${r.dividend ? ` · dividend ${formatInr(r.dividend)}` : ''}`, amount: r.paid || r.amountDue, status: 'paid', paidOn: r.paidOn ?? r.due });
        continue;
      }
      if (c.closed) continue;
      const left = Math.max(0, r.amountDue - r.paid);
      const status = r.due < today ? 'overdue' : r.due === today ? 'due' : 'upcoming';
      out.push({ ...base, id: `chit-${c.id}-${r.month}`, date: r.due, title: `Pay ${chitName(c.name)}`, subtitle: r.paid ? `${of} · ${formatInr(r.paid)} paid` : of, amount: left, status, paidOn: null });
    }
    if (c.payout_date && c.payout_date >= from && c.payout_date <= to) {
      out.push({ ...base, id: `chit-payout-${c.id}`, date: c.payout_date, title: `${c.name} payout`, subtitle: c.payout_month ? `Taken in month ${c.payout_month}` : 'Chit payout', amount: c.payout_amount, status: 'paid', paidOn: c.payout_date, color: 'green', icon: 'cash-outline' });
    }
  }
  return out;
}
