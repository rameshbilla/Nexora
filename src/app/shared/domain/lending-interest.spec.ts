import { LendingRecord } from '../models/domain';
import { interestDetail, moneyGroups, summariseByMonth, sumInterest } from './lending-interest';
import { ledger, LedgerPayment, LedgerRate, LedgerRecord } from './lending';

const L = 100_000_00; // ₹1,00,000
const rec = (over: Partial<LedgerRecord> = {}): LedgerRecord => ({ principal: L, rate_bps: 200, method: 'simple', frequency: 'monthly', start_date: '2026-01-15', due_date: null, schedule: 'monthly_interest', tenure_months: null, ...over });
const pay = (paid_on: string, interest_part: number, principal_part = 0): LedgerPayment => ({ kind: 'payment', paid_on, amount: interest_part + principal_part, interest_part, principal_part });
const at = (d: string, r = rec(), p: LedgerPayment[] = [], c: LedgerRate[] = []) => interestDetail(r, p, c, ledger(r, p, c, d));

describe('interest by month and by day', () => {
  it('shows finished months and the running days apart', () => {
    const x = at('2026-03-25');
    expect([x.months, x.monthCount, x.dayCount, x.daysFrom]).toEqual([4_000_00, 2, 10, '2026-03-15']);
    expect(x.days).toBe(645_00);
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

  it('adds up to the pending interest of the ledger for compound interest', () => {
    const p = [pay('2026-03-02', 2_500_00, 20_000_00), pay('2026-06-30', 900_00)];
    const c = [{ effective_date: '2026-05-01', rate_bps: 250 }];
    for (const method of ['compound'] as const) for (const [frequency, rate_bps] of [['monthly', 200], ['yearly', 2400], ['daily', 7]] as const) for (const start_date of ['2026-01-15', '2026-01-31']) for (const d of ['2026-02-28', '2026-03-31', '2026-07-09']) {
      const r = rec({ method, frequency, rate_bps, start_date });
      const s = ledger(r, p, c, d);
      const x = interestDetail(r, p, c, s);
      expect(x.months + x.days).toBe(s.interestPending);
      expect(x.list.reduce((t, m) => t + m.pending, 0)).toBe(x.months);
      expect(x.list.reduce((t, m) => t + m.interest, 0) + x.daysInterest).toBe(s.interestAccrued);
    }
  });

  it('counts each amount in full months from its own date', () => {
    const r = rec({ principal: 3 * L, rate_bps: 450, start_date: '2026-03-22', schedule: 'one_time' });
    const more: LedgerPayment = { kind: 'disbursement', paid_on: '2026-04-27', amount: L, principal_part: L, interest_part: 0 };
    const x = at('2026-12-30', r, [more, pay('2026-06-23', 49_500_00)]);
    expect([x.months, x.monthCount, x.accrued]).toEqual([1_08_000_00, 6, 1_57_500_00]);
    expect(x.list.map((m) => m.interest)).toEqual([...Array(8).fill(18_000_00), 13_500_00]);
    expect(x.list[0]).toEqual({ from: '2026-11-22', to: '2026-12-22', on: 4 * L, interest: 18_000_00, pending: 18_000_00 });
    // The amount given on the 27th joins its row when its own month is finished.
    expect(at('2026-12-26', r, [more]).list[0]).toMatchObject({ from: '2026-11-22', on: 3 * L, interest: 13_500_00 });
    expect([x.dayCount, x.daysFrom]).toEqual([null, null]);
    expect(at('2026-12-26', r, [more]).accrued).toBe(1_53_000_00);
  });

  it('shows one total for the month when several amounts were lent', () => {
    const more = (paid_on: string): LedgerPayment => ({ kind: 'disbursement', paid_on, amount: L, principal_part: L, interest_part: 0 });
    const x = at('2026-12-30', rec({ principal: 3 * L, rate_bps: 450, start_date: '2026-03-22', schedule: 'one_time' }), [more('2026-04-26'), more('2026-09-22'), pay('2026-12-29', 1_58_500_00)]);
    expect(x.list.map((m) => m.interest)).toEqual([22_500_00, 22_500_00, 22_500_00, 18_000_00, 18_000_00, 18_000_00, 18_000_00, 18_000_00, 13_500_00]);
    expect([x.accrued, x.months, x.monthCount, x.list[0].on, x.list[0].pending]).toEqual([1_71_000_00, 12_500_00, 1, 5 * L, 12_500_00]);
  });

  it('never leaves paise, whatever changes in the middle of a month', () => {
    const p: LedgerPayment[] = [{ kind: 'disbursement', paid_on: '2026-02-03', amount: 33_333_00, principal_part: 33_333_00, interest_part: 0 }, pay('2026-03-02', 500_00, 151_00)];
    for (const method of ['simple', 'flat', 'reducing'] as const) for (const [frequency, rate_bps] of [['monthly', 175], ['yearly', 2350], ['daily', 7]] as const) for (const d of ['2026-02-28', '2026-03-31', '2026-07-09']) {
      const x = at(d, rec({ method, frequency, rate_bps }), p, [{ effective_date: '2026-05-01', rate_bps: rate_bps + 33 }]);
      expect([x.months % 100, x.days % 100]).toEqual([0, 0]);
      expect(x.list.reduce((t, m) => t + m.pending, 0)).toBe(x.months);
      expect(x.list.reduce((t, m) => t + m.interest, 0)).toBe(x.accrued);
    }
  });

  it('uses a new rate from the next month, and principal repaid during a month is not charged for it', () => {
    const rate = at('2026-04-15', rec(), [], [{ effective_date: '2026-02-20', rate_bps: 300 }]);
    expect(rate.list.map((m) => m.interest)).toEqual([3_000_00, 2_000_00, 2_000_00]);
    const part = at('2026-04-15', rec(), [pay('2026-02-20', 0, L / 2), pay('2026-04-15', 0, L / 2)]);
    expect(part.list.map((m) => m.interest)).toEqual([1_000_00, 1_000_00, 2_000_00]);
    expect(part.days).toBe(0);
  });

  it('adds records up', () => {
    expect(sumInterest([{ months: 1, days: 2 }, { months: 3, days: 4 }])).toEqual({ months: 4, days: 6 });
  });
});

describe('the owner\'s month-by-month summary', () => {
  const loan = (over: Partial<LedgerRecord> = {}) => ({ ...rec(over), closed_on: null }) as LendingRecord;

  it('leaves the running days out of every amount', () => {
    const { sum, int } = summariseByMonth(loan(), [], [], '2026-03-25');
    expect(sum.state).toMatchObject({ interestPending: 4_000_00, interestAccrued: 4_000_00, totalDue: L + 4_000_00 });
    expect(sum).toMatchObject({ overdueAmount: 4_000_00, expectedInterest: 4_000_00, nextDue: '2026-04-15' });
    expect(int.days).toBeGreaterThan(0);
  });

  it('does not change from day to day within a month', () => {
    const due = (d: string) => summariseByMonth(loan(), [], [], d).sum.state.totalDue;
    expect([due('2026-02-14'), due('2026-02-15'), due('2026-03-01'), due('2026-03-14'), due('2026-03-15')]).toEqual([L, L + 2_000_00, L + 2_000_00, L + 2_000_00, L + 4_000_00]);
  });

  it('shows the balance after an older payment by finished months', () => {
    const { sum } = summariseByMonth(loan(), [pay('2026-02-25', 1_500_00)], [], '2026-05-01');
    expect(sum.state.rows[0]).toMatchObject({ interestDueBefore: 2_000_00, interestPendingAfter: 500_00, principalAfter: L });
  });

  it('keeps an early payment as interest in advance and leaves the principal alone', () => {
    const p = [pay('2026-02-20', 4_000_00)];
    const now = summariseByMonth(loan(), p, [], '2026-02-25').sum;
    expect(now.state).toMatchObject({ principalOutstanding: L, interestPending: 0, interestAdvance: 2_000_00, totalDue: L });
    expect(now.status).not.toBe('overdue');
    expect(summariseByMonth(loan(), p, [], '2026-03-20').sum.state).toMatchObject({ interestPending: 0, interestAdvance: 0 });
    expect(summariseByMonth(loan(), p, [], '2026-04-16').sum.state.interestPending).toBe(2_000_00);
  });

  it('lists interest, principal and money lent apart', () => {
    const more: LedgerPayment = { kind: 'disbursement', paid_on: '2026-02-20', amount: L, principal_part: L, interest_part: 0 };
    const { sum } = summariseByMonth(loan(), [pay('2026-02-15', 1_850_00, 150_00), more, pay('2026-03-15', 2_000_00)], [], '2026-03-25');
    const [given, principal, interest] = moneyGroups(loan(), sum.state.rows);
    expect(interest).toMatchObject({ total: sum.state.interestReceived, rows: [{ date: '2026-03-15', amount: 2_000_00, partOf: null }, { date: '2026-02-15', amount: 1_850_00, partOf: 2_000_00, after: 150_00 }] });
    expect(principal).toMatchObject({ total: sum.state.principalReceived, rows: [{ date: '2026-02-15', amount: 150_00, partOf: 2_000_00, after: L - 150_00 }] });
    expect(given).toMatchObject({ total: sum.state.disbursed, rows: [{ date: '2026-02-20', amount: L, after: 2 * L - 150_00 }, { date: '2026-01-15', amount: L }] });
  });

  it('is settled by a full settlement with its running days, and stays so', () => {
    const now = at('2026-03-25');
    for (const d of ['2026-03-25', '2026-06-01']) {
      const { sum, int } = summariseByMonth(loan(), [pay('2026-03-25', now.months + now.days, L)], [], d);
      expect(sum).toMatchObject({ status: 'settled', overdueAmount: 0, state: { totalDue: 0, interestAdvance: 0, interestAccrued: 4_645_00 } });
      expect(int.days).toBe(0);
    }
  });

  it('counts finished months for a loan repaid at once, before and after its due date', () => {
    const r = loan({ schedule: 'one_time', due_date: '2026-03-25' });
    expect(summariseByMonth(r, [], [], '2026-03-20').sum.nextAmount).toBe(L + 4_000_00);
    expect(summariseByMonth(r, [], [], '2026-04-02').sum).toMatchObject({ status: 'overdue', overdueAmount: L + 4_000_00 });
  });
});
