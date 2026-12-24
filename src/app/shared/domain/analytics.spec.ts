import { Transaction, TransactionCategory } from '../models/domain';
import { changeVsPrevious, donutArcs, incomeBreakdown, monthSeries, spendBreakdown, topPayees, wholePercents } from './analytics';
import { goalLook } from './goal-look';

const cat = (id: string, name: string): TransactionCategory => ({ id, user_id: null, name, kind: 'expense', icon: 'pricetag-outline', color: 'blue' });
let n = 0;
const tx = (at: string, direction: 'debit' | 'credit', rupees: number, category: string | null, counterparty = 'Shop', over: Partial<Transaction> = {}): Transaction =>
  ({
    id: `t${++n}`, user_id: 'u', created_at: at, updated_at: at, deleted_at: null, bank_account_id: null, direction, amount: rupees * 100, txn_at: at,
    channel: 'upi', counterparty, description: counterparty, reference: null, category_id: category, is_self_transfer: false, source: 'manual',
    source_message_id: null, status: 'confirmed', dedupe_key: `k${n}`, ...over,
  }) as Transaction;

const cats = ['food', 'shop', 'bills', 'fun', 'travel', 'health', 'edu'].map((c) => cat(c, c));
const dec = new Date(2026, 11, 1);

describe('analytics', () => {
  it('whole percents add up to 100', () => {
    expect(wholePercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(wholePercents([0, 0])).toEqual([0, 0]);
  });

  it('spending by category: top 5 and Others, ignoring transfers and rejected', () => {
    const t = [
      ...['food', 'shop', 'bills', 'fun', 'travel', 'health', 'edu'].map((c, i) => tx('2026-12-05T10:00:00', 'debit', 700 - i * 100, c)),
      tx('2026-12-06T10:00:00', 'debit', 9999, 'food', 'Me', { is_self_transfer: true }),
      tx('2026-12-06T10:00:00', 'debit', 9999, 'food', 'X', { status: 'rejected' }),
      tx('2026-11-06T10:00:00', 'debit', 9999, 'food'),
    ];
    const b = spendBreakdown(dec, t, [], cats);
    expect(b.total).toBe(2800_00);
    expect(b.slices.map((s) => s.name)).toEqual(['food', 'shop', 'bills', 'fun', 'travel', 'Others']);
    expect(b.slices[5].amount).toBe(300_00);
    expect(b.slices.reduce((s, x) => s + x.pct, 0)).toBe(100);
    expect(b.slices[0].count).toBe(1);
  });

  it('income by category, uncategorized as Other income', () => {
    const b = incomeBreakdown(dec, [tx('2026-12-01T09:00:00', 'credit', 50000, null, 'Employer')], cats);
    expect(b.slices[0].name).toBe('Other income');
    expect(b.total).toBe(50000_00);
  });

  it('12 months, oldest first, with the change vs the month before', () => {
    const t = [tx('2026-12-02T10:00:00', 'debit', 1500, 'food'), tx('2026-11-02T10:00:00', 'debit', 1000, 'food'), tx('2026-12-03T10:00:00', 'credit', 500, null)];
    const s = monthSeries(new Date(2026, 11, 20), 12, t, [{ id: 'e', user_id: 'u', created_at: '', updated_at: '', deleted_at: null, amount: 500_00, spent_on: '2026-12-04', category_id: null, note: '' } as never]);
    expect(s.length).toBe(12);
    expect(s[0].label).toBe('Jan');
    expect(s[11].expense).toBe(2000_00);
    expect(s[11].income).toBe(500_00);
    expect(changeVsPrevious(s, 'expense')).toBe(100);
  });

  it('top payees', () => {
    const t = [tx('2026-12-02T10:00:00', 'debit', 100, null, 'Swiggy'), tx('2026-12-03T10:00:00', 'debit', 300, null, 'swiggy'), tx('2026-12-03T10:00:00', 'debit', 200, null, 'Uber')];
    const p = topPayees(dec, 'debit', t);
    expect(p[0]).toEqual({ name: 'Swiggy', amount: 400_00, count: 2 });
    expect(p[1].name).toBe('Uber');
  });

  it('donut arcs cover the circle in order', () => {
    const arcs = donutArcs([{ amount: 1 }, { amount: 3 }], 400, 0);
    expect(arcs).toEqual([{ len: 100, rotate: -90 }, { len: 300, rotate: 0 }]);
    expect(donutArcs([], 400)).toEqual([]);
  });

  it('goal looks come from the name', () => {
    expect(goalLook('New Car').emoji).toBe('🚗');
    expect(goalLook('Dream house').emoji).toBe('🏡');
    expect(goalLook('Europe trip').emoji).toBe('✈️');
    expect(goalLook('Emergency fund').emoji).toBe('🐷');
    expect(goalLook('Something').emoji).toBe('🎯');
  });
});
