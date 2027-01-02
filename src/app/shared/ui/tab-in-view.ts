import { afterRenderEffect, ElementRef, inject, Signal } from '@angular/core';

/** Scrolls a row of tabs sideways so the chosen one is fully visible. Call it while constructing the page. */
export function keepTabInView(chosen: Signal<unknown>, ready: Signal<unknown>): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  afterRenderEffect(() => {
    chosen();
    ready();
    const on = host.querySelector<HTMLElement>('[role=tablist] .on');
    const row = on?.parentElement;
    if (!on || !row) return;
    const a = on.getBoundingClientRect();
    const b = row.getBoundingClientRect();
    if (a.right > b.right) row.scrollLeft += a.right - b.right + 12;
    else if (a.left < b.left) row.scrollLeft -= b.left - a.left + 12;
  });
}
