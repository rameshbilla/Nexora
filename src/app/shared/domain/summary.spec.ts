import { Expense } from '../models/domain';
import { bucketBars, dailyBars, estimatedBalance, monthSummary } from './summary';
import { txn } from './testing/factories';

describe('summary', () => {
  const april = new Date(2026, 3, 1);
  const list = [
    txn({ direction: 'credit', amount: 75_000_00, txn_at: new Date(2026, 3, 25, 10).toISOString() }),
    txn({ direction: 'debit', amount: 2_499_00, txn_at: new Date(2026, 3, 24, 10).toISOString() }),
    txn({ direction: 'debit', amount: 5_000_00, is_self_transfer: true, txn_at: new Date(2026, 3, 20, 10).toISOString() }),
    txn({ direction: 'debit', amount: 999_00, status: 'suggested', txn_at: new Date(2026, 3, 21, 10).toISOString() }),
    txn({ direction: 'debit', amount: 1_000_00, txn_at: new Date(2026, 2, 21, 10).toISOString() }),
  ];
  const cash = [{ amount: 300_00, spent_on: '2026-04-05', deleted_at: null } as Expense];

  it('excludes self-transfers and rejected rows; includes to-review rows and cash expenses', () => {
    const s = monthSummary(april, [...list, txn({ direction: 'debit', amount: 50_00, status: 'rejected', txn_at: new Date(2026, 3, 22, 10).toISOString() })], cash);
    expect(s.income).toBe(75_000_00);
    expect(s.expenses).toBe(2_499_00 + 999_00 + 300_00);
    expect(s.savings).toBe(75_000_00 - 3_798_00);
    expect(s.expenseChangePct).toBe(279.8);
  });

  it('builds daily bars and buckets them', () => {
    const bars = dailyBars(april, list);
    expect(bars).toHaveLength(30);
    expect(bars[24].income).toBe(75_000_00);
    const b = bucketBars(bars, 15);
    expect(b).toHaveLength(15);
    expect(b.reduce((s, x) => s + x.expense, 0)).toBe(2_499_00 + 999_00);
  });

  it('estimates balance from opening balance and countable rows', () => {
    expect(estimatedBalance(list, 10_000_00)).toBe(10_000_00 + 75_000_00 - 2_499_00 - 1_000_00);
  });
});
