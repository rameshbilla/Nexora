import { Injectable, NgZone, inject } from '@angular/core';

/** What floats in: cards, list rows, tiles and sections. */
const ITEMS = '.nx-card, .nx-row, .nx-list > *, .nx-section-head, article, .sp, .qk, .qa-item, .stat';
/** Left alone: the Calendar keeps its look; overlays and inputs never hide. */
const SKIP = 'nx-calendar, nx-tour, ion-modal, ion-popover, ion-tab-bar, [data-no-reveal], .nx-reveal, .nx-revealed';

/**
 * Cards, rows and tiles that are below the screen when they are added fade and float up (and
 * their icon pops) when scrolled into view, on every screen, with no per-screen code. What is on
 * screen when a page opens keeps the page's own entrance animation. Off for "reduce motion".
 */
@Injectable({ providedIn: 'root' })
export class ScrollRevealService {
  private readonly zone = inject(NgZone);
  private io: IntersectionObserver | null = null;
  private started = false;

  start(): void {
    if (this.started || typeof document === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.started = true;
    this.zone.runOutsideAngular(() => {
      this.io = new IntersectionObserver((entries) => this.onSeen(entries), { rootMargin: '0px 0px -6% 0px', threshold: 0.05 });
      const mo = new MutationObserver((list) => {
        for (const m of list) m.addedNodes.forEach((n) => n.nodeType === Node.ELEMENT_NODE && this.collect(n as Element));
      });
      mo.observe(document.body, { childList: true, subtree: true });
    });
  }

  private collect(root: Element): void {
    // Wait a frame so the element has its layout (and the page its scroll position).
    requestAnimationFrame(() => {
      const found = root.matches(ITEMS) ? [root, ...root.querySelectorAll(ITEMS)] : [...root.querySelectorAll(ITEMS)];
      const vh = window.innerHeight;
      for (const el of found) {
        if (!(el instanceof HTMLElement) || !el.isConnected) continue;
        if (el.closest(SKIP) || el.parentElement?.closest('.nx-reveal')) continue;
        const r = el.getBoundingClientRect();
        // Only what is out of sight below: the rest is already visible (or not laid out).
        if (r.height === 0 || r.top < vh) continue;
        el.classList.add('nx-reveal');
        this.io!.observe(el);
      }
    });
  }

  private onSeen(entries: IntersectionObserverEntry[]): void {
    let i = 0;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const el = e.target as HTMLElement;
      this.io!.unobserve(el);
      // Items that arrive together come in one after another.
      el.style.setProperty('--nx-reveal-delay', `${Math.min(i++, 6) * 60}ms`);
      el.classList.add('nx-shown');
      // Afterwards the element rests with no animation (so taps can scale it again); a plain
      // class swap would replay the page's own entrance animation instead.
      const done = (ev: AnimationEvent) => {
        if (ev.target !== el) return;
        el.removeEventListener('animationend', done);
        el.classList.add('nx-revealed');
        el.classList.remove('nx-reveal', 'nx-shown');
        el.style.removeProperty('--nx-reveal-delay');
      };
      el.addEventListener('animationend', done);
    }
  }
}
