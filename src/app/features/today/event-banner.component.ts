import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TodayBanner } from '../../shared/domain/today';
import { FinanceFilesService } from '../money/shared/finance-files.service';

/** Falling / rising bits per scene: left %, size px, delay s, duration s, colour. */
const BITS = Array.from({ length: 12 }, (_, i) => ({
  x: (i * 37 + 6) % 100,
  size: 9 + ((i * 5) % 8),
  delay: -((i * 1.7) % 7),
  time: 5 + ((i * 3) % 4),
  color: ['#ffe066', '#ff8fab', '#8ce99a', '#74c0fc', '#ffffff', '#ffc078'][i % 6],
}));

/** One of today's events on Home: its photo with a cake, hearts or flowers moving around it. */
@Component({
  selector: 'nx-event-banner',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a [class]="'card ' + b().scene" [routerLink]="b().link" [queryParams]="b().query">
      <span class="bits" aria-hidden="true">
        @for (p of bits; track $index) {
          <svg viewBox="0 0 24 24" [style.left.%]="p.x" [style.width.px]="p.size" [style.color]="p.color" [style.animation-delay.s]="p.delay" [style.animation-duration.s]="p.time">
            @switch (b().scene) {
              @case ('birthday') { <rect x="6" y="3" width="11" height="17" rx="3" fill="currentColor" /> }
              @case ('love') { <path [attr.d]="heart" fill="currentColor" /> }
              @default { <path d="M12 2c7 5 7 14 0 20C5 16 5 7 12 2z" fill="currentColor" /> }
            }
          </svg>
        }
      </span>
      <span class="txt"><small>{{ b().kicker }}</small><b>{{ b().title }}</b>@if (b().sub) { <span>{{ b().sub }}</span> }</span>
      <span class="art" [class.has]="photo()">
        @if (photo(); as u) { <img [src]="u" alt="" (error)="photo.set(null)" /> }
        @switch (b().scene) {
          @case ('birthday') {
            <svg class="main cake" viewBox="0 0 100 100" aria-hidden="true">
              @for (x of [32, 50, 68]; track x; let i = $index) {
                <rect [attr.x]="x - 2.5" y="26" width="5" height="20" rx="2" [attr.fill]="['#74c0fc', '#ffe066', '#8ce99a'][i]" />
                <path class="flame" [style.animation-delay.ms]="i * -230" [style.transform-origin]="x + 'px 25px'" [attr.d]="'M' + x + ' 10c5 7 5 14 0 15c-5-1-5-8 0-15z'" fill="#ffb627" />
              }
              <rect x="20" y="44" width="60" height="22" rx="6" fill="#ffd6e4" />
              <path d="M20 50c0-4 3-6 6-6h48c3 0 6 2 6 6c0 7-9 8-10 1c-1 9-12 9-13 0c-1 8-13 8-14 0c-1 9-12 9-13 0c-1 7-10 6-10-1z" fill="#ff5c8a" />
              <rect x="10" y="64" width="80" height="26" rx="7" fill="#fff" />
              <path d="M10 71c0-4 3-7 7-7h66c4 0 7 3 7 7c0 8-11 8-12 0c-1 9-14 9-15 0c-1 9-12 9-13 0c-1 9-12 9-13 0c-1 9-14 9-15 0c-1 8-12 8-12 0z" fill="#9b5de5" />
              <rect x="4" y="89" width="92" height="6" rx="3" fill="#ffe066" />
            </svg>
          }
          @case ('love') { <svg class="main heart" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="heart" fill="#fff" /><path d="M6.5 6.2c-1.6.5-2.4 2-2.2 3.6" stroke="#ff9dbb" stroke-width="1.4" stroke-linecap="round" fill="none" /></svg> }
          @default {
            <svg class="main flower" viewBox="0 0 100 100" aria-hidden="true">
              @for (f of flowers; track $index) {
                <g [attr.transform]="'translate(' + f.x + ' ' + f.y + ') scale(' + f.s + ')'"><g class="bloom" [style.animation-delay.ms]="f.d">
                  @for (a of [0, 60, 120, 180, 240, 300]; track a) { <ellipse cx="0" cy="-15" rx="9" ry="14" [attr.transform]="'rotate(' + a + ')'" [attr.fill]="f.c" /> }
                  <circle r="8" fill="#ffd43b" />
                </g></g>
              }
            </svg>
          }
        }
      </span>
    </a>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .card { position: relative; display: flex; align-items: center; gap: 10px; min-height: 142px; padding: 16px; border-radius: 24px; overflow: hidden; color: #fff; text-decoration: none; box-shadow: var(--nx-shadow-card); }
    .birthday { background: linear-gradient(120deg, #6d28d9, #c026d3 60%, #db2777); }
    .love { background: linear-gradient(120deg, #9f1239, #e11d48 60%, #f43f5e); }
    .flowers { background: linear-gradient(120deg, #115e59, #0f766e 55%, #15803d); }
    .txt { position: relative; z-index: 1; flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; text-shadow: 0 1px 3px rgba(0,0,0,.25); }
    .txt small { font: 600 12.5px var(--nx-font-body); }
    .txt b { font: 700 20px/1.2 var(--nx-font-display); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .txt span { font-size: 13px; }
    .art { position: relative; z-index: 1; flex: none; width: 108px; height: 108px; }
    img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; border: 4px solid #fff; box-shadow: 0 8px 20px rgba(0,0,0,.3); box-sizing: border-box; animation: nx-pop .6s cubic-bezier(.34,1.56,.64,1) both; }
    .main { position: absolute; inset: 0; width: 100%; height: 100%; filter: drop-shadow(0 4px 8px rgba(0,0,0,.25)); }
    .has .main { inset: auto auto -6px -14px; width: 56px; height: 56px; }
    .cake { animation: nx-float 3s ease-in-out infinite; }
    .flame { animation: flick .7s ease-in-out infinite alternate; }
    .heart { animation: beat 1.3s ease-in-out infinite; }
    .bloom { animation: bloom 4s ease-in-out infinite alternate; }
    .bits svg { position: absolute; top: -20px; opacity: .75; animation: fall 6s linear infinite; }
    .love .bits svg { top: auto; bottom: -20px; color: #ffc2d1 !important; animation-name: rise; }
    @keyframes flick { from { transform: scale(1, .85) rotate(-4deg); } to { transform: scale(.88, 1.12) rotate(4deg); } }
    @keyframes beat { 0%, 45%, 100% { transform: scale(.92); } 15% { transform: scale(1.08); } 30% { transform: scale(.97); } }
    @keyframes bloom { from { transform: scale(.82) rotate(-14deg); } to { transform: scale(1.05) rotate(14deg); } }
    @keyframes fall { from { transform: translate(0, 0) rotate(0); } to { transform: translate(24px, 230px) rotate(400deg); } }
    @keyframes rise { 0% { transform: translate(0, 0) scale(.6); } 50% { transform: translate(10px, -110px) scale(1); } 100% { transform: translate(-6px, -230px) scale(1.1); } }
    @media (prefers-reduced-motion: reduce) { .bits { display: none; } }
  `,
})
export class EventBannerComponent {
  private readonly files = inject(FinanceFilesService);
  readonly b = input.required<TodayBanner>();
  readonly bits = BITS;
  readonly heart = 'M12 21C5 15.5 2 12 2 8a5.2 5.2 0 0 1 10-2.2A5.2 5.2 0 0 1 22 8c0 4-3 7.5-10 13z';
  readonly flowers = [
    { x: 38, y: 58, s: 1.15, c: '#ff8fab', d: 0 },
    { x: 74, y: 36, s: 0.8, c: '#ffffff', d: -1400 },
    { x: 78, y: 78, s: 0.65, c: '#ffc078', d: -2600 },
  ];

  /** The event's first attached image, at full size (the list thumbnails are too small here). */
  readonly photo = signal<string | null>(null);
  private readonly doc = computed(() => (this.b().eventId ? this.files.firstImage('calendar_event', this.b().eventId) : null), { equal: (a, b) => a?.id === b?.id });

  constructor() {
    effect((onCleanup) => {
      const doc = this.doc();
      let stale = false;
      onCleanup(() => (stale = true));
      untracked(() => this.photo.set(null));
      if (!doc) return;
      this.files.url(doc).then(
        (u) => { if (!stale) this.photo.set(u); },
        () => undefined, // offline: the animation alone
      );
    });
  }
}
