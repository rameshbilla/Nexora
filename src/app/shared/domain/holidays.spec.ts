import { HOLIDAY_YEARS, holidaysBetween, holidaysOf, holidaysOn } from './holidays';

describe('Indian holidays', () => {
  it('has the 17 gazetted holidays of each listed year, on real dates', () => {
    for (const y of HOLIDAY_YEARS) {
      const list = holidaysOf(y);
      expect(list.filter((h) => h.kind === 'public')).toHaveLength(17);
      for (const h of list) expect(new Date(`${h.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(h.date);
      expect(new Set(list.map((h) => `${h.date}|${h.name}`)).size).toBe(list.length);
    }
  });

  it('matches the official weekdays', () => {
    const wd = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
    const on = (y: number, n: string) => holidaysOf(y).find((h) => h.name.startsWith(n))!.date;
    expect(wd(on(2026, 'Diwali'))).toBe(0);
    expect(wd(on(2027, 'Diwali'))).toBe(5);
    expect(wd(on(2027, 'Good Friday'))).toBe(5);
  });

  it('lists several holidays on one day, public first', () => {
    expect(holidaysOn('2027-08-15').map((h) => h.kind)).toEqual(['public', 'public', 'optional']);
    expect(holidaysOn('2026-12-28')).toEqual([]);
  });

  it('spans years, and shows only fixed dates where there is no list', () => {
    expect(holidaysBetween('2026-12-24', '2027-01-01').map((h) => h.date)).toEqual(['2026-12-24', '2026-12-25', '2027-01-01']);
    expect(holidaysOf(2031)).toHaveLength(6);
  });
});
