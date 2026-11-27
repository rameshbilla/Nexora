import { shiftOutOfQuietHours } from '../../core/notifications/reminder-scheduler.service';
import { computeBillStatus } from './bill-status';
import { buildReminderDrafts } from './reminders';
import { bill, payment } from './testing/factories';

describe('reminders', () => {
  const today = new Date(2026, 3, 10, 8);

  it('creates one reminder per lead time with stable dedupe keys', () => {
    const v = computeBillStatus(bill({ id: 'b1', due_date: '2026-04-20' }), [], today);
    const drafts = buildReminderDrafts({ bills: [v], loans: [], policies: [], subscriptions: [] }, [3, 0], today);
    expect(drafts.map((d) => d.dedupe_key)).toEqual(['bill:b1:2026-04-20:3', 'bill:b1:2026-04-20:0']);
    const again = buildReminderDrafts({ bills: [v], loans: [], policies: [], subscriptions: [] }, [3, 0, 3], today);
    expect(again).toHaveLength(2);
  });

  it('skips paid bills and reminders already in the past', () => {
    const paid = computeBillStatus(bill({ id: 'b1' }), [payment({ bill_id: 'b1' })], today);
    const soon = computeBillStatus(bill({ id: 'b2', due_date: '2026-04-11' }), [], today);
    const drafts = buildReminderDrafts({ bills: [paid, soon], loans: [], policies: [], subscriptions: [] }, [3, 0], today);
    expect(drafts.map((d) => d.dedupe_key)).toEqual(['bill:b2:2026-04-11:0']);
  });

  it('moves reminders out of quiet hours', () => {
    const q = { start: '22:00', end: '07:00' };
    expect(shiftOutOfQuietHours(new Date(2026, 3, 10, 23, 30), q).getTime()).toBe(new Date(2026, 3, 11, 7, 0).getTime());
    expect(shiftOutOfQuietHours(new Date(2026, 3, 10, 5, 0), q).getTime()).toBe(new Date(2026, 3, 10, 7, 0).getTime());
    expect(shiftOutOfQuietHours(new Date(2026, 3, 10, 9, 0), q).getTime()).toBe(new Date(2026, 3, 10, 9, 0).getTime());
  });
});
