import { IsoDate, LendingRecord } from '../models/domain';
import { longDate, shortDate } from './dates';
import { LendingSummary, rateLabel } from './lending';
import { InterestDetail, moneyGroups } from './lending-interest';
import { formatInr } from './money';

export interface ShareLoan {
  rec: LendingRecord;
  sum: LendingSummary;
  int: InterestDetail;
}

/** Months written out one by one; older ones are added up. */
const MONTHS_SHOWN = 12;

/**
 * The message asking a borrower to pay the interest of finished months, with how it is made up.
 * Only what the borrower needs: no notes, and not the running days (they are not due yet).
 */
export function interestRequestText(loans: readonly ShareLoan[], today: IsoDate, from = ''): string {
  const due = loans.reduce((t, l) => t + l.int.months, 0);
  const several = loans.length > 1;
  const lines = [`Hello ${loans[0]?.rec.person_name.trim() ?? ''},`, '', due ? 'This is a reminder to pay the interest on the amount you borrowed.' : 'Here are the details of the amount you borrowed.'];
  loans.forEach((l, i) => {
    const s = l.sum.state;
    const given = moneyGroups(l.rec, s.rows)[0].rows.slice().reverse();
    lines.push('');
    if (several) lines.push(`*Loan ${i + 1}*`);
    if (given.length === 1) lines.push(`Amount lent: ${formatInr(s.disbursed)} on ${longDate(given[0].date)}`);
    else lines.push(`Amount lent: ${formatInr(s.disbursed)}`, ...given.map((g) => `• ${formatInr(g.amount)} on ${longDate(g.date)}`));
    if (s.principalOutstanding !== s.disbursed) lines.push(`Principal outstanding: ${formatInr(s.principalOutstanding)}`);
    lines.push(`Rate of interest: ${rateLabel(s.rate_bps, l.rec.frequency)}`);
    const months = l.int.list.filter((m) => m.pending > 0);
    if (months.length) {
      const older = months.slice(MONTHS_SHOWN);
      lines.push('', 'Interest pending:');
      if (older.length) lines.push(`• ${older.length} earlier ${older.length === 1 ? 'month' : 'months'}: ${formatInr(older.reduce((t, m) => t + m.pending, 0))}`);
      for (const m of months.slice(0, MONTHS_SHOWN).reverse()) lines.push(`• ${shortDate(m.from)} to ${longDate(m.to)}: ${formatInr(m.pending)}${m.pending < m.interest ? ` (balance of ${formatInr(m.interest)})` : ''}`);
    }
  });
  lines.push('', due ? `*Interest to pay: ${formatInr(due)}*` : 'No interest is pending.', `As on ${longDate(today)}`);
  if (due) lines.push('', 'If you have already paid, please ignore this message.');
  lines.push('', 'Thank you', ...(from.trim() ? [from.trim()] : []));
  return lines.join('\n');
}
