import { computed, Injectable, signal } from '@angular/core';
import { Tour, TourStep, toursFor, TOURS } from '../../shared/domain/tours';

const SEEN_KEY = 'nx.tours.seen';
const OFF_KEY = 'nx.tours.off';
const LANG_KEY = 'nx.tours.lang';

/**
 * First-visit tours: shows a screen's tour once, remembers it (on this phone), and lets the
 * user skip one tour or turn all tips off. "Show tips again" in App Settings resets it.
 */
@Injectable({ providedIn: 'root' })
export class TourService {
  private readonly _active = signal<{ tour: Tour; steps: TourStep[] } | null>(null);
  private readonly _index = signal(0);
  readonly active = this._active.asReadonly();
  readonly index = this._index.asReadonly();
  readonly step = computed(() => this._active()?.steps[this._index()] ?? null);
  private readonly _telugu = signal(this.read(LANG_KEY) === 'te');
  /** Telugu is chosen and this step has it. */
  readonly telugu = computed(() => this._telugu() && !!this.step()?.te);
  readonly total = computed(() => this._active()?.steps.length ?? 0);
  readonly isLast = computed(() => this._index() >= this.total() - 1);

  private read(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* storage unavailable: tours just show again */
    }
  }

  private seen(): Set<string> {
    try {
      return new Set(JSON.parse(this.read(SEEN_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  }

  private markSeen(key: string): void {
    const s = this.seen();
    s.add(key);
    this.write(SEEN_KEY, JSON.stringify([...s]));
  }

  tipsOn(): boolean {
    return this.read(OFF_KEY) !== '1';
  }

  /**
   * Starts the first tour of this screen the user has not seen (its own tour, else a
   * "what's new" tour). `exists` decides which targeted steps are on screen; steps without a
   * target always show. A tour with nothing on screen waits for a later visit.
   */
  maybeStart(path: string, exists: (selector: string) => boolean): boolean {
    if (this._active() || !this.tipsOn()) return false;
    const seen = this.seen();
    for (const tour of toursFor(path)) {
      if (seen.has(tour.key)) continue;
      const steps = tour.steps.filter((s) => !s.target || exists(s.target));
      if (!steps.length || (tour.needsTarget && !steps.some((s) => s.target))) continue;
      this._index.set(0);
      this._active.set({ tour, steps });
      return true;
    }
    return false;
  }

  /** Remembered on this phone for every tour that has both languages. */
  setTelugu(on: boolean): void {
    this._telugu.set(on);
    this.write(LANG_KEY, on ? 'te' : null);
  }

  next(): void {
    if (this.isLast()) this.finish();
    else this._index.update((i) => i + 1);
  }

  back(): void {
    this._index.update((i) => Math.max(0, i - 1));
  }

  /** Ends this screen's tour (finished or skipped): it is not shown again. */
  finish(): void {
    const a = this._active();
    if (a) {
      this.markSeen(a.tour.key);
      for (const k of a.tour.covers ?? []) this.markSeen(k);
    }
    this._active.set(null);
  }

  /** "Don't show tips": ends this tour and turns all tours off. */
  turnOff(): void {
    this.finish();
    this.write(OFF_KEY, '1');
  }

  /** App Settings → "Show tips again": every screen's tour shows again on its next visit. */
  reset(): void {
    this.write(SEEN_KEY, null);
    this.write(OFF_KEY, null);
  }

  readonly tourCount = TOURS.length;
}
