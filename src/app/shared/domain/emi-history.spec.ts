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

describe('emiHistory with the user marks', () => {
  const l = loan({ start_date: '2026-06-15', emi_day: 5, tenure_months: 240, emi_amount: 25_000_00 });
  const today = new Date(2026, 11, 3);

  it('"Mark paid" and "Mark not paid" override what the bank SMS show', () => {
    const debits = [{ txn_at: '2026-11-06T06:00:00Z', amount: 25_000_00 }];
    // EMI 3 = 5 Sep (paid by hand), EMI 5 = 5 Nov (debit seen, but the user says not paid).
    const rows = emiHistory(l, debits, today, 6, new Map([[3, true], [5, false]]));
    const by = new Map(rows.map((r) => [r.no, r]));
    expect(by.get(3)).toMatchObject({ date: '2026-09-05', state: 'deducted', manual: true });
    expect(by.get(5)).toMatchObject({ state: 'overdue', manual: true });
    expect(by.get(4)).toMatchObject({ state: 'overdue', manual: false });
  });

  it('lists every EMI from the first one when asked for all', () => {
    const rows = emiHistory(l, [], today, Number.MAX_SAFE_INTEGER);
    expect(rows.at(-1)!.no).toBe(1);
    expect(rows[0]).toMatchObject({ no: 6, date: '2026-12-05', state: 'upcoming' });
  });
});
