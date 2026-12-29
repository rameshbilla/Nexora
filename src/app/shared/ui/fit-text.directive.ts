import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/** Smallest size the text shrinks to, as a share of its normal size. */
const MIN = 0.4;

/**
 * Keeps one line of text (an amount) inside its box: when the first child is wider than the host,
 * its font is made smaller until it fits. Follows changes of the text, the screen width and the
 * phone's font size, so an amount is never cut, wrapped or drawn over its neighbour.
 */
@Directive({ selector: '[nxFit]', host: { style: 'display:block;min-width:0;max-width:100%;white-space:nowrap;overflow:hidden' } })
export class FitTextDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      // In the next frame: resizing inside the observer's own callback would make it report a loop.
      let frame = 0;
      const later = () => (cancelAnimationFrame(frame), (frame = requestAnimationFrame(() => this.fit())));
      const ro = new ResizeObserver(later);
      ro.observe(this.host);
      // The text itself too: it grows when the app's font arrives.
      if (this.host.firstElementChild) ro.observe(this.host.firstElementChild);
      const mo = new MutationObserver(() => this.fit());
      mo.observe(this.host, { childList: true, subtree: true, characterData: true });
      destroy.onDestroy(() => (cancelAnimationFrame(frame), ro.disconnect(), mo.disconnect()));
      this.fit();
    });
  }

  private fit(): void {
    const el = this.host.firstElementChild as HTMLElement | null;
    if (!el || !this.host.clientWidth) return;
    el.style.display = 'inline-block';
    el.style.fontSize = '';
    // Read after the reset: a host that wraps its text is only as wide as the text.
    const room = this.host.clientWidth;
    const need = el.getBoundingClientRect().width;
    if (need > room) el.style.fontSize = `${Math.max(MIN, (room / need) * 0.985) * 100}%`;
  }
}
