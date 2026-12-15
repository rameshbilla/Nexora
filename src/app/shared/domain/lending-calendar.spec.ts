import { LendingPayment, LendingRecord } from '../models/domain';
import { lendingDueEvents } from './lending-calendar';

const rec = (o: Partial<LendingRecord> = {}): LendingRecord =>
  ({
    id: 'r1', user_id: 'u', created_at: '', updated_at: '', deleted_at: null, kind: 'lent', person_name: 'Ravi', mobile: null, notes: '', reminders_on: true, closed_on: null,
    principal: 100_000_00, rate_bps: 200, method: 'simple', frequency: 'monthly', start_date: '2026-09-15', due_date: null, schedule: 'monthly_interest', tenure_months: null,
    ...o,
  }) as LendingRecord;
const pay = (o: Partial<LendingPayment>): LendingPayment =>
  ({ id: 'p1', user_id: 'u', created_at: '', updated_at: '', deleted_at: null, record_id: 'r1', kind: 'payment', paid_on: '2026-10-15', amount: 2000_00, principal_part: 0, interest_part: 2000_00, method: 'upi', principal_after: null, interest_pending_after: null, notes: '', ...o }) as LendingPayment;

describe('lending on the calendar', () => {
  const today = '2026-12-15';

  it('shows money given and received as done, and the overdue month on its date', () => {
    const ev = lendingDueEvents([rec()], [pay({})], [], '2026-09-01', '2026-12-31', today);
    const by = (id: string) => ev.find((e) => e.id.startsWith(id));
    expect(by('lend-start')).toMatchObject({ date: '2026-09-15', title: 'Lent to Ravi', status: 'paid', amount: 100_000_00 });
    expect(by('lend-pay-p1')).toMatchObject({ date: '2026-10-15', title: 'Received from Ravi', status: 'paid' });
    // Interest for Nov and Dec is unpaid: overdue on the last monthly due date (15 Dec = today).
    expect(by('lend-over')).toMatchObject({ date: '2026-12-15', status: 'overdue', title: 'Collect from Ravi' });
    expect(ev.every((e) => e.kind === 'lending' && e.link === '/lending/r1')).toBe(true);
  });

  it('lists coming monthly interest dates and the final due date', () => {
    const ev = lendingDueEvents([rec({ due_date: '2027-03-15' })], [], [], '2026-12-16', '2027-04-30', today);
    const due = ev.filter((e) => e.status === 'upcoming').map((e) => [e.date, e.subtitle]);
    expect(due).toEqual([
      ['2027-01-15', 'Monthly interest'],
      ['2027-02-15', 'Monthly interest'],
      ['2027-03-15', 'Principal + interest due'],
    ]);
  });

  it('borrowed EMIs: unpaid ones ahead, wording for repayments', () => {
    const r = rec({ kind: 'borrowed', schedule: 'emi', tenure_months: 6, rate_bps: 1200, frequency: 'yearly', method: 'reducing', start_date: '2026-11-01' });
    const ev = lendingDueEvents([r], [], [], '2026-11-01', '2027-06-30', today);
    expect(ev.find((e) => e.id.startsWith('lend-start'))!.title).toBe('Borrowed from Ravi');
    const emis = ev.filter((e) => e.subtitle.startsWith('EMI'));
    expect(emis.map((e) => e.date)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01']);
    expect(emis[0].title).toBe('Repay Ravi');
    expect(ev.find((e) => e.status === 'overdue')!.date).toBe('2026-12-01');
  });

  it('a settled record keeps its history but shows nothing due', () => {
    const ev = lendingDueEvents([rec({ closed_on: '2026-11-20' })], [pay({ paid_on: '2026-11-20', amount: 102_000_00, principal_part: 100_000_00, interest_part: 2000_00 })], [], '2026-09-01', '2027-03-31', today);
    expect(ev.some((e) => e.status !== 'paid')).toBe(false);
    expect(ev.find((e) => e.id.startsWith('lend-closed'))!.title).toBe('Settled with Ravi');
  });

  it('skips deleted records', () => {
    expect(lendingDueEvents([rec({ deleted_at: '2026-12-01T00:00:00Z' })], [], [], '2026-01-01', '2027-12-31', today)).toEqual([]);
  });
});
