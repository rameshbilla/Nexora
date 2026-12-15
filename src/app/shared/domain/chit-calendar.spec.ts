import { ChitFund, ChitInstallment } from '../models/domain';
import { dueDateOf } from './chit';
import { chitDueEvents } from './chit-calendar';

const chit = (o: Partial<ChitFund> = {}): ChitFund =>
  ({
    id: 'c1', user_id: 'u', created_at: '', updated_at: '', deleted_at: null, name: 'Office', organizer: 'Sri Chits', chit_value: 300_000_00, months: 30, installment: 10_000_00,
    start_date: '2026-01-05', end_date: '2028-06-05', due_day: 5, members: 30, my_member_no: null, payout_month: null, payout_amount: null, payout_date: null,
    auction_notes: '', notes: '', remind_days: [3, 0], reminders_on: true, closed: false, ...o,
  }) as ChitFund;
const paid = (m: number, o: Partial<ChitInstallment> = {}): ChitInstallment =>
  ({ id: `i${m}`, user_id: 'u', created_at: '', updated_at: '', deleted_at: null, chit_id: 'c1', month_no: m, due_date: dueDateOf(chit(), m), amount_due: 9_500_00, dividend: 500_00, paid_amount: 9_500_00, paid_on: dueDateOf(chit(), m), payment_mode: 'upi', reference: null, notes: '', ...o }) as ChitInstallment;

describe('chits on the calendar', () => {
  const today = '2026-12-15';
  const rows = Array.from({ length: 11 }, (_, i) => paid(i + 1));

  it('shows every month of a 30-month chit on its due date, and nothing after the last month', () => {
    const ev = chitDueEvents([chit()], rows, '2025-01-01', '2030-12-31', today);
    expect(ev.length).toBe(30);
    expect(ev[0]).toMatchObject({ date: '2026-01-05', status: 'paid', amount: 9_500_00, kind: 'chit', link: '/chits/c1' });
    expect(ev.at(-1)).toMatchObject({ date: '2028-06-05', subtitle: 'Month 30 of 30', status: 'upcoming', amount: 10_000_00 });
  });

  it('unpaid months: overdue in the past, due today, upcoming later; part payments show what is left', () => {
    const r = [...rows, paid(12, { paid_amount: 4_000_00, amount_due: 10_000_00, dividend: 0 })];
    const ev = chitDueEvents([chit()], r, '2026-12-01', '2027-01-31', today);
    expect(ev.map((e) => [e.date, e.status, e.amount])).toEqual([
      ['2026-12-05', 'overdue', 6_000_00],
      ['2027-01-05', 'upcoming', 10_000_00],
    ]);
    expect(ev[0].subtitle).toContain('₹4,000');
    expect(chitDueEvents([chit({ due_day: 15 })], [], '2026-12-15', '2026-12-15', today)[0].status).toBe('due');
  });

  it('a closed chit keeps its paid months but asks for nothing more; payout shows when received', () => {
    const ev = chitDueEvents([chit({ closed: true, payout_date: '2026-06-20', payout_amount: 280_000_00, payout_month: 6 })], rows, '2025-01-01', '2030-12-31', today);
    expect(ev.filter((e) => e.status !== 'paid')).toEqual([]);
    expect(ev.find((e) => e.id === 'chit-payout-c1')).toMatchObject({ date: '2026-06-20', amount: 280_000_00, title: 'Office payout' });
  });

  it('skips deleted chits', () => {
    expect(chitDueEvents([chit({ deleted_at: '2026-12-01T00:00:00Z' })], rows, '2025-01-01', '2030-12-31', today)).toEqual([]);
  });
});
