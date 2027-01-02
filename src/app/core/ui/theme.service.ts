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

type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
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

export function setModeClasses(theme: ThemePreference): void {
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
  const mode = read(MODE_KEY) as ThemePreference | null;
  if (mode === 'light' || mode === 'dark' || mode === 'system') setModeClasses(mode);
}

/**
 * Theme colour (saved on this phone) and the animated switch between themes: a circle grows from
 * the tapped control (View Transitions where the WebView has them, else a quick colour fade).
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly accent = signal<AccentId>((typeof document !== 'undefined' && (read(ACCENT_KEY) as AccentId)) || 'violet');
  private readonly mode = signal<ThemePreference>((typeof document !== 'undefined' && (read(MODE_KEY) as ThemePreference)) || 'system');
  private readonly systemDark = signal(false);
  /** Is the screen dark right now ("system" follows the phone)? */
  readonly dark = computed(() => (this.mode() === 'system' ? this.systemDark() : this.mode() === 'dark'));

  constructor() {
    const q = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
    if (!q) return;
    this.systemDark.set(q.matches);
    q.addEventListener?.('change', (e) => this.systemDark.set(e.matches));
  }

  setAccent(id: AccentId, from?: { x: number; y: number }): void {
    if (id === this.accent()) return;
    this.accent.set(id);
    write(ACCENT_KEY, id);
    this.reveal(() => setAccentAttr(id), from);
  }

  /** Light / dark / system, remembered on the phone too so the next start has no flash. */
  setMode(theme: ThemePreference, from?: { x: number; y: number }): void {
    this.rememberMode(theme);
    this.reveal(() => setModeClasses(theme), from);
  }

  rememberMode(theme: ThemePreference): void {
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
