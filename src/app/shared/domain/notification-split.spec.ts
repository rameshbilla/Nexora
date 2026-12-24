import { AppNotification } from '../models/domain';
import { byDay, splitNotifications } from './notification-split';

const n = (id: string, sent: string, read: string | null, deleted: string | null = null): AppNotification =>
  ({ id, user_id: 'u', created_at: sent, updated_at: sent, deleted_at: deleted, title: id, body: '', sent_at: sent, read_at: read, link: null }) as AppNotification;

describe('notification split', () => {
  const now = new Date('2026-12-24T12:00:00');
  it('keeps unread and read-in-the-last-day on the bell; older read ones go to history', () => {
    const s = splitNotifications(
      [
        n('unread-old', '2026-11-01T09:00:00', null),
        n('read-now', '2026-12-24T09:00:00', '2026-12-24T10:00:00'),
        n('read-2d', '2026-12-20T09:00:00', '2026-12-22T09:00:00'),
        n('deleted', '2026-12-20T09:00:00', '2026-12-21T09:00:00', '2026-12-23T09:00:00'),
      ],
      now,
    );
    expect(s.recent.map((x) => x.id)).toEqual(['read-now', 'unread-old']);
    expect(s.history.map((x) => x.id)).toEqual(['read-2d']);
  });

  it('groups history by day', () => {
    const g = byDay([n('a', '2026-12-24T08:00:00', null), n('b', '2026-12-23T08:00:00', null), n('c', '2026-12-01T08:00:00', null)], now);
    expect(g.map((x) => x.label)).toEqual(['Today', 'Yesterday', '1 Dec 2026']);
  });
});
