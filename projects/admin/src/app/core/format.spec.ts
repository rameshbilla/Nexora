import { ago, daysAgo, diffKeys, fmt, isoDay } from './format';

describe('format helpers', () => {
  const now = new Date('2026-12-15T12:00:00Z').getTime();

  it('describes how long ago something happened', () => {
    expect(ago(null, now)).toBe('Never');
    expect(ago(new Date(now - 30_000).toISOString(), now)).toBe('Just now');
    expect(ago(new Date(now - 5 * 60_000).toISOString(), now)).toBe('5 min ago');
    expect(ago(new Date(now - 3 * 3600_000).toISOString(), now)).toBe('3 h ago');
    expect(ago(new Date(now - 86_400_000).toISOString(), now)).toBe('1 day ago');
    expect(ago(new Date(now - 4 * 86_400_000).toISOString(), now)).toBe('4 days ago');
  });

  it('lists only the fields an audit record changed', () => {
    expect(diffKeys({ enabled: true, plans: ['free'], updated_at: 'a' }, { enabled: false, plans: ['free'], updated_at: 'b' })).toEqual(['enabled']);
    expect(diffKeys(null, { name: 'x' })).toEqual(['name']);
    expect(diffKeys({ a: 1 }, null)).toEqual(['a']);
  });

  it('formats labels, numbers and days', () => {
    expect(fmt.label('waiting_user')).toBe('Waiting user');
    expect(fmt.label(null)).toBe('—');
    expect(fmt.num(123456)).toBe('1,23,456');
    expect(isoDay(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(daysAgo(1, new Date(2026, 0, 1))).toBe('2025-12-31');
  });
});
