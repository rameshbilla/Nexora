import { ChitFund, LendingRecord } from '../models/domain';
import { alertPrefs, chitReminderDrafts, DEFAULT_FINANCE_ALERTS, lendingReminderDrafts } from './finance-alerts';

const chit = (o: Partial<ChitFund> = {}) =>
  ({ id: 'c1', user_id: 'u', created_at: '', updated_at: '', name: 'Office chit', organizer: '', chit_value: 100_000_00, months: 10, installment: 10_000_00, start_date: '2026-12-01', end_date: '2027-09-05', due_day: 20, members: 10, my_member_no: null, payout_month: null, payout_amount: null, payout_date: null, auction_notes: '', notes: '', remind_days: [3, 0], reminders_on: true, closed: false, ...o }) as ChitFund;
const loan = (o: Partial<LendingRecord> = {}) =>
  ({ id: 'l1', user_id: 'u', created_at: '', updated_at: '', kind: 'lent', person_name: 'Ravi', mobile: null, principal: 10_000_00, rate_bps: 200, method: 'simple', frequency: 'monthly', start_date: '2026-11-01', due_date: '2026-12-20', schedule: 'one_time', tenure_months: null, notes: '', reminders_on: true, closed_on: null, ...o }) as LendingRecord;
const now = new Date(2026, 11, 15, 12, 0, 0);

describe('finance alerts', () => {
  it('fills missing preferences with defaults and rejects bad times', () => {
    expect(alertPrefs(undefined)).toEqual(DEFAULT_FINANCE_ALERTS);
    expect(alertPrefs({ chit_due: false, daily_expense_time: '25:00' })).toMatchObject({ chit_due: false, daily_expense_time: '21:00' });
  });

  it('reminds before the next chit instalment, only at future times, with stable keys', () => {
    const d = chitReminderDrafts([chit()], [], DEFAULT_FINANCE_ALERTS, '2026-12-15', now);
    expect(d.map((x) => x.title)).toEqual(['Office chit instalment due in 3 days', 'Office chit instalment due today']);
    expect(d[0].dedupe_key).toBe('chit:c1:m1:2026-12-20:3');
    expect(chitReminderDrafts([chit()], [], DEFAULT_FINANCE_ALERTS, '2026-12-15', now)).toEqual(d);
    expect(chitReminderDrafts([chit({ reminders_on: false })], [], DEFAULT_FINANCE_ALERTS, '2026-12-15', now)).toEqual([]);
    expect(chitReminderDrafts([chit()], [], { ...DEFAULT_FINANCE_ALERTS, chit_due: false }, '2026-12-15', now)).toEqual([]);
  });

  it('nudges about an overdue chit month', () => {
    const d = chitReminderDrafts([chit({ due_day: 10 })], [], DEFAULT_FINANCE_ALERTS, '2026-12-15', now);
    expect(d.some((x) => x.dedupe_key === 'chit:c1:m1:overdue:7')).toBe(true);
    expect(d.some((x) => x.dedupe_key === 'chit:c1:m1:overdue:1')).toBe(false); // already past
  });

  it('reminds to collect lent money and to repay borrowed money, per category switch', () => {
    const d = lendingReminderDrafts([loan(), loan({ id: 'l2', kind: 'borrowed', person_name: 'Anil' })], [], [], DEFAULT_FINANCE_ALERTS, [3, 0], '2026-12-15', now);
    expect(d.map((x) => x.title)).toEqual(['Collect from Ravi · due in 3 days', 'Collect from Ravi · due today', 'Repay Anil · due in 3 days', 'Repay Anil · due today']);
    // ₹10,000 at 2% a month from 1 Nov to 20 Dec: ₹200 for the finished month (running days are not added)
    expect(d[0].amount).toBe(10_000_00 + 200_00);
    const off = lendingReminderDrafts([loan(), loan({ id: 'l2', kind: 'borrowed' })], [], [], { ...DEFAULT_FINANCE_ALERTS, repayment_due: false }, [0], '2026-12-15', now);
    expect(off.every((x) => x.entity_id === 'l1')).toBe(true);
  });

  it('nudges about overdue collections and skips settled records', () => {
    const d = lendingReminderDrafts([loan({ due_date: '2026-12-01' })], [], [], DEFAULT_FINANCE_ALERTS, [0], '2026-12-15', now);
    expect(d.map((x) => x.title)).toEqual(["Ravi's payment is overdue", "Ravi's payment is overdue"]);
    const paid = [{ record_id: 'l1', kind: 'payment' as const, paid_on: '2026-12-01', amount: 10_600_00, principal_part: 10_000_00, interest_part: 600_00 }];
    expect(lendingReminderDrafts([loan({ due_date: '2026-12-01' })], paid, [], DEFAULT_FINANCE_ALERTS, [0], '2026-12-15', now)).toEqual([]);
  });
});
