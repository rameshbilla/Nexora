import { IsoDate, LendingPayment, LendingRateChange, LendingRecord, Paise } from '../models/domain';
import { DueEvent } from './calendar-events';
import { addMonthsIso } from './day-math';
import { emiSchedule } from './lending';
import { summariseByMonth } from './lending-interest';
import { formatInr } from './money';

/**
 * Money lent and borrowed on the calendar: what already happened (amount given, every payment,
 * settlement) as paid items on their dates, anything overdue on the date it fell due, and the
 * dates still to come (EMIs, monthly interest, the final due date). Nothing is stored: the
 * items are worked out from the lending records each time.
 */
export function lendingDueEvents(
  records: readonly LendingRecord[],
  payments: readonly LendingPayment[],
  rates: readonly LendingRateChange[],
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
): DueEvent[] {
  const out: DueEvent[] = [];
  const inRange = (d: IsoDate | null | undefined): d is IsoDate => !!d && d >= from && d <= to;

  for (const r of records) {
    if (r.deleted_at) continue;
    const lent = r.kind === 'lent';
    const name = r.person_name;
    const base = { kind: 'lending' as const, entityId: r.id, icon: 'cash-outline', color: lent ? ('teal' as const) : ('orange' as const), link: `/lending/${r.id}` };
    const mine = payments.filter((p) => p.record_id === r.id && !p.deleted_at);
    const myRates = rates.filter((x) => x.record_id === r.id && !x.deleted_at);

    // What already happened.
    if (inRange(r.start_date)) {
      out.push({ ...base, id: `lend-start-${r.id}`, date: r.start_date, title: lent ? `Lent to ${name}` : `Borrowed from ${name}`, subtitle: lent ? 'Money lent' : 'Money borrowed', amount: r.principal, status: 'paid', paidOn: r.start_date });
    }
    for (const p of mine) {
      if (!inRange(p.paid_on)) continue;
      const title = p.kind === 'disbursement' ? (lent ? `Lent more to ${name}` : `Borrowed more from ${name}`) : lent ? `Received from ${name}` : `Repaid ${name}`;
      const subtitle = p.kind === 'disbursement' ? 'Added to principal' : [p.interest_part ? `interest ${formatInr(p.interest_part)}` : '', p.principal_part ? `principal ${formatInr(p.principal_part)}` : ''].filter(Boolean).join(' + ') || 'Payment';
      out.push({ ...base, id: `lend-pay-${p.id}`, date: p.paid_on, title, subtitle: cap(subtitle), amount: p.amount, status: 'paid', paidOn: p.paid_on });
    }
    if (r.closed_on && inRange(r.closed_on)) {
      out.push({ ...base, id: `lend-closed-${r.id}`, date: r.closed_on, title: `Settled with ${name}`, subtitle: lent ? 'Lending closed' : 'Loan closed', amount: null, status: 'paid', paidOn: r.closed_on });
    }

    const { sum } = summariseByMonth(r, mine, myRates, today);
    if (sum.status === 'settled') continue;
    const dueTitle = lent ? `Collect from ${name}` : `Repay ${name}`;

    // Overdue: shown on the date it fell due.
    if (sum.overdueAmount > 0) {
      const d = overdueDate(r, mine, today);
      if (inRange(d)) out.push({ ...base, id: `lend-over-${r.id}-${d}`, date: d, title: dueTitle, subtitle: lent ? 'Overdue collection' : 'Overdue repayment', amount: sum.overdueAmount, status: 'overdue', paidOn: null });
    }

    // Still to come.
    const seen = new Set<IsoDate>();
    const add = (d: IsoDate, amount: Paise | null, subtitle: string) => {
      if (seen.has(d) || d < today || !inRange(d)) return;
      seen.add(d);
      out.push({ ...base, id: `lend-due-${r.id}-${d}`, date: d, title: dueTitle, subtitle, amount, status: d === today ? 'due' : 'upcoming', paidOn: null });
    };
    if (r.schedule === 'emi') {
      const paid = mine.filter((p) => p.kind === 'payment').reduce((s, p) => s + p.amount, 0);
      let cum = 0;
      for (const row of emiSchedule(r)) {
        cum += row.emi;
        if (row.due > today && cum > paid) add(row.due, Math.min(row.emi, cum - paid), `EMI ${row.no}`);
      }
    } else if (r.schedule === 'monthly_interest') {
      if (sum.nextDue) add(sum.nextDue, sum.nextAmount || null, sum.nextDue === r.due_date ? 'Principal + interest due' : 'Monthly interest');
      for (let k = 1; k <= 600; k++) {
        const d = addMonthsIso(r.start_date, k);
        if (d > to || (r.due_date && d >= r.due_date)) break;
        add(d, null, 'Monthly interest');
      }
      if (r.due_date) add(r.due_date, null, 'Principal + interest due');
    }
    if (sum.nextDue) add(sum.nextDue, sum.nextAmount || null, lent ? 'Amount due' : 'Repayment due');
  }
  return out;
}

/** The date the overdue amount first fell due. */
function overdueDate(r: LendingRecord, payments: readonly LendingPayment[], today: IsoDate): IsoDate | null {
  if (r.schedule === 'emi') {
    const paid = payments.filter((p) => p.kind === 'payment').reduce((s, p) => s + p.amount, 0);
    let cum = 0;
    for (const row of emiSchedule(r)) {
      cum += row.emi;
      if (row.due <= today && cum > paid) return row.due;
    }
    return r.due_date && r.due_date <= today ? r.due_date : null;
  }
  if (r.due_date && r.due_date <= today) return r.due_date;
  if (r.schedule === 'monthly_interest') {
    let last: IsoDate | null = null;
    for (let k = 1; k <= 600; k++) {
      const d = addMonthsIso(r.start_date, k);
      if (d > today) break;
      last = d;
    }
    return last;
  }
  return r.due_date;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
