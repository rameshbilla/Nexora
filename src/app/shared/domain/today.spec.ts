import { AppNotification } from '../models/domain';
import { holidaysOn } from './holidays';
import { bannersFor, notificationsOn, sceneFor } from './today';

describe('today', () => {
  it('picks the animation by kind of event', () => {
    expect(sceneFor('birthday')).toBe('birthday');
    expect(sceneFor('anniversary')).toBe('love');
    expect(sceneFor('office')).toBe('flowers');
  });

  it('shows one banner for all of a day’s holidays', () => {
    const b = bannersFor([], holidaysOn('2027-08-15'));
    expect(b).toHaveLength(1);
    expect(b[0].title).toContain('Independence Day');
    expect(b[0].sub).toBe('Public holiday');
    expect(bannersFor([], [])).toEqual([]);
  });

  it('keeps only unread notifications sent that day', () => {
    const n = (id: string, at: Date, read: string | null = null) => ({ id, sent_at: at.toISOString(), read_at: read, deleted_at: null }) as AppNotification;
    const list = [n('early', new Date(2026, 11, 28, 0, 5)), n('late', new Date(2026, 11, 28, 23, 50)), n('read', new Date(2026, 11, 28, 9), 'x'), n('old', new Date(2026, 11, 27, 23, 59))];
    expect(notificationsOn(list, '2026-12-28').map((x) => x.id)).toEqual(['late', 'early']);
  });
});
