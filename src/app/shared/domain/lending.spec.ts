import { LendingRecord } from '../models/domain';
import { monthsBetween } from './day-math';
import { emiAmount, emiSchedule, ledger, LedgerPayment, LedgerRecord, lendingError, lendingTotals, paymentError, personReports, suggestSplit, summarise } from './lending';

const L = (o: Partial<LedgerRecord> = {}): LedgerRecord => ({
  principal: 100_000_00,
  rate_bps: 200,
  method: 'simple',
  frequency: 'monthly',
  start_date: '2026-01-15',
  due_date: null,
  schedule: 'one_time',
  tenure_months: null,
  ...o,
});
const pay = (paid_on: string, principal_part: number, interest_part: number): LedgerPayment => ({ kind: 'payment', paid_on, amount: principal_part + interest_part, principal_part, interest_part });
const full = (o: Partial<LendingRecord> = {}): LendingRecord =>
  ({ id: 'r1', user_id: 'u', created_at: '', updated_at: '', kind: 'lent', person_name: 'Ravi', mobile: null, notes: '', reminders_on: true, closed_on: null, ...L(), ...o }) as LendingRecord;

describe('day math', () => {
  it('counts calendar months, clamping month ends', () => {
    expect(monthsBetween('2026-01-15', '2026-03-15')).toBe(2);
    expect(monthsBetween('2026-01-31', '2026-02-28')).toBe(1);
    expect(monthsBetween('2026-01-15', '2026-01-30')).toBeCloseTo(15 / 31, 10);
  });
});

describe('lending ledger', () => {
  it('simple interest per month: ₹1,00,000 at 2% for 3 months = ₹6,000', () => {
    const s = ledger(L(), [], [], '2026-04-15');
    expect(s.interestAccrued).toBe(6_000_00);
    expect(s.interestPending).toBe(6_000_00);
    expect(s.principalOutstanding).toBe(100_000_00);
    expect(s.totalDue).toBe(106_000_00);
  });

  it('partial payment: interest first settles pending interest, principal reduces the base', () => {
    const s = ledger(L(), [pay('2026-02-15', 10_000_00, 2_000_00)], [], '2026-04-15');
    // 2,000 (first month on 1,00,000) + 2 × 1,800 (on 90,000)
    expect(s.interestAccrued).toBe(5_600_00);
    expect(s.interestReceived).toBe(2_000_00);
    expect(s.interestPending).toBe(3_600_00);
    expect(s.principalOutstanding).toBe(90_000_00);
    expect(s.principalReceived).toBe(10_000_00);
    expect(s.rows[0]).toMatchObject({ interestDueBefore: 2_000_00, principalAfter: 90_000_00, interestPendingAfter: 0 });
  });

  it('a rate change applies from its date only; earlier interest is unchanged', () => {
    const before = ledger(L(), [], [], '2026-03-15').interestAccrued;
    const changes = [{ effective_date: '2026-03-15', rate_bps: 100 }];
    expect(ledger(L(), [], changes, '2026-03-15').interestAccrued).toBe(before);
    expect(ledger(L(), [], changes, '2026-04-15').interestAccrued).toBe(4_000_00 + 1_000_00);
    // A change effective on the start day replaces the starting rate.
    expect(ledger(L(), [], [{ effective_date: '2026-01-15', rate_bps: 100 }], '2026-03-15').interestAccrued).toBe(2_000_00);
  });

  it('daily rate: ₹50,000 at 0.1% a day for 10 days = ₹500', () => {
    expect(ledger(L({ principal: 50_000_00, rate_bps: 10, frequency: 'daily', start_date: '2026-03-01' }), [], [], '2026-03-11').interestAccrued).toBe(500_00);
  });

  it('yearly rate pro rata by days within the year', () => {
    const s = ledger(L({ rate_bps: 1200, frequency: 'yearly', start_date: '2026-01-01' }), [], [], '2026-07-01');
    expect(s.interestAccrued).toBe(Math.round((100_000_00 * 0.12 * 181) / 365));
    expect(ledger(L({ rate_bps: 1200, frequency: 'yearly', start_date: '2026-01-01' }), [], [], '2027-01-01').interestAccrued).toBe(12_000_00);
  });

  it('compound monthly: unpaid interest joins the principal each month', () => {
    const s = ledger(L({ method: 'compound' }), [], [], '2026-04-15');
    expect(s.interestAccrued).toBe(Math.round(100_000_00 * (1.02 ** 3 - 1)));
    expect(s.capitalised).toBe(s.interestAccrued);
    expect(s.interestPending).toBe(0);
    expect(s.totalDue).toBe(Math.round(100_000_00 * 1.02 ** 3));
  });

  it('compound: interest paid each month keeps it from compounding', () => {
    const s = ledger(L({ method: 'compound' }), [pay('2026-02-15', 0, 2_000_00), pay('2026-03-15', 0, 2_000_00)], [], '2026-04-15');
    expect(s.interestAccrued).toBe(6_000_00);
    expect(s.capitalised).toBe(2_000_00);
  });

  it('flat interest stays on the full amount given while any principal is outstanding', () => {
    const s = ledger(L({ rate_bps: 100, method: 'flat' }), [pay('2026-02-15', 50_000_00, 1_000_00)], [], '2026-03-15');
    expect(s.interestAccrued).toBe(2_000_00);
    expect(s.interestPending).toBe(1_000_00);
  });

  it('early full repayment stops interest', () => {
    const rec = L({ start_date: '2026-01-01' });
    const interest = Math.round((2_000_00 * 10) / 31);
    const s = ledger(rec, [pay('2026-01-11', 100_000_00, interest)], [], '2026-06-01');
    expect(s.interestAccrued).toBe(interest);
    expect(s.totalDue).toBe(0);
  });

  it('more principal given later accrues from its own date', () => {
    const s = ledger(L({ principal: 50_000_00, start_date: '2026-01-01' }), [{ kind: 'disbursement', paid_on: '2026-02-01', amount: 50_000_00, principal_part: 50_000_00, interest_part: 0 }], [], '2026-03-01');
    expect(s.interestAccrued).toBe(1_000_00 + 2_000_00);
    expect(s.disbursed).toBe(100_000_00);
  });

  it('interest paid in advance is used up as interest accrues', () => {
    const s1 = ledger(L(), [pay('2026-02-15', 0, 3_000_00)], [], '2026-02-15');
    expect(s1.interestAdvance).toBe(1_000_00);
    expect(s1.interestPending).toBe(0);
    expect(ledger(L(), [pay('2026-02-15', 0, 3_000_00)], [], '2026-03-15').interestPending).toBe(1_000_00);
  });

  it('suggests interest first, then principal, flagging any excess', () => {
    const s = ledger(L(), [], [], '2026-02-15');
    expect(suggestSplit(s, 5_000_00)).toEqual({ interest: 2_000_00, principal: 3_000_00, excess: 0 });
    expect(suggestSplit(s, 150_000_00).excess).toBe(48_000_00);
  });
});

describe('EMI', () => {
  it('reducing balance: ₹1,00,000 at 12% a year for 12 months ≈ ₹8,884.88', () => {
    expect(emiAmount(100_000_00, 1200, 'yearly', 12, 'reducing')).toBe(8_884_88);
    const rows = emiSchedule(L({ schedule: 'emi', tenure_months: 12, rate_bps: 1200, frequency: 'yearly', method: 'reducing' }));
    expect(rows).toHaveLength(12);
    expect(rows.reduce((s, r) => s + r.principal, 0)).toBe(100_000_00);
    expect(rows[11].balance).toBe(0);
    expect(rows[0].due).toBe('2026-02-15');
  });

  it('flat EMI spreads the full-term interest evenly', () => {
    expect(emiAmount(120_000_00, 100, 'monthly', 12, 'flat')).toBe(11_200_00);
  });

  it('an unpaid EMI past its date is overdue', () => {
    const rec = full({ schedule: 'emi', tenure_months: 12, rate_bps: 1200, frequency: 'yearly', method: 'reducing' });
    const sum = summarise(rec, [], [], '2026-03-20');
    expect(sum.status).toBe('overdue');
    expect(sum.overdueAmount).toBe(2 * 8_884_88);
    expect(sum.nextDue).toBe('2026-04-15');
  });
});

describe('status and totals', () => {
  it('one-time loan past its due date is overdue for the whole amount', () => {
    const sum = summarise(full({ due_date: '2026-02-15' }), [], [], '2026-03-15');
    expect(sum.status).toBe('overdue');
    expect(sum.overdueAmount).toBe(104_000_00);
  });

  it('expected interest runs to the due date', () => {
    const sum = summarise(full({ due_date: '2026-07-15' }), [], [], '2026-02-15');
    expect(sum.expectedInterest).toBe(12_000_00);
    expect(sum.nextDue).toBe('2026-07-15');
  });

  it('monthly-interest loans are overdue when a month’s interest is unpaid', () => {
    const rec = full({ schedule: 'monthly_interest', due_date: '2026-12-15' });
    expect(summarise(rec, [pay('2026-02-15', 0, 2_000_00)], [], '2026-03-01').status).not.toBe('overdue');
    const late = summarise(rec, [pay('2026-02-15', 0, 2_000_00)], [], '2026-03-20');
    expect(late.status).toBe('overdue');
    expect(late.overdueAmount).toBe(2_000_00);
    expect(late.nextDue).toBe('2026-04-15');
  });

  it('a fully repaid record is settled', () => {
    const rec = full({ start_date: '2026-01-15' });
    expect(summarise(rec, [pay('2026-02-15', 100_000_00, 2_000_00)], [], '2026-05-01').status).toBe('settled');
  });

  it('groups people case-insensitively and adds up totals by direction', () => {
    const a = full({ id: 'a', person_name: 'Ravi Kumar' });
    const b = full({ id: 'b', person_name: ' ravi  kumar ', principal: 50_000_00 });
    const c = full({ id: 'c', kind: 'borrowed', person_name: 'Bank friend' });
    const items = [a, b, c].map((rec) => ({ rec, sum: summarise(rec, [], [], '2026-02-15') }));
    const people = personReports(items);
    expect(people).toHaveLength(2);
    expect(people.find((p) => p.kind === 'lent')).toMatchObject({ records: 2, given: 150_000_00, interestPending: 3_000_00 });
    const t = lendingTotals(items, 'lent');
    expect(t).toMatchObject({ given: 150_000_00, principalOutstanding: 150_000_00, pending: 153_000_00, open: 2 });
    expect(lendingTotals(items, 'borrowed').given).toBe(100_000_00);
  });
});

describe('validation', () => {
  it('checks the record and payments', () => {
    const ok = { person_name: 'Ravi', mobile: '98765 43210', principal: 100, rate_bps: 200, start_date: '2026-01-01', due_date: null, schedule: 'one_time' as const, tenure_months: null };
    expect(lendingError(ok)).toBeNull();
    expect(lendingError({ ...ok, person_name: ' ' })).toMatch(/name/);
    expect(lendingError({ ...ok, mobile: 'abc' })).toMatch(/mobile/);
    expect(lendingError({ ...ok, due_date: '2025-12-01' })).toMatch(/on or after/);
    expect(lendingError({ ...ok, schedule: 'emi' })).toMatch(/instalments/);
    const s = ledger(L(), [], [], '2026-02-15');
    expect(paymentError({ paid_on: '2026-02-15', amount: 5_000_00, principal: 3_000_00, interest: 2_000_00 }, s, '2026-01-15', '2026-02-20')).toBeNull();
    expect(paymentError({ paid_on: '2026-02-15', amount: 5_000_00, principal: 3_000_00, interest: 1_000_00 }, s, '2026-01-15', '2026-02-20')).toMatch(/equal/);
    expect(paymentError({ paid_on: '2026-02-15', amount: 200_000_00, principal: 200_000_00, interest: 0 }, s, '2026-01-15', '2026-02-20')).toMatch(/outstanding/);
    expect(paymentError({ paid_on: '2026-03-01', amount: 1, principal: 1, interest: 0 }, s, '2026-01-15', '2026-02-20')).toMatch(/future/);
  });
});
