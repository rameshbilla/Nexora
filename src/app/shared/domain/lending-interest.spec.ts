import { interestDetail, sumInterest } from './lending-interest';
import { ledger, LedgerPayment, LedgerRate, LedgerRecord } from './lending';

const L = 100_000_00; // ₹1,00,000
const rec = (over: Partial<LedgerRecord> = {}): LedgerRecord => ({ principal: L, rate_bps: 200, method: 'simple', frequency: 'monthly', start_date: '2026-01-15', due_date: null, schedule: 'monthly_interest', tenure_months: null, ...over });
const pay = (paid_on: string, interest_part: number, principal_part = 0): LedgerPayment => ({ kind: 'payment', paid_on, amount: interest_part + principal_part, interest_part, principal_part });
const at = (d: string, r = rec(), p: LedgerPayment[] = [], c: LedgerRate[] = []) => interestDetail(r, p, c, ledger(r, p, c, d));

describe('interest by month and by day', () => {
  it('shows finished months and the running days apart', () => {
    const x = at('2026-03-25');
    expect([x.months, x.monthCount, x.dayCount, x.daysFrom, x.daysInMonth]).toEqual([4_000_00, 2, 10, '2026-03-15', 31]);
    expect(x.days).toBe(Math.round((2_000_00 * 10) / 31));
    expect(x.list.map((m) => [m.from, m.to, m.interest])).toEqual([['2026-02-15', '2026-03-15', 2_000_00], ['2026-01-15', '2026-02-15', 2_000_00]]);
  });

  it('has no days on the day a month is finished, and no month before it', () => {
    expect(at('2026-02-15')).toMatchObject({ months: 2_000_00, days: 0, dayCount: 0 });
    expect(at('2026-02-14')).toMatchObject({ months: 0, monthCount: 0, dayCount: 30 });
    expect(at('2026-01-15')).toMatchObject({ months: 0, days: 0, list: [] });
  });

  it('settles the oldest month first', () => {
    const x = at('2026-04-20', rec(), [pay('2026-04-16', 3_000_00)]);
    expect(x.list.map((m) => m.pending)).toEqual([2_000_00, 1_000_00, 0]);
    expect([x.months, x.monthCount]).toEqual([3_000_00, 2]);
    const all = at('2026-04-20', rec(), [pay('2026-04-20', 6_100_00)]);
    expect([all.months, all.days]).toEqual([0, all.daysInterest - 100_00]);
  });

  it('always adds up to the pending interest of the ledger', () => {
    const p = [pay('2026-03-02', 2_500_00, 20_000_00), pay('2026-06-30', 900_00)];
    const c = [{ effective_date: '2026-05-01', rate_bps: 250 }];
    for (const method of ['simple', 'flat', 'compound', 'reducing'] as const) for (const [frequency, rate_bps] of [['monthly', 200], ['yearly', 2400], ['daily', 7]] as const) for (const start_date of ['2026-01-15', '2026-01-31']) for (const d of ['2026-02-28', '2026-03-31', '2026-07-09']) {
      const r = rec({ method, frequency, rate_bps, start_date });
      const s = ledger(r, p, c, d);
      const x = interestDetail(r, p, c, s);
      expect(x.months + x.days).toBe(s.interestPending);
      expect(x.list.reduce((t, m) => t + m.pending, 0)).toBe(x.months);
      expect(x.list.reduce((t, m) => t + m.interest, 0) + x.daysInterest).toBe(s.interestAccrued);
    }
  });

  it('adds records up', () => {
    expect(sumInterest([{ months: 1, days: 2 }, { months: 3, days: 4 }])).toEqual({ months: 4, days: 6 });
  });
});
