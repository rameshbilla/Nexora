import { InterestAccount } from '../models/domain';
import { accountError, dailyEstimate, dailyHistory, entryError, fdValue, interestTotals, missingCreditDays, periodReport, rateFromDaily, rdMaturity } from './bank-interest';

const acc = (o: Partial<InterestAccount> = {}) =>
  ({
    opening_balance: 100_000_00,
    opening_date: '2026-12-01',
    rate_bps: 700,
    day_basis: 365,
    calc_method: 'daily_balance',
    fixed_daily: null,
    account_type: 'savings',
    maturity_date: null,
    credit_frequency: 'quarterly',
    ...o,
  }) as InterestAccount;
const e = (entry_date: string, kind: 'credit' | 'deposit' | 'withdrawal' | 'balance' | 'accrual', amount: number) => ({ entry_date, kind, amount });

describe('bank interest', () => {
  it('₹1,00,000 at 7% earns about ₹19.18 a day (365-day year)', () => {
    expect(Math.round(dailyEstimate(acc(), 100_000_00))).toBe(19_18);
    expect(Math.round(dailyEstimate(acc({ day_basis: 360 }), 100_000_00))).toBe(19_44);
  });

  it('Slice example: ₹7.41 a day on ₹51,000 → ₹222.30 a month, ₹2,704.65 a year', () => {
    const slice = acc({ opening_balance: 51_000_00, opening_date: '2026-12-15', calc_method: 'fixed_daily', fixed_daily: 7_41, credit_frequency: 'daily' });
    const t = interestTotals(slice, [], '2026-12-15');
    expect(t.todayEstimate).toBe(7_41);
    expect(t.monthEstimate).toBe(222_30);
    expect(t.yearEstimate).toBe(2_704_65);
    expect(rateFromDaily(51_000_00, 7_41)).toBe(530);
  });

  it('the balance moves only with recorded credits, deposits, withdrawals and corrections', () => {
    const rows = dailyHistory(acc(), [e('2026-12-02', 'credit', 19_18), e('2026-12-03', 'deposit', 10_000_00), e('2026-12-04', 'withdrawal', 5_000_00), e('2026-12-05', 'balance', 106_000_00)], '2026-12-06');
    expect(rows.map((r) => r.closing)).toEqual([100_000_00, 100_019_18, 110_019_18, 105_019_18, 106_000_00, 106_000_00]);
    expect(rows[2].estimated).toBe(Math.round((100_019_18 * 0.07) / 365));
    expect(rows[0].types).toEqual(['estimate']);
    expect(rows[1].types).toEqual(['credit']);
  });

  it('keeps estimated and credited interest apart, with month and year totals', () => {
    const entries = [e('2026-12-31', 'credit', 500_00), e('2027-01-02', 'credit', 30_00)];
    const t = interestTotals(acc(), entries, '2027-01-03');
    expect(t.credited).toBe(530_00);
    expect(t.creditedThisMonth).toBe(30_00);
    expect(t.creditedThisYear).toBe(30_00);
    expect(t.lastCredit).toBe('2027-01-02');
    expect(t.estimatedThisMonth).toBe(3 * t.todayEstimate - (t.todayEstimate - Math.round(dailyEstimate(acc(), 100_500_00))) * 2);
    expect(t.pendingEstimate).toBe(t.todayEstimate);
  });

  it('reports by month and year', () => {
    const rows = dailyHistory(acc({ calc_method: 'fixed_daily', fixed_daily: 10_00 }), [e('2027-01-01', 'credit', 310_00)], '2027-01-10');
    const months = periodReport(rows, 'month');
    expect(months.map((m) => [m.key, m.estimated, m.credited])).toEqual([
      ['2027-01', 100_00, 310_00],
      ['2026-12', 310_00, 0],
    ]);
    expect(periodReport(rows, 'year')).toHaveLength(2);
  });

  it('stops estimating after an FD matures; FD and RD maturity values', () => {
    expect(dailyHistory(acc({ account_type: 'fd', maturity_date: '2026-12-05' }), [], '2026-12-31')).toHaveLength(5);
    // ₹1,00,000 at 7% compounded quarterly for 1 year ≈ ₹1,07,186
    expect(fdValue(100_000_00, 700, '2026-01-01', '2027-01-01', 'quarterly')).toBe(Math.round(100_000_00 * (1 + 0.07 / 4) ** 4));
    // ₹5,000 a month for 12 months at 7%: ₹62,310.66 (standard bank RD formula)
    expect(rdMaturity(5_000_00, 700, 12)).toBe(62_310_66);
  });

  it('validates accounts and entries, and finds days with no credit', () => {
    const ok = { institution: 'Slice', opening_balance: 100, opening_date: '2026-12-01', rate_bps: 500, calc_method: 'daily_balance' as const, fixed_daily: null, account_type: 'savings' as const, maturity_date: null, monthly_deposit: null };
    expect(accountError(ok, '2026-12-15')).toBeNull();
    expect(accountError({ ...ok, opening_date: '2026-12-20' }, '2026-12-15')).toMatch(/future/);
    expect(accountError({ ...ok, account_type: 'fd' }, '2026-12-15')).toMatch(/maturity/);
    expect(accountError({ ...ok, calc_method: 'fixed_daily' }, '2026-12-15')).toMatch(/daily interest/);
    expect(entryError({ entry_date: '2026-11-30', amount: 1, kind: 'credit' }, '2026-12-01', '2026-12-15')).toMatch(/before/);
    expect(entryError({ entry_date: '2026-12-02', amount: 0, kind: 'credit' }, '2026-12-01', '2026-12-15')).toMatch(/more than zero/);
    expect(missingCreditDays(acc({ opening_date: '2026-12-10' }), [e('2026-12-12', 'credit', 1)], '2026-12-15')).toEqual(['2026-12-10', '2026-12-11', '2026-12-13', '2026-12-14']);
  });
});
