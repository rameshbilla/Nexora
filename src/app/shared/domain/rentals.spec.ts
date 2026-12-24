import { PaymentAllocation, RentDue, RentPayment } from '../models/domain';
import {
  BillingTerms, agreementBalance, agreementError, allocatePayment, customSplitError, dueDateFor, dueState, missingPeriods,
  periodsFor, splitShares, suggestedLateFee,
} from './rentals';

const terms = (over: Partial<BillingTerms> = {}): BillingTerms => ({
  id: 'a1', status: 'active', monthly_rent: 1_200_000, billing_frequency: 'monthly', billing_cycle_type: 'calendar_month',
  rent_due_day: 5, month_end_fallback: 'last_day', start_date: '2026-01-01', end_date: null, first_billing_date: null,
  proration: 'full_period', ended_on: null, ...over,
});

const due = (over: Partial<RentDue>): RentDue => ({
  id: 'd', user_id: 'u', created_at: '', updated_at: '', agreement_id: 'a1', period_key: 'k', period_start: '2026-01-01',
  period_end: '2026-01-31', due_date: '2026-01-05', rent_amount: 1_000_000, late_fee: 0, adjustment: 0, status: 'open', notes: '', ...over,
});

const pay = (over: Partial<RentPayment>): RentPayment => ({
  id: 'p', user_id: 'u', created_at: '', updated_at: '', agreement_id: 'a1', tenant_id: null, payment_date: '2026-01-05',
  amount: 0, payment_mode: 'cash', entry_type: 'manual', received_by: '', txn_reference: '', bank_name: '', upi_app: '',
  txn_date: null, payer_name: '', verification: 'verified', verified_at: null, status: 'active', reversed_at: null,
  reversal_reason: '', notes: '', ...over,
});

const alloc = (payment_id: string, due_id: string, amount: number, reversed = false): PaymentAllocation => ({
  id: `${payment_id}-${due_id}`, user_id: 'u', created_at: '', updated_at: '', payment_id, due_id, amount,
  reversed_at: reversed ? '2026-02-01T00:00:00Z' : null,
});

describe('rental due dates', () => {
  it('falls back at month end, including leap years', () => {
    expect(dueDateFor(2026, 2, 31, 'last_day')).toBe('2026-02-28');
    expect(dueDateFor(2028, 2, 30, 'last_day')).toBe('2028-02-29');
    expect(dueDateFor(2026, 2, 30, 'next_month_first')).toBe('2026-03-01');
    expect(dueDateFor(2026, 4, 31, 'last_day')).toBe('2026-04-30');
    expect(dueDateFor(2026, 3, 31, 'last_day')).toBe('2026-03-31');
  });
});

describe('rental periods', () => {
  it('bills calendar months on the due day', () => {
    const p = periodsFor(terms(), [], '2026-03-10');
    expect(p.map(x => [x.start, x.end, x.due])).toEqual([
      ['2026-01-01', '2026-01-31', '2026-01-05'],
      ['2026-02-01', '2026-02-28', '2026-02-05'],
      ['2026-03-01', '2026-03-31', '2026-03-05'],
    ]);
    expect(p.every(x => x.rent === 1_200_000 && !x.partial)).toBe(true);
    expect(p[0].key).toBe('a1:2026-01-01');
  });

  it('prorates a mid-month move-in and move-out by days when asked', () => {
    const p = periodsFor(terms({ start_date: '2026-04-16', end_date: '2026-06-10', proration: 'daily' }), [], '2026-12-31');
    expect(p.map(x => [x.start, x.end, x.due])).toEqual([
      ['2026-04-16', '2026-04-30', '2026-04-16'], // never due before move-in
      ['2026-05-01', '2026-05-31', '2026-05-05'],
      ['2026-06-01', '2026-06-10', '2026-06-05'],
    ]);
    expect(p[0].rent).toBe(600_000); // 15 of 30 days
    expect(p[1].rent).toBe(1_200_000);
    expect(p[2].rent).toBe(400_000); // 10 of 30 days
    expect(p[0].partial && p[2].partial && !p[1].partial).toBe(true);
  });

  it('bills a partial period in full by default', () => {
    const p = periodsFor(terms({ start_date: '2026-04-16' }), [], '2026-04-30');
    expect(p).toHaveLength(1);
    expect(p[0].rent).toBe(1_200_000);
    expect(p[0].partial).toBe(true);
  });

  it('runs move-in cycles from the move-in day, clamping short months', () => {
    const p = periodsFor(terms({ billing_cycle_type: 'move_in_date', start_date: '2028-01-31' }), [], '2028-04-30');
    expect(p.map(x => [x.start, x.end])).toEqual([
      ['2028-01-31', '2028-02-28'],
      ['2028-02-29', '2028-03-30'],
      ['2028-03-31', '2028-04-29'],
      ['2028-04-30', '2028-05-30'],
    ]);
  });

  it('bills weekly periods', () => {
    const p = periodsFor(terms({ billing_frequency: 'weekly', monthly_rent: 300_000, start_date: '2026-12-01' }), [], '2026-12-20');
    expect(p.map(x => x.start)).toEqual(['2026-12-01', '2026-12-08', '2026-12-15']);
    expect(p.map(x => x.end)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21']);
  });

  it('uses the rent revision effective at each period start', () => {
    const rev = [{ effective_date: '2026-03-01', monthly_rent: 1_300_000, deleted_at: null }];
    const p = periodsFor(terms(), rev, '2026-04-10');
    expect(p.map(x => x.rent)).toEqual([1_200_000, 1_200_000, 1_300_000, 1_300_000]);
  });

  it('starts at the first billing date and stops when the agreement ends', () => {
    const p = periodsFor(terms({ first_billing_date: '2026-02-01', ended_on: '2026-03-31' }), [], '2026-12-31');
    expect(p.map(x => x.start)).toEqual(['2026-02-01', '2026-03-01']);
    expect(periodsFor(terms({ status: 'draft' }), [], '2026-12-31')).toEqual([]);
  });

  it('never generates a period twice', () => {
    const t = terms();
    const first = missingPeriods(t, [], new Set(), '2026-02-20');
    expect(first).toHaveLength(2); // Jan + Feb (Mar 5 is beyond 10 days)
    const again = missingPeriods(t, [], new Set(first.map(p => p.key)), '2026-02-26');
    expect(again.map(p => p.start)).toEqual(['2026-03-01']); // Mar 5 now within 10 days
    expect(missingPeriods(t, [], new Set([...first, ...again].map(p => p.key)), '2026-02-26')).toEqual([]);
  });
});

describe('rent payments', () => {
  it('allocates oldest first and keeps the rest as advance', () => {
    const r = allocatePayment(1_500_000, [
      { id: 'feb', due_date: '2026-02-05', outstanding: 1_000_000 },
      { id: 'jan', due_date: '2026-01-05', outstanding: 400_000 },
      { id: 'paid', due_date: '2025-12-05', outstanding: 0 },
    ]);
    expect(r.allocations).toEqual([{ due_id: 'jan', amount: 400_000 }, { due_id: 'feb', amount: 1_000_000 }]);
    expect(r.unallocated).toBe(100_000);
  });

  it('counts each payment once: outstanding = due − allocated', () => {
    const dues = [due({ id: 'd1' }), due({ id: 'd2', due_date: '2026-02-05', late_fee: 50_000 }), due({ id: 'd3', status: 'waived' })];
    const payments = [
      pay({ id: 'p1', amount: 1_200_000 }),
      pay({ id: 'p2', amount: 300_000, status: 'reversed' }),
      pay({ id: 'p3', amount: 500_000, entry_type: 'reference', verification: 'unverified' }),
    ];
    const allocations = [alloc('p1', 'd1', 1_000_000), alloc('p1', 'd2', 200_000), alloc('p2', 'd2', 300_000, true)];
    const b = agreementBalance(dues, allocations, payments);
    expect(b.totalDue).toBe(2_050_000);
    expect(b.allocated).toBe(1_200_000);
    expect(b.outstanding).toBe(850_000);
    expect(b.received).toBe(1_200_000);
    expect(b.unallocated).toBe(0);
    expect(b.pending).toBe(500_000);
  });

  it('labels due states', () => {
    const d = due({ due_date: '2026-01-05' });
    expect(dueState(d, 0, '2026-01-01')).toBe('upcoming');
    expect(dueState(d, 0, '2026-01-05')).toBe('due');
    expect(dueState(d, 0, '2026-01-08', 5)).toBe('due');
    expect(dueState(d, 0, '2026-01-11', 5)).toBe('overdue');
    expect(dueState(d, 400_000, '2026-01-06', 5)).toBe('partial');
    expect(dueState(d, 1_000_000, '2026-03-01')).toBe('paid');
    expect(dueState(due({ status: 'waived' }), 0, '2026-03-01')).toBe('waived');
  });

  it('only suggests a late fee after the grace period', () => {
    const t = { late_fee_type: 'per_day' as const, late_fee_amount: 10_000, late_fee_percent_bps: 0, grace_days: 3 };
    expect(suggestedLateFee(t, { due_date: '2026-01-05' }, 1_000_000, '2026-01-08')).toBe(0);
    expect(suggestedLateFee(t, { due_date: '2026-01-05' }, 1_000_000, '2026-01-12')).toBe(40_000);
    expect(suggestedLateFee({ ...t, late_fee_type: 'percent', late_fee_percent_bps: 200 }, { due_date: '2026-01-05' }, 1_000_000, '2026-01-12')).toBe(20_000);
    expect(suggestedLateFee(t, { due_date: '2026-01-05' }, 0, '2026-02-12')).toBe(0);
  });
});

describe('tenant shares', () => {
  const links = [
    { tenant_id: 't1', is_primary: false, rent_share_amount: null, rent_share_bps: 4000 },
    { tenant_id: 't2', is_primary: true, rent_share_amount: null, rent_share_bps: 6000 },
  ];
  it('splits joint, equal and custom', () => {
    expect(splitShares(1_000_001, 'joint', links).map(s => s.share)).toEqual([null, null]);
    expect(splitShares(1_000_001, 'equal', links).map(s => s.share)).toEqual([500_000, 500_001]);
    expect(splitShares(1_000_000, 'custom', links).map(s => s.share)).toEqual([400_000, 600_000]);
  });
  it('checks custom splits add up', () => {
    expect(customSplitError(1_000_000, links)).toBeNull();
    expect(customSplitError(1_000_000, [{ rent_share_amount: null, rent_share_bps: 5000 }])).toContain('50%');
    expect(customSplitError(1_000_000, [{ rent_share_amount: 600_000, rent_share_bps: null }, { rent_share_amount: 400_000, rent_share_bps: null }])).toBeNull();
    expect(customSplitError(1_000_000, [{ rent_share_amount: 600_000, rent_share_bps: null }, { rent_share_amount: null, rent_share_bps: 4000 }])).not.toBeNull();
  });
});

describe('agreement checks', () => {
  const base = { monthly_rent: 1_000_000, rent_due_day: 5, start_date: '2026-01-01', end_date: null, first_billing_date: null, grace_days: 3,
    late_fee_type: 'none' as const, late_fee_amount: 0, late_fee_percent_bps: 0, deposit_amount: 0, deposit_received: 0 };
  it('accepts sound terms and rejects broken ones', () => {
    expect(agreementError(base)).toBeNull();
    expect(agreementError({ ...base, monthly_rent: 0 })).not.toBeNull();
    expect(agreementError({ ...base, end_date: '2025-12-01' })).not.toBeNull();
    expect(agreementError({ ...base, rent_due_day: 32 })).not.toBeNull();
    expect(agreementError({ ...base, late_fee_type: 'flat' })).not.toBeNull();
  });
});
