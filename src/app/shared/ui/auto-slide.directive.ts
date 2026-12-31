import { afterNextRender, DestroyRef, Directive, ElementRef, inject, NgZone } from '@angular/core';

/** Time each card stays before the row slides on. */
const EVERY = 3500;
/** Quiet time after a touch, scroll wheel or key before sliding starts again. */
const REST = 7000;

/** Where the row scrolls to next: the next card's position, or back to the start from the end. */
export function nextStop(stops: readonly number[], left: number, max: number): number {
  if (left >= max - 4) return 0;
  return Math.min(stops.find((s) => s > left + 4) ?? 0, max);
}

/**
 * Slides a horizontally scrolling row on by one card every few seconds, and back to the start after
 * the last one. Waits while the user touches, points at or tabs into the row, and while it is off
 * screen. Stays still when the phone asks for reduced motion or every card already fits.
 */
@Directive({ selector: '[nxAutoSlide]' })
export class AutoSlideDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private quietUntil = 0;
  private visible = false;
  private touching = false;

  constructor() {
    const destroy = inject(DestroyRef);
    const zone = inject(NgZone);
    afterNextRender(() => {
      if (typeof IntersectionObserver === 'undefined') return;
      zone.runOutsideAngular(() => {
        const io = new IntersectionObserver(([e]) => {
          if (e.isIntersecting && !this.visible) this.rest(EVERY);
          this.visible = e.isIntersecting;
        }, { threshold: 0.5 });
        io.observe(this.host);
        const stop = new AbortController();
        const on = (type: string, fn: () => void) => this.host.addEventListener(type, fn, { passive: true, signal: stop.signal });
        on('touchstart', () => (this.touching = true));
        for (const t of ['touchend', 'touchcancel']) on(t, () => ((this.touching = false), this.rest(REST)));
        for (const t of ['wheel', 'pointerdown', 'keydown']) on(t, () => this.rest(REST));
        const timer = setInterval(() => this.step(), 500);
        destroy.onDestroy(() => (clearInterval(timer), io.disconnect(), stop.abort()));
      });
    });
  }

  private rest(ms: number): void {
    this.quietUntil = Date.now() + ms;
  }

  private step(): void {
    const el = this.host;
    if (!this.visible || this.touching || document.hidden || Date.now() < this.quietUntil) return;
    if (el.matches(':hover, :focus-within') && !window.matchMedia('(hover: none)').matches) return;
    if (el.querySelector(':focus-visible') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 4) return;
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    const start = el.getBoundingClientRect().left + pad - el.scrollLeft;
    const stops = Array.from(el.children, (c) => c.getBoundingClientRect().left - start);
    el.scrollTo({ left: nextStop(stops, el.scrollLeft, max), behavior: 'smooth' });
    this.rest(EVERY);
  }
}
