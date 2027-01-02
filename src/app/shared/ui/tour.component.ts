import { ChangeDetectionStrategy, Component, DestroyRef, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Platform } from '@ionic/angular';
import { filter } from 'rxjs';
import { TourService } from '../../core/ui/tour.service';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Element matching `selector` on the screen the user is looking at (Ionic keeps hidden pages in the DOM). */
export function visibleElement(selector: string): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
    if (el.closest('.ion-page-hidden, [aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

/**
 * Guided-tour overlay: dims the screen, cuts a spotlight around the step's element and shows
 * a card with Back / Next / Skip. Mounted once in the app shell; starts a screen's tour after
 * navigation when the user has not seen it yet.
 */
@Component({
  selector: 'nx-tour',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (tour.step(); as s) {
      @let te = tour.telugu();
      @let words = te ? s.te! : s;
      <div class="catch" (click)="$event.stopPropagation()" aria-hidden="true"></div>
      @if (hole(); as h) {
        <div class="hole" [style.top.px]="h.top" [style.left.px]="h.left" [style.width.px]="h.width" [style.height.px]="h.height"></div>
      } @else {
        <div class="dim"></div>
      }
      <section #card class="card" role="dialog" aria-modal="true" [attr.aria-label]="words.title" [attr.lang]="te ? 'te' : null" tabindex="-1"
        [class.center]="!hole()" [style.top.px]="cardTop()" [style.left.px]="cardLeft()" (keydown.escape)="tour.finish()">
        <div class="head">
          <span class="count">{{ tour.index() + 1 }} / {{ tour.total() }}</span>
          @if (s.te) { <button type="button" class="lang" [attr.lang]="te ? 'en' : 'te'" (click)="setTelugu(!te)">{{ te ? 'English' : 'తెలుగు' }}</button> }
          <button type="button" class="skip" (click)="tour.finish()">{{ te ? 'దాటవేయి' : 'Skip' }}</button>
        </div>
        <h2>{{ words.title }}</h2>
        <p>{{ words.text }}</p>
        <div class="dots" aria-hidden="true">
          @for (d of dots(); track $index) { <i [class.on]="$index === tour.index()"></i> }
        </div>
        <div class="acts">
          @if (tour.index() > 0) { <button type="button" class="ghost" (click)="tour.back()">{{ te ? 'వెనుకకు' : 'Back' }}</button> }
          <button type="button" class="next" (click)="tour.next()">{{ tour.isLast() ? (te ? 'అర్థమైంది' : 'Got it') : te ? 'తర్వాత' : 'Next' }}</button>
        </div>
        @if (tour.index() === 0) {
          <button type="button" class="off" (click)="tour.turnOff()">{{ te ? 'ఈ చిట్కాలు మళ్లీ చూపవద్దు' : "Don't show tips again" }}</button>
        }
      </section>
    }
  `,
  styles: `
    :host { position: fixed; inset: 0; z-index: 30000; pointer-events: none; }
    .catch { position: fixed; inset: 0; pointer-events: auto; }
    .dim { position: fixed; inset: 0; background: rgba(12, 10, 32, .62); }
    .hole { position: fixed; border-radius: 14px; box-shadow: 0 0 0 9999px rgba(12, 10, 32, .62); outline: 2px solid rgba(255,255,255,.85); outline-offset: 2px; transition: all .25s ease; pointer-events: none; }
    .card { position: fixed; width: min(340px, calc(100vw - 24px)); background: var(--nx-surface); color: var(--nx-ink); border-radius: 18px; padding: 14px 16px 12px; box-shadow: 0 18px 40px rgba(0,0,0,.35); pointer-events: auto; transition: top .25s ease, left .25s ease; outline: none; }
    .card.center { top: 50% !important; left: 50% !important; transform: translate(-50%, -50%); }
    .head { display: flex; justify-content: space-between; align-items: center; }
    .count { font-size: 11.5px; color: var(--nx-muted); font-weight: 600; }
    .skip, .off { background: none; border: 0; color: var(--nx-muted); font: 500 13px var(--nx-font-body); cursor: pointer; padding: 4px 2px; }
    .off { display: block; margin: 6px auto 0; font-size: 12px; text-decoration: underline; }
    .lang { margin-left: auto; margin-right: 14px; min-height: 30px; padding: 3px 12px; border: 1px solid var(--nx-line); border-radius: 99px; background: none; color: var(--nx-primary); font: 600 12.5px var(--nx-font-body); cursor: pointer; }
    h2 { font: 600 16px var(--nx-font-display); margin: 4px 0 6px; }
    p { margin: 0; font-size: 13.5px; line-height: 1.5; }
    .dots { display: flex; gap: 5px; justify-content: center; margin: 12px 0 10px; }
    .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--nx-line); }
    .dots i.on { background: var(--nx-primary); width: 16px; border-radius: 3px; }
    .acts { display: flex; gap: 8px; justify-content: flex-end; }
    .acts button { border-radius: 999px; padding: 8px 18px; font: 600 13.5px var(--nx-font-body); cursor: pointer; border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); }
    .acts .next { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    @media (prefers-reduced-motion: reduce) { .hole, .card { transition: none; } }
  `,
})
export class TourComponent {
  readonly tour = inject(TourService);
  private readonly router = inject(Router);
  private readonly platform = inject(Platform);
  private readonly card = viewChild<ElementRef<HTMLElement>>('card');
  readonly hole = signal<Box | null>(null);
  readonly cardTop = signal(0);
  readonly cardLeft = signal(12);
  private startTimer: ReturnType<typeof setTimeout> | null = null;

  dots() {
    return Array.from({ length: this.tour.total() });
  }

  constructor() {
    const sub = this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe((e) => this.scheduleStart(e.urlAfterRedirects));
    const onResize = () => this.place();
    window.addEventListener('resize', onResize);
    // Android back closes the tour instead of leaving the screen.
    const back = this.platform.backButton.subscribeWithPriority(150, (next) => (this.tour.active() ? this.tour.finish() : next()));
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      back.unsubscribe();
      window.removeEventListener('resize', onResize);
    });
    // Re-place the spotlight whenever the step changes.
    effect(() => {
      const s = this.tour.step();
      this.hole.set(null);
      if (s) setTimeout(() => this.focusStep(), 0);
    });
  }

  /** The card changes height with the language, so it is placed again. */
  setTelugu(on: boolean): void {
    this.tour.setTelugu(on);
    setTimeout(() => this.place(), 50);
  }

  /** Waits for the new screen to render (and its data to load) before starting its tour. */
  private scheduleStart(url: string): void {
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = setTimeout(() => {
      if (this.router.url === url) this.tour.maybeStart(url, (sel) => !!visibleElement(sel));
    }, 900);
  }

  private focusStep(): void {
    const s = this.tour.step();
    const el = s?.target ? visibleElement(s.target) : null;
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => {
      this.place();
      this.card()?.nativeElement.focus();
    }, el ? 380 : 0);
  }

  private place(): void {
    const s = this.tour.step();
    const el = s?.target ? visibleElement(s.target) : null;
    if (!el) {
      this.hole.set(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const pad = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const box = { top: Math.max(4, r.top - pad), left: Math.max(4, r.left - pad), width: Math.min(vw - 8, r.width + pad * 2), height: Math.min(vh - 8, r.height + pad * 2) };
    this.hole.set(box);
    const cardW = Math.min(340, vw - 24);
    const cardH = this.card()?.nativeElement.offsetHeight ?? 220;
    // Below the element when there is room, else above it, else pinned to the bottom.
    let top = box.top + box.height + 12;
    if (top + cardH > vh - 8) top = box.top - cardH - 12;
    if (top < 8) top = vh - cardH - 16;
    const left = Math.min(Math.max(12, r.left + r.width / 2 - cardW / 2), vw - cardW - 12);
    this.cardTop.set(top);
    this.cardLeft.set(left);
  }
}
