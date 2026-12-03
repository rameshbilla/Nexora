import { emiHistory } from './loan-math';
import { loan } from './testing/factories';

describe('emiHistory', () => {
  const l = loan({ start_date: '2026-06-15', emi_day: 5, tenure_months: 240, emi_amount: 25_000_00 });
  const today = new Date(2026, 11, 3); // 3 Dec 2026

  it('marks deducted EMIs, overdue ones without a debit, and the next one upcoming', () => {
    const debits = [
      { txn_at: '2026-10-05T06:00:00Z', amount: 25_000_00 },
      { txn_at: '2026-11-06T06:00:00Z', amount: 25_000_00 },
    ];
    const rows = emiHistory(l, debits, today, 4);
    expect(rows.map((r) => [r.date, r.state])).toEqual([
      ['2026-12-05', 'upcoming'],
      ['2026-11-05', 'deducted'],
      ['2026-10-05', 'deducted'],
      ['2026-09-05', 'overdue'],
    ]);
    expect(rows[1].paidOn).toBe('2026-11-06');
  });
});
