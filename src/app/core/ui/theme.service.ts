import { computed, Injectable, signal } from '@angular/core';
import { ThemePreference } from '../../shared/models/domain';

export type AccentId = 'violet' | 'ocean' | 'emerald' | 'sunset' | 'rose' | 'graphite';

export interface Accent {
  id: AccentId;
  label: string;
  /** Swatch for the picker: gradient start / end. */
  a: string;
  b: string;
  /** Browser / status bar colour. */
  bar: string;
}

export const ACCENTS: readonly Accent[] = [
  { id: 'violet', label: 'Violet', a: '#4b2bd6', b: '#7a5cf5', bar: '#4A14D8' },
  { id: 'ocean', label: 'Ocean', a: '#0f3fb0', b: '#3fa0ff', bar: '#0f3fb0' },
  { id: 'emerald', label: 'Emerald', a: '#065f46', b: '#34d399', bar: '#065f46' },
  { id: 'sunset', label: 'Sunset', a: '#c2410c', b: '#fbbf24', bar: '#c2410c' },
  { id: 'rose', label: 'Rose', a: '#9d174d', b: '#f472b6', bar: '#9d174d' },
  { id: 'graphite', label: 'Graphite', a: '#0f172a', b: '#64748b', bar: '#0f172a' },
];

const ACCENT_KEY = 'nx.accent';
const MODE_KEY = 'nx.theme';
const OVERRIDE_KEY = 'nx.theme.override';

export type Shade = 'light' | 'dark';

/** Automatic theme: light from 6 AM, dark from 6 PM, by the phone's clock. */
export const LIGHT_FROM = 6;
export const DARK_FROM = 18;

export function shadeAt(now: Date): Shade {
  const h = now.getHours();
  return h >= LIGHT_FROM && h < DARK_FROM ? 'light' : 'dark';
}

/** The next 6 AM or 6 PM after `now`. */
export function nextSwitch(now: Date): Date {
  const h = now.getHours();
  const t = new Date(now);
  t.setHours(h < LIGHT_FROM ? LIGHT_FROM : h < DARK_FROM ? DARK_FROM : LIGHT_FROM + 24, 0, 0, 0);
  return t;
}

/** The bulb's choice: it holds until the next 6 o'clock. */
interface Override { shade: Shade; until: number }

function readOverride(now: Date): Override | null {
  try {
    const o = JSON.parse(read(OVERRIDE_KEY) ?? 'null') as Override | null;
    // Never longer than to the next switch, even if the phone's clock was changed.
    return o && (o.shade === 'light' || o.shade === 'dark') && o.until > now.getTime() && o.until <= nextSwitch(now).getTime() ? o : null;
  } catch {
    return null;
  }
}

function savedMode(): ThemePreference {
  const m = read(MODE_KEY);
  return m === 'light' || m === 'dark' ? m : 'system';
}

type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode: the theme still applies for this visit */
  }
}

function setAccentAttr(id: AccentId): void {
  const root = document.documentElement;
  if (id === 'violet') root.removeAttribute('data-accent');
  else root.setAttribute('data-accent', id);
  const bar = ACCENTS.find((x) => x.id === id)?.bar;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar ?? '#4A14D8');
}

/** Always sets light or dark itself, so the phone's own dark mode does not change the app. */
function setModeClasses(theme: Shade): void {
  const root = document.documentElement;
  root.classList.toggle('nx-dark', theme === 'dark');
  root.classList.toggle('nx-light', theme === 'light');
  root.classList.toggle('ion-palette-dark', theme === 'dark');
}

/** Before Angular starts: the saved colour and light / dark mode, so the first frame is right. */
export function applySavedTheme(): void {
  if (typeof document === 'undefined') return;
  const accent = read(ACCENT_KEY) as AccentId | null;
  if (accent && ACCENTS.some((a) => a.id === accent)) setAccentAttr(accent);
  const mode = savedMode();
  const now = new Date();
  setModeClasses(mode === 'system' ? (readOverride(now)?.shade ?? shadeAt(now)) : mode);
}

/**
 * Theme colour (saved on this phone) and the animated switch between themes: a circle grows from
 * the tapped control (View Transitions where the WebView has them, else a quick colour fade).
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly accent = signal<AccentId>((typeof document !== 'undefined' && (read(ACCENT_KEY) as AccentId)) || 'violet');
  private readonly mode = signal<ThemePreference>(savedMode());
  private readonly byTime = signal<Shade>(shadeAt(new Date()));
  private readonly override = signal<Override | null>(readOverride(new Date()));
  /** Is the screen dark right now? The saved preference "system" means automatic, by time of day. */
  readonly dark = computed(() => (this.mode() === 'system' ? (this.override()?.shade ?? this.byTime()) : this.mode()) === 'dark');
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    if (typeof document === 'undefined') return;
    this.watchClock();
    // Timers sleep while the app is in the background, so look again when it comes back.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.watchClock(); });
  }

  /** Applies the time of day now, and again at the next 6 o'clock. */
  private watchClock(): void {
    clearTimeout(this.timer);
    const now = new Date();
    const was = this.dark();
    this.byTime.set(shadeAt(now));
    this.override.set(readOverride(now));
    if (this.dark() !== was) this.reveal(() => this.show());
    this.timer = setTimeout(() => this.watchClock(), nextSwitch(now).getTime() - now.getTime() + 500);
  }

  private show(): void {
    setModeClasses(this.dark() ? 'dark' : 'light');
  }

  setAccent(id: AccentId, from?: { x: number; y: number }): void {
    if (id === this.accent()) return;
    this.accent.set(id);
    write(ACCENT_KEY, id);
    this.reveal(() => setAccentAttr(id), from);
  }

  /** Always light, always dark, or automatic ("system"). Ends what the bulb chose. */
  setMode(theme: ThemePreference, from?: { x: number; y: number }): void {
    this.setOverride(null);
    this.remember(theme);
    this.reveal(() => this.show(), from);
  }

  /** The bulb: this shade until the next 6 o'clock, then automatic again. */
  switchFor(shade: Shade, from?: { x: number; y: number }): void {
    const now = new Date();
    this.byTime.set(shadeAt(now));
    this.setOverride(shade === shadeAt(now) ? null : { shade, until: nextSwitch(now).getTime() });
    this.remember('system');
    this.reveal(() => this.show(), from);
  }

  /** The preference saved in the account. What the bulb chose on this phone still holds. */
  applyMode(theme: ThemePreference): void {
    this.remember(theme);
    this.show();
  }

  private setOverride(o: Override | null): void {
    this.override.set(o);
    write(OVERRIDE_KEY, o && JSON.stringify(o));
  }

  /** Kept on the phone too, so the next start has no flash. */
  private remember(theme: ThemePreference): void {
    this.mode.set(theme);
    write(MODE_KEY, theme);
  }

  private reveal(apply: () => void, from?: { x: number; y: number }): void {
    const doc = document as ViewTransitionDoc;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!doc.startViewTransition || reduce) {
      const root = document.documentElement;
      if (!reduce) {
        root.classList.add('nx-theming');
        setTimeout(() => root.classList.remove('nx-theming'), 450);
      }
      apply();
      return;
    }
    const x = from?.x ?? window.innerWidth / 2;
    const y = from?.y ?? window.innerHeight / 2;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const t = doc.startViewTransition(apply);
    void t.ready
      .then(() => {
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
          { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)', pseudoElement: '::view-transition-new(root)' },
        );
      })
      .catch(() => undefined);
  }
}
