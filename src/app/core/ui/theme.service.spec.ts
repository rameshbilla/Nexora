import { applySavedTheme, nextSwitch, shadeAt, ThemeService } from './theme.service';

const at = (time: string, day = 2) => new Date(`2027-01-0${day}T${time}:00`);

describe('theme by time of day', () => {
  const isDark = () => document.documentElement.classList.contains('nx-dark');
  const isLight = () => document.documentElement.classList.contains('nx-light');

  beforeEach(() => {
    const m = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    document.documentElement.className = '';
  });

  it('is light from 6 AM and dark from 6 PM', () => {
    expect(['05:59', '06:00', '17:59', '18:00', '23:59', '00:00'].map((t) => shadeAt(at(t)))).toEqual(['dark', 'light', 'light', 'dark', 'dark', 'dark']);
    expect(nextSwitch(at('05:59'))).toEqual(at('06:00'));
    expect(nextSwitch(at('06:00'))).toEqual(at('18:00'));
    expect(nextSwitch(at('18:00'))).toEqual(at('06:00', 3));
  });

  it('starts right and switches by itself while open', () => {
    vi.setSystemTime(at('17:50'));
    applySavedTheme();
    expect(isLight()).toBe(true);
    const t = new ThemeService();
    expect(t.dark()).toBe(false);
    vi.advanceTimersByTime(11 * 60_000);
    expect(t.dark()).toBe(true);
    expect(isDark()).toBe(true);
    vi.advanceTimersByTime(12 * 3600_000);
    expect(t.dark()).toBe(false);
  });

  it('the bulb holds until the next 6 o’clock, also after a restart', () => {
    vi.setSystemTime(at('10:00'));
    const t = new ThemeService();
    t.switchFor('dark');
    expect(isDark()).toBe(true);
    t.applyMode('system'); // the account settings load
    expect(t.dark()).toBe(true);
    vi.setSystemTime(at('17:00'));
    document.documentElement.className = '';
    applySavedTheme();
    expect(isDark()).toBe(true);
    expect(new ThemeService().dark()).toBe(true);
    vi.setSystemTime(at('07:00', 3));
    expect(new ThemeService().dark()).toBe(false);
  });

  it('a theme fixed in App Settings ignores the time, until the bulb is used', () => {
    vi.setSystemTime(at('12:00'));
    const t = new ThemeService();
    t.setMode('dark');
    vi.setSystemTime(at('12:00', 3));
    expect(new ThemeService().dark()).toBe(true);
    t.switchFor('light');
    expect(t.dark()).toBe(false);
    vi.setSystemTime(at('20:00', 3));
    expect(new ThemeService().dark()).toBe(true);
  });

  it('choosing Auto ends what the bulb chose', () => {
    vi.setSystemTime(at('21:00'));
    const t = new ThemeService();
    t.switchFor('light');
    expect(t.dark()).toBe(false);
    t.setMode('system');
    expect(t.dark()).toBe(true);
  });
});
