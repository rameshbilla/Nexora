import { ChitFund, ChitInstallment } from '../models/domain';
import { chitDashboard, chitError, chitSchedule, chitSummary, defaultEndDate, dueDateOf, installmentError } from './chit';

const chit = (o: Partial<ChitFund> = {}): ChitFund =>
  ({
    id: 'c1',
    user_id: 'u',
    created_at: '',
    updated_at: '',
    name: 'Office chit',
    organizer: 'Sri Chits',
    chit_value: 100_000_00,
    months: 10,
    installment: 10_000_00,
    start_date: '2026-01-10',
    end_date: '2026-10-05',
    due_day: 5,
    members: 10,
    my_member_no: 3,
    payout_month: null,
    payout_amount: null,
    payout_date: null,
    auction_notes: '',
    notes: '',
    remind_days: [3, 0],
    reminders_on: true,
    closed: false,
    ...o,
  }) as ChitFund;

const inst = (month_no: number, o: Partial<ChitInstallment> = {}): ChitInstallment =>
  ({ id: `i${month_no}`, user_id: 'u', created_at: '', updated_at: '', chit_id: 'c1', month_no, due_date: dueDateOf(chit(), month_no), amount_due: 10_000_00, dividend: 0, paid_amount: 10_000_00, paid_on: '2026-01-05', payment_mode: 'upi', reference: null, notes: '', ...o }) as ChitInstallment;

describe('chit funds', () => {
  it('builds the monthly due dates from the start month and due day', () => {
    expect(dueDateOf(chit(), 1)).toBe('2026-01-05');
    expect(dueDateOf(chit(), 2)).toBe('2026-02-05');
    expect(dueDateOf(chit({ due_day: 31 }), 2)).toBe('2026-02-28');
    expect(defaultEndDate(chit())).toBe('2026-10-05');
  });

  it('marks months paid, part paid, overdue, due soon and pending', () => {
    const rows = [inst(1), inst(2, { paid_amount: 4_000_00, paid_on: '2026-02-05' })];
    const s = chitSchedule(chit(), rows, '2026-03-01');
    expect(s.map((r) => r.status).slice(0, 4)).toEqual(['paid', 'overdue', 'due_soon', 'upcoming']);
    expect(chitSchedule(chit(), rows, '2026-02-03')[1].status).toBe('partial');
  });

  it('a dividend lowers what is due that month', () => {
    const rows = [inst(1, { dividend: 1_500_00, amount_due: 8_500_00, paid_amount: 8_500_00 })];
    const sum = chitSummary(chit(), rows, '2026-01-20');
    expect(sum.paidCount).toBe(1);
    expect(sum.totalPaid).toBe(8_500_00);
    expect(sum.totalDividend).toBe(1_500_00);
    expect(sum.remaining).toBe(9 * 10_000_00);
    expect(sum.next?.month).toBe(2);
  });

  it('totals overdue months and the net after the payout', () => {
    const sum = chitSummary(chit({ payout_amount: 85_000_00, payout_month: 3 }), [inst(1), inst(2)], '2026-04-10');
    expect(sum.overdueCount).toBe(2);
    expect(sum.overdueAmount).toBe(20_000_00);
    expect(sum.net).toBe(85_000_00 - 20_000_00);
    expect(sum.next?.month).toBe(5);
  });

  it('is completed when every month is paid or it is closed', () => {
    const all = Array.from({ length: 10 }, (_, i) => inst(i + 1));
    expect(chitSummary(chit(), all, '2026-12-01').completed).toBe(true);
    expect(chitSummary(chit({ closed: true }), [], '2026-01-01').completed).toBe(true);
  });

  it('dashboard adds up active chits and lists upcoming payments', () => {
    const second = chit({ id: 'c2', name: 'Family chit', installment: 5_000_00, chit_value: 50_000_00 });
    const done = chit({ id: 'c3', closed: true });
    const d = chitDashboard([chit(), second, done], [inst(1)], '2026-01-20', 20);
    expect(d.active).toBe(2);
    expect(d.completed).toBe(1);
    expect(d.totalValue).toBe(150_000_00);
    expect(d.monthlyCommitment).toBe(15_000_00);
    expect(d.installmentsPaid).toBe(1);
    expect(d.upcoming.map((u) => `${u.chit.id}:${u.row.month}`)).toEqual(['c2:1', 'c1:2', 'c2:2']);
    expect(d.overdue).toBe(1);
  });

  it('validates the chit and a month entry', () => {
    const ok = { name: 'A', chit_value: 100, months: 10, installment: 10, start_date: '2026-01-01', end_date: '2026-10-01', due_day: 5, members: 10, my_member_no: 2, payout_month: null };
    expect(chitError(ok)).toBeNull();
    expect(chitError({ ...ok, installment: 1000 })).toMatch(/more than the chit value/);
    expect(chitError({ ...ok, my_member_no: 11 })).toMatch(/member number/);
    expect(chitError({ ...ok, payout_month: 11 })).toMatch(/payout month/);
    expect(installmentError({ installment: 100 }, { dividend: 200, paid: 0, paidOn: null }, '2026-01-01')).toMatch(/dividend/);
    expect(installmentError({ installment: 100 }, { dividend: 0, paid: 100, paidOn: null }, '2026-01-01')).toMatch(/date/);
    expect(installmentError({ installment: 100 }, { dividend: 0, paid: 100, paidOn: '2026-02-01' }, '2026-01-01')).toMatch(/future/);
  });
});
