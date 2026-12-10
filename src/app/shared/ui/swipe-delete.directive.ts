import { Directive, ElementRef, inject, OnDestroy, output, Renderer2 } from '@angular/core';

/** How far (share of the row width) a swipe must go to delete. */
const THRESHOLD = 0.35;
/** Movement before we decide between a sideways swipe and a vertical scroll. */
const DECIDE_PX = 10;

/**
 * Swipe a list row to the right to delete it. A red strip with a bin icon shows behind the row
 * while dragging; past the threshold the row slides off and `swipeDelete` fires, otherwise it
 * springs back. Vertical scrolling is left alone, and the tap that ends a swipe does not open
 * the row. Put it on the row's wrapper; the first child is the part that moves.
 */
@Directive({
  selector: '[nxSwipeDelete]',
  host: {
    class: 'nx-swipe',
    '(pointerdown)': 'down($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'up()',
    '(pointercancel)': 'reset()',
  },
})
export class SwipeDeleteDirective implements OnDestroy {
  readonly swipeDelete = output<void>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly r = inject(Renderer2);
  private readonly strip: HTMLElement;
  private startX = 0;
  private startY = 0;
  private dx = 0;
  private mode: 'idle' | 'deciding' | 'swiping' | 'scrolling' = 'idle';
  private justSwiped = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.strip = this.r.createElement('div');
    this.r.addClass(this.strip, 'nx-swipe-strip');
    this.r.setAttribute(this.strip, 'aria-hidden', 'true');
    this.strip.innerHTML = '<ion-icon name="trash-outline"></ion-icon><span>Delete</span>';
    this.r.insertBefore(this.el, this.strip, this.el.firstChild);
    // Capture phase: runs before the row's own link handler, so a swipe never opens the message.
    this.el.addEventListener('click', this.guard, true);
  }

  private readonly guard = (e: Event) => {
    if (!this.justSwiped) return;
    this.justSwiped = false;
    e.preventDefault();
    e.stopPropagation();
  };

  private get row(): HTMLElement | null {
    return (this.strip.nextElementSibling as HTMLElement | null) ?? null;
  }

  down(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.dx = 0;
    this.mode = 'deciding';
  }

  move(e: PointerEvent): void {
    if (this.mode === 'idle' || this.mode === 'scrolling') return;
    const dx = e.clientX - this.startX;
    const dy = e.clientY - this.startY;
    if (this.mode === 'deciding') {
      if (Math.abs(dx) < DECIDE_PX && Math.abs(dy) < DECIDE_PX) return;
      // Only a mostly-sideways move to the right is a swipe; anything else is scrolling.
      this.mode = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.5 ? 'swiping' : 'scrolling';
      if (this.mode !== 'swiping') return;
      this.el.setPointerCapture?.(e.pointerId);
      this.r.addClass(this.el, 'dragging');
    }
    this.dx = Math.max(0, dx);
    this.paint(this.dx, false);
  }

  up(): void {
    if (this.mode !== 'swiping') {
      this.mode = 'idle';
      return;
    }
    this.mode = 'idle';
    this.justSwiped = true;
    setTimeout(() => (this.justSwiped = false), 350);
    this.r.removeClass(this.el, 'dragging');
    const width = this.el.offsetWidth || 1;
    if (this.dx / width >= THRESHOLD) {
      this.paint(width, true);
      this.timer = setTimeout(() => {
        this.swipeDelete.emit();
        this.paint(0, false);
      }, 180);
    } else {
      this.paint(0, true);
    }
  }

  reset(): void {
    this.mode = 'idle';
    this.r.removeClass(this.el, 'dragging');
    this.paint(0, true);
  }

  private paint(x: number, animate: boolean): void {
    const row = this.row;
    if (!row) return;
    row.style.transition = animate ? 'transform .18s ease-out' : 'none';
    row.style.transform = x ? `translateX(${x}px)` : '';
    const width = this.el.offsetWidth || 1;
    this.strip.style.opacity = String(Math.min(1, x / (width * THRESHOLD)));
    this.strip.classList.toggle('armed', x / width >= THRESHOLD);
  }

  ngOnDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
    this.el.removeEventListener('click', this.guard, true);
  }
}
