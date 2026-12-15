import { Expense, Transaction, TransactionCategory } from '../models/domain';
import { categoryBreakdown, channelFor, defaultReportBy, filterEntries, methodOf, moneyError, NO_MONEY_FILTERS, periodRange, reportRows, toEntries, totals } from './money-manager';

const tx = (o: Partial<Transaction>): Transaction =>
  ({
    id: Math.random().toString(36).slice(2),
    user_id: 'u',
    created_at: '',
    updated_at: '',
    bank_account_id: null,
    direction: 'debit',
    amount: 100_00,
    txn_at: '2026-12-10T10:00:00',
    channel: 'upi',
    counterparty: 'Shop',
    description: 'Shop',
    reference: null,
    category_id: null,
    is_self_transfer: false,
    source: 'manual',
    source_message_id: null,
    status: 'confirmed',
    dedupe_key: 'k',
    ...o,
  }) as Transaction;

const cats: TransactionCategory[] = [
  { id: 'food', user_id: null, name: 'Food & Dining', kind: 'expense', icon: 'restaurant-outline', color: 'orange' },
  { id: 'groc', user_id: null, name: 'Groceries', kind: 'expense', icon: 'basket-outline', color: 'green' },
];

describe('money manager', () => {
  it('works out period ranges (weeks start Monday)', () => {
    expect(periodRange('today', '2026-12-15')).toEqual({ from: '2026-12-15', to: '2026-12-15' });
    expect(periodRange('week', '2026-12-15')).toEqual({ from: '2026-12-14', to: '2026-12-15' }); // Tue → Mon
    expect(periodRange('month', '2026-12-15')).toEqual({ from: '2026-12-01', to: '2026-12-15' });
    expect(periodRange('last_month', '2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('year', '2026-12-15')).toEqual({ from: '2026-01-01', to: '2026-12-15' });
    expect(periodRange('custom', '2026-12-15', { from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('maps channels to the four payment methods and back', () => {
    expect(methodOf('card')).toBe('bank');
    expect(methodOf('neft')).toBe('bank');
    expect(channelFor('bank', 'card')).toBe('card');
    expect(channelFor('upi', 'card')).toBe('upi');
    expect(channelFor('bank')).toBe('netbanking');
  });

  it('totals match the Finance tab: transfers and rejected rows are left out', () => {
    const list = toEntries(
      [
        tx({ direction: 'credit', amount: 50_000_00, counterparty: 'Salary' }),
        tx({ amount: 1_200_00, category_id: 'food' }),
        tx({ amount: 800_00, category_id: 'groc' }),
        tx({ amount: 9_999_00, status: 'rejected' }),
        tx({ amount: 5_000_00, is_self_transfer: true, reference: 'transfer:g1' }),
      ],
      [{ id: 'e1', user_id: 'u', created_at: '', updated_at: '', amount: 200_00, spent_on: '2026-12-09', category_id: 'food', payment_mode: 'cash', note: 'Tea' } as Expense],
    );
    expect(list).toHaveLength(5);
    expect(list.find((e) => e.type === 'transfer')?.transferGroup).toBe('g1');
    const t = totals(list);
    expect(t).toEqual({ income: 50_000_00, expense: 2_200_00, savings: 47_800_00, savingsRate: 96, count: 4 });
    const cat = categoryBreakdown(list, cats);
    expect(cat.map((c) => [c.name, c.amount])).toEqual([
      ['Food & Dining', 1_400_00],
      ['Groceries', 800_00],
    ]);
    expect(cat[0].pct).toBeCloseTo(63.6, 1);
  });

  it('filters by date, type, category, method, amount and words', () => {
    const list = toEntries([
      tx({ amount: 1_200_00, counterparty: 'Swiggy', category_id: 'food', txn_at: '2026-12-10T10:00:00' }),
      tx({ amount: 800_00, counterparty: 'More Supermarket', category_id: 'groc', channel: 'cash', txn_at: '2026-12-11T10:00:00' }),
      tx({ direction: 'credit', amount: 50_000_00, counterparty: 'Salary', txn_at: '2026-11-30T10:00:00' }),
    ]);
    const dec = { from: '2026-12-01', to: '2026-12-31' };
    const name = (id: string | null) => cats.find((c) => c.id === id)?.name ?? '';
    expect(filterEntries(list, dec, NO_MONEY_FILTERS)).toHaveLength(2);
    expect(filterEntries(list, dec, { ...NO_MONEY_FILTERS, method: 'cash' })[0].title).toBe('More Supermarket');
    expect(filterEntries(list, dec, { ...NO_MONEY_FILTERS, min: 1_000_00 })[0].title).toBe('Swiggy');
    expect(filterEntries(list, dec, { ...NO_MONEY_FILTERS, query: 'groceries' }, name)[0].title).toBe('More Supermarket');
    expect(filterEntries(list, dec, { ...NO_MONEY_FILTERS, query: '1,200' })[0].title).toBe('Swiggy');
    expect(filterEntries(list, { from: '2026-11-01', to: '2026-12-31' }, { ...NO_MONEY_FILTERS, type: 'income' })).toHaveLength(1);
  });

  it('groups reports by day, week or month, including empty buckets', () => {
    const list = toEntries([tx({ amount: 100_00, txn_at: '2026-12-01T10:00:00' }), tx({ direction: 'credit', amount: 500_00, txn_at: '2026-12-09T10:00:00' })]);
    const r = { from: '2026-12-01', to: '2026-12-14' };
    expect(reportRows(list, r, 'day')).toHaveLength(14);
    const weeks = reportRows(list, r, 'week');
    expect(weeks.map((w) => [w.key, w.income, w.expense])).toEqual([
      ['2026-11-30', 0, 100_00],
      ['2026-12-07', 500_00, 0],
      ['2026-12-14', 0, 0],
    ]);
    expect(defaultReportBy({ from: '2026-01-01', to: '2026-12-31' })).toBe('month');
  });

  it('validates the form, including transfers', () => {
    const ok = { type: 'expense' as const, amount: 100, date: '2026-12-15', title: 'Tea', fromAccount: null, toAccount: null };
    expect(moneyError(ok, '2026-12-15')).toBeNull();
    expect(moneyError({ ...ok, amount: null }, '2026-12-15')).toMatch(/amount/);
    expect(moneyError({ ...ok, date: '2026-12-20' }, '2026-12-15')).toMatch(/future/);
    expect(moneyError({ ...ok, type: 'transfer', fromAccount: 'a', toAccount: 'a' }, '2026-12-15')).toMatch(/different/);
    expect(moneyError({ ...ok, type: 'transfer', fromAccount: 'a', toAccount: 'b', title: '' }, '2026-12-15')).toBeNull();
  });
});
