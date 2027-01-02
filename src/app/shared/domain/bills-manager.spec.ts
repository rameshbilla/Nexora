import { BillCategory, BillDailyEntry, BillTemplate } from '../models/domain';
import { computeBillStatus } from './bill-status';
import {
  billAnalytics, billTotals, categoryOf, createUntil, cycleAmount, cycleDate, cyclesBetween, dailyMonths, DEFAULT_BILL_CATEGORIES, defaultCategoryRows, entryAmount, filterBills, missingCycles,
  missingDays, moneyCategoryFor, nextCycle, parseQty, pendingOf,
} from './bills-manager';
import { buildDueEvents } from './calendar-events';
import { buildReminderDrafts } from './reminders';
import { bill, payment } from './testing/factories';

const base = { user_id: 'u1', created_at: '', updated_at: '', deleted_at: null };
const tpl = (p: Partial<BillTemplate> = {}): BillTemplate => ({
  ...base, id: 't1', name: 'Power', category_id: null, bill_type: 'electricity', provider: 'P', consumer_ref_last4: null, frequency: 'monthly', interval_count: 1, interval_unit: 'month',
  start_date: '2027-01-31', first_due_date: '2027-01-31', end_date: null, amount_type: 'fixed', amount: 500_00, payment_method: null, autopay: false, notes: '', status: 'active', remind_on: true,
  remind_days: [3, 0], unit: '', default_qty: null, unit_price: null, auto_entries: false, due_after_days: 5, generated_until: null, ...p,
});
const cats: BillCategory[] = defaultCategoryRows().map((c, i) => ({ ...base, ...c, id: `c${i}` }));
const today = new Date(2027, 0, 15);
const view = (b: Parameters<typeof bill>[0], pays: number[] = []) => {
  const x = bill({ recurrence: 'none', ...b });
  return computeBillStatus(x, pays.map((a) => payment({ bill_id: x.id, paid_amount: a })), today);
};

describe('recurring cycles', () => {
  const dates = (t: BillTemplate, until: string) => cyclesBetween(t, null, until).map((c) => c.billing);

  it('keeps the 31st: short months use their last day, then it returns', () => {
    expect(dates(tpl(), '2027-05-31')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
    expect(cycleDate('2028-01-31', tpl(), 1)).toBe('2028-02-29');
  });
  it('a yearly bill on 29 Feb comes back to the 29th in leap years', () => {
    const t = tpl({ frequency: 'yearly', start_date: '2028-02-29', first_due_date: '2028-02-29' });
    expect(dates(t, '2032-12-31')).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  });
  it('supports every frequency', () => {
    const on = (p: Partial<BillTemplate>) => cycleDate('2027-01-15', tpl(p), 2);
    expect(on({ frequency: 'weekly' })).toBe('2027-01-29');
    expect(on({ frequency: 'bimonthly' })).toBe('2027-05-15');
    expect(on({ frequency: 'quarterly' })).toBe('2027-07-15');
    expect(on({ frequency: 'half_yearly' })).toBe('2028-01-15');
    expect(on({ frequency: 'custom', interval_count: 10, interval_unit: 'day' })).toBe('2027-02-04');
    expect(on({ frequency: 'custom', interval_count: 3, interval_unit: 'week' })).toBe('2027-02-26');
    expect(on({ frequency: 'custom', interval_count: 5, interval_unit: 'month' })).toBe('2027-11-15');
  });
  it('the due date follows its own day every month', () => {
    const t = tpl({ start_date: '2027-01-20', first_due_date: '2027-02-05' });
    expect(cyclesBetween(t, null, '2027-04-30').map((c) => c.due)).toEqual(['2027-02-05', '2027-03-05', '2027-04-05']);
  });
  it('stops at the end date', () => {
    expect(dates(tpl({ end_date: '2027-03-15' }), '2027-12-31')).toEqual(['2027-01-31', '2027-02-28']);
  });
  it('creates only what is missing, never for paused or stopped ones', () => {
    const t = tpl({ start_date: '2027-01-05', first_due_date: '2027-01-10', generated_until: '2027-01-05' });
    expect(missingCycles(t, [], '2027-01-15')).toEqual([]);
    expect(missingCycles(t, [], '2027-02-01').map((c) => c.due)).toEqual(['2027-02-10']);
    expect(missingCycles({ ...t, status: 'paused' }, [], '2027-02-01')).toEqual([]);
    expect(missingCycles({ ...t, status: 'stopped' }, [], '2027-02-01')).toEqual([]);
    expect(nextCycle(t)).toEqual({ billing: '2027-02-05', due: '2027-02-10' });
  });
  it('moving the day of an existing cycle does not add a second bill for it', () => {
    const t = tpl({ start_date: '2027-01-08', first_due_date: '2027-01-12', generated_until: '2027-01-05' });
    expect(missingCycles(t, [bill({ template_id: 't1', due_date: '2027-01-10' })], '2027-01-15')).toEqual([]);
  });
  it('looks at least 10 days ahead and to the end of the month', () => {
    expect(createUntil('2027-01-05')).toBe('2027-01-31');
    expect(createUntil('2027-01-28')).toBe('2027-02-07');
  });
  it('a variable bill starts from the last real amount, as an estimate', () => {
    const t = tpl({ amount_type: 'variable', amount: 100_00 });
    expect(cycleAmount(t, [])).toEqual({ amount: 100_00, estimated: true });
    const old = [bill({ template_id: 't1', due_date: '2027-01-01', expected_amount: 720_00 }), bill({ template_id: 't1', due_date: '2027-02-01', expected_amount: 1_00, amount_estimated: true })];
    expect(cycleAmount(t, old)).toEqual({ amount: 720_00, estimated: true });
  });
});

describe('daily items', () => {
  it('amount = quantity × price', () => {
    expect(entryAmount(1.5, 60_00)).toBe(90_00);
    expect(entryAmount(0.5, 60_50)).toBe(30_25);
    expect(entryAmount(0.333, 50_55)).toBe(1683);
    expect(entryAmount(1.005, 100_00)).toBe(100_50);
    expect([parseQty('1.5'), parseQty('0'), parseQty('-1'), parseQty('1.2345'), parseQty('abc')]).toEqual([1.5, null, null, null, null]);
  });
  it('adds up days, litres and money per month without rounding drift', () => {
    const e = (entry_date: string, quantity: number, amount: number): BillDailyEntry => ({ ...base, id: entry_date, template_id: 't', bill_id: null, entry_date, quantity, unit_price: 60_00, amount, vendor: '', notes: '', dedupe_key: null });
    expect(dailyMonths([e('2027-01-01', 0.1, 6_00), e('2027-01-02', 0.2, 12_00), e('2027-02-01', 1, 60_00)])).toEqual([
      { ym: '2027-02', days: 1, quantity: 1, amount: 60_00 },
      { ym: '2027-01', days: 2, quantity: 0.3, amount: 18_00 },
    ]);
  });
  it('fills the days since the last one only', () => {
    const t = tpl({ frequency: 'daily', auto_entries: true, start_date: '2027-01-01', generated_until: '2027-01-12' });
    expect(missingDays(t, '2027-01-15')).toEqual(['2027-01-13', '2027-01-14', '2027-01-15']);
    expect(missingDays({ ...t, auto_entries: false }, '2027-01-15')).toEqual([]);
    expect(missingDays({ ...t, status: 'paused' }, '2027-01-15')).toEqual([]);
  });
});

describe('totals and filters', () => {
  const list = [
    view({ name: 'A', expected_amount: 1000_00, due_date: '2027-01-10' }, [400_00]),
    view({ name: 'B', expected_amount: 500_00, due_date: '2027-01-20' }, [300_00, 200_00]),
    view({ name: 'C', expected_amount: 250_00, due_date: '2027-01-25', bill_type: 'water' }),
    view({ name: 'D', expected_amount: 900_00, due_date: '2027-01-05', cancelled_at: '2027-01-02' }),
  ];
  it('splits paid, pending and overdue; cancelled bills count for nothing', () => {
    expect(billTotals(list)).toEqual({ count: 3, total: 1750_00, paid: 900_00, pending: 850_00, overdue: 600_00, paidCount: 1, pendingCount: 1, overdueCount: 1, cancelledCount: 1, pct: 51 });
  });
  it('a partly paid bill keeps its remaining balance; cancelled is not paid', () => {
    expect([list[0].status, pendingOf(list[0])]).toEqual(['partially_paid', 600_00]);
    expect([list[3].status, pendingOf(list[3])]).toEqual(['cancelled', 0]);
  });
  it('never shows 100% while anything is pending', () => {
    expect(billTotals([view({ expected_amount: 1000_00 }, [999_99])]).pct).toBe(99);
  });
  it('filters by month, category, status and text', () => {
    const names = (f: Parameters<typeof filterBills>[1]) => filterBills(list, f, cats).map((v) => v.bill.name);
    expect(names({ status: 'overdue' })).toEqual(['A']);
    expect(names({ status: 'partially_paid' })).toEqual(['A']);
    expect(names({ status: 'unpaid' })).toEqual(['C']);
    expect(names({ status: 'cancelled' })).toEqual(['D']);
    expect(names({ categoryId: cats.find((c) => c.slug === 'water')!.id })).toEqual(['C']);
    expect(names({ from: '2027-01-15', to: '2027-01-22' })).toEqual(['B']);
    expect(names({ text: 'water' })).toEqual(['C']);
  });
  it('analytics add up to the bills in range', () => {
    const a = billAnalytics([...list, view({ name: 'E', expected_amount: 500_00, due_date: '2026-12-10', template_id: 't1' })], cats, '2026-11-01', '2027-01-31');
    expect(a.months).toEqual([{ ym: '2026-11', billed: 0, paid: 0 }, { ym: '2026-12', billed: 500_00, paid: 0 }, { ym: '2027-01', billed: 1750_00, paid: 900_00 }]);
    expect(a.years.map((y) => [y.year, y.billed])).toEqual([['2026', 500_00], ['2027', 1750_00]]);
    expect([a.recurring, a.oneTime]).toEqual([500_00, 1750_00]);
    expect(a.categories.reduce((s, c) => s + c.amount, 0)).toBe(a.totals.total);
    expect(a.trendPct).toBe(250);
  });
});

describe('categories', () => {
  it('has the 16 built-in ones and maps older bills to them', () => {
    expect(DEFAULT_BILL_CATEGORIES).toHaveLength(16);
    expect(categoryOf(bill({ bill_type: 'rent' }), cats)?.slug).toBe('house_rent');
  });
  it('picks a Daily Money category that exists', () => {
    expect(moneyCategoryFor(cats.find((c) => c.slug === 'electricity')!, ['Utilities', 'Electricity'])).toBe('Electricity');
    expect(moneyCategoryFor(cats.find((c) => c.slug === 'milk')!, ['Groceries'])).toBe('Groceries');
    expect(moneyCategoryFor({ slug: null, name: 'Gym' }, ['Gym', 'Other'])).toBe('Gym');
    expect(moneyCategoryFor({ slug: null, name: 'Gym' }, [])).toBeNull();
  });
});

describe('calendar and reminders', () => {
  const cal = (o: object) => buildDueEvents({ bills: [], billPayments: [], loans: [], policies: [], subscriptions: [], reminders: [], transactions: [], billCategories: cats, ...o }, new Date(2027, 0, 1), new Date(2027, 1, 28), today);
  it('shows category, amount still due and status once; cancelled bills are left out', () => {
    const b = bill({ id: 'X', name: 'Home power', category_id: cats[0].id, template_id: 't1', recurrence: 'none', due_date: '2027-01-20', expected_amount: 500_00 });
    const t = tpl({ start_date: '2027-01-20', first_due_date: '2027-01-20', generated_until: '2027-01-20', category_id: cats[0].id });
    const ev = cal({ bills: [b, bill({ cancelled_at: 'x', due_date: '2027-01-21' })], billPayments: [payment({ bill_id: 'X', paid_amount: 200_00 })], billTemplates: [t] });
    expect(ev.map((e) => [e.date, e.title, e.subtitle, e.amount])).toEqual([
      ['2027-01-20', 'Home power', 'Electricity Bill · Partly paid', 300_00],
      ['2027-02-20', 'Power', 'Electricity Bill · Expected bill', 500_00],
    ]);
    const paid = cal({ bills: [b], billPayments: [payment({ bill_id: 'X', paid_amount: 500_00 })] });
    expect(paid[0].status).toBe('paid');
  });
  it('uses the bill’s own reminder days, also after the due date, each once', () => {
    const v = view({ id: 'R', name: 'Rent', category_id: 'c', due_date: '2027-01-20', remind_days: [3, 0, -1] });
    const d = buildReminderDrafts({ bills: [v], loans: [], policies: [], subscriptions: [] }, [7], today);
    expect(d.map((x) => [x.remind_at.slice(0, 10), x.title])).toEqual([['2027-01-17', 'Rent'], ['2027-01-20', 'Rent'], ['2027-01-21', 'Rent is overdue'], ['2027-01-23', 'Rent is overdue'], ['2027-01-27', 'Rent is overdue']]);
    expect(new Set(d.map((x) => x.dedupe_key)).size).toBe(5);
  });
  it('no reminders when switched off, paid or cancelled', () => {
    const of = (v: ReturnType<typeof view>) => buildReminderDrafts({ bills: [v], loans: [], policies: [], subscriptions: [] }, [0], today).length;
    expect(of(view({ remind_on: false, due_date: '2027-01-20' }))).toBe(0);
    expect(of(view({ cancelled_at: 'x', due_date: '2027-01-20' }))).toBe(0);
    expect(of(view({ due_date: '2027-01-20', expected_amount: 100 }, [100]))).toBe(0);
    expect(of(view({ due_date: '2027-01-20' }))).toBe(1);
  });
});
