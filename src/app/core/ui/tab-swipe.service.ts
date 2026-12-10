import { Injectable } from '@angular/core';

/** A swipe must move at least this far sideways… */
const MIN_DX = 60;
/** …be mostly sideways… */
const RATIO = 1.8;
/** …and be quick (a slow drag is reading / selecting, not a swipe). */
const MAX_MS = 700;

/**
 * Swipe left / right anywhere on a screen to move to the next / previous tab of that screen's
 * tab bar (any `[role=tablist]`). Works for every screen without per-screen code: it finds the
 * tab bar on the page the swipe started on and taps the neighbouring tab.
 *
 * Left alone: swipes that start in something with its own sideways gesture or scroll (sliders,
 * swipe-to-delete rows, the calendar's month swipe, horizontally scrolling chips), form fields,
 * and anything marked `data-no-tab-swipe`.
 */
@Injectable({ providedIn: 'root' })
export class TabSwipeService {
  private started = false;
  private x = 0;
  private y = 0;
  private t = 0;
  private target: Element | null = null;

  start(): void {
    if (this.started || typeof document === 'undefined') return;
    this.started = true;
    document.addEventListener('touchstart', (e) => this.down(e), { passive: true });
    document.addEventListener('touchend', (e) => this.up(e), { passive: true });
  }

  private down(e: TouchEvent): void {
    if (e.touches.length !== 1) {
      this.target = null;
      return;
    }
    const p = e.touches[0];
    this.x = p.clientX;
    this.y = p.clientY;
    this.t = Date.now();
    this.target = e.target instanceof Element ? e.target : null;
  }

  private up(e: TouchEvent): void {
    const from = this.target;
    this.target = null;
    if (!from || e.changedTouches.length !== 1) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - this.x;
    const dy = p.clientY - this.y;
    if (Math.abs(dx) < MIN_DX || Math.abs(dx) < Math.abs(dy) * RATIO || Date.now() - this.t > MAX_MS) return;
    if (ignored(from)) return;
    // Text was being selected: not a swipe.
    if (String(window.getSelection?.() ?? '').length) return;
    switchTab(from, dx < 0 ? 1 : -1);
  }
}

/** Starts inside something that handles sideways movement itself. */
export function ignored(el: Element): boolean {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    if (n.matches('input, textarea, select, [contenteditable="true"], [data-no-tab-swipe], .nx-swipe, ion-range, ion-modal, ion-popover, ion-alert')) return true;
    if (n instanceof HTMLElement && n.scrollWidth > n.clientWidth + 4) {
      const o = getComputedStyle(n).overflowX;
      if (o === 'auto' || o === 'scroll') return true;
    }
  }
  return false;
}

/** Taps the next (+1) or previous (-1) tab of the first visible tab bar on the swiped page. Returns whether it moved. */
export function switchTab(from: Element, step: 1 | -1): boolean {
  const page = from.closest('.ion-page') ?? document.body;
  const bar = [...page.querySelectorAll<HTMLElement>('[role="tablist"]')].find((b) => visible(b) && !b.closest('.ion-page-hidden'));
  if (!bar) return false;
  const tabs = [...bar.querySelectorAll<HTMLElement>('button, a')].filter((t) => visible(t) && !(t as HTMLButtonElement).disabled);
  if (tabs.length < 2) return false;
  const current = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true' || t.classList.contains('active') || t.classList.contains('on'));
  const next = (current < 0 ? 0 : current) + step;
  if (next < 0 || next >= tabs.length) return false;
  tabs[next].click();
  tabs[next].scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  return true;
}

function visible(el: HTMLElement): boolean {
  return el.offsetParent !== null || el.getClientRects().length > 0;
}
