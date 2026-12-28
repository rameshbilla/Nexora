import { LoanSplit } from '../models/domain';
import { allocate, splitError, splitView } from './loan-split';
import { loan } from './testing/factories';

const split = (p: Partial<LoanSplit> = {}): LoanSplit => ({
  method: 'equal',
  from: '2026-02-01',
  people: [
    { id: 'me', name: 'You', self: true, weight: 1 },
    { id: 'a', name: 'Asha', self: false, weight: 1 },
    { id: 'b', name: 'Ravi', self: false, weight: 1 },
  ],
  payments: [],
  ...p,
});

describe('loan split', () => {
  it('always adds up to the total', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1_000_01, [7000, 3000]).reduce((a, b) => a + b)).toBe(1_000_01);
    expect(allocate(500, [0, 0])).toEqual([0, 0]);
  });

  it('counts only EMIs due since the split started, and what was paid back', () => {
    const l = loan({ start_date: '2025-12-10', emi_day: 5, tenure_months: 12, emi_amount: 9_000_00, outstanding: 90_000_00 });
    const v = splitView(l, split({ payments: [{ id: 'p', person_id: 'a', paid_on: '2026-02-06', amount: 7_000_00 }] }), '2026-03-05');
    expect(v.emis).toBe(2); // 5 Feb and 5 Mar; 5 Jan is before the split
    expect(v.mine).toMatchObject({ emi: 3_000_00, outstanding: 30_000_00, balance: 0 });
    expect(v.shares.map((s) => s.balance)).toEqual([0, -1_000_00, 6_000_00]);
    expect(v.toCollect).toBe(6_000_00); // Asha's advance does not reduce what Ravi owes
  });

  it('stops counting when the loan ends', () => {
    const l = loan({ start_date: '2026-01-10', emi_day: 5, tenure_months: 3, emi_amount: 300 });
    expect(splitView(l, split(), '2030-01-01').emis).toBe(3);
  });

  it('checks shares and names', () => {
    const p = (a: number | null, b: number | null, name = 'Asha') => [{ name: 'You', self: true, weight: a }, { name, self: false, weight: b }];
    expect(splitError('equal', p(null, null), 100)).toBeNull();
    expect(splitError('percent', p(6000, 4000), 100)).toBeNull();
    expect(splitError('percent', p(6000, 3000), 100)).toContain('90%');
    expect(splitError('amount', p(0, 500), 500)).toBeNull();
    expect(splitError('amount', p(500, 0), 500)).toContain('above zero');
    expect(splitError('percent', p(null, 100), 100)).toContain('percentage');
    expect(splitError('equal', p(1, 1, ' you '), 100)).toContain('same name');
    expect(splitError('equal', p(1, 1).slice(0, 1), 100)).toContain('at least one');
  });
});
