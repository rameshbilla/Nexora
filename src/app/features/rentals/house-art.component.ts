import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RentalPropertyType } from '../../shared/models/domain';

type Shape = 'house' | 'tower' | 'floors' | 'shop';

const SHAPE: Record<RentalPropertyType, Shape> = {
  independent_house: 'house', apartment_building: 'tower', multi_floor: 'floors', flat: 'tower', commercial: 'shop', other: 'house',
};

/** Paint sets; a property keeps the same one (picked from its id). */
const PALETTES = [
  { sky: ['#cfe9ff', '#f3f9ff'], wall: '#f6efe4', roof: '#2f6f5e', trim: '#d9a441', door: '#8a5a3b' },
  { sky: ['#ffe1c7', '#fff6ec'], wall: '#fbfaf6', roof: '#b4532a', trim: '#2f6f5e', door: '#2f6f5e' },
  { sky: ['#d9f2e6', '#f4fbf7'], wall: '#eef1f4', roof: '#3d4f7a', trim: '#e0a93b', door: '#3d4f7a' },
  { sky: ['#e8defc', '#faf7ff'], wall: '#fff8ef', roof: '#6b4fa3', trim: '#e7b85a', door: '#6b4fa3' },
];

/**
 * A drawn picture of a property (house, apartment tower, floors or shop) in place of a photo.
 * Clouds drift and windows glow; still when the phone asks for reduced motion.
 */
@Component({
  selector: 'nx-house-art',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient [attr.id]="gid()" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" [attr.stop-color]="p().sky[0]" />
          <stop offset="1" [attr.stop-color]="p().sky[1]" />
        </linearGradient>
      </defs>
      <rect width="320" height="180" [attr.fill]="'url(#' + gid() + ')'" />
      <circle class="sun" cx="262" cy="40" r="18" fill="#ffd36b" opacity=".9" />
      <g class="cloud c1" fill="#fff" opacity=".9"><ellipse cx="60" cy="38" rx="22" ry="9" /><ellipse cx="76" cy="32" rx="14" ry="10" /></g>
      <g class="cloud c2" fill="#fff" opacity=".75"><ellipse cx="190" cy="26" rx="18" ry="7" /><ellipse cx="202" cy="22" rx="10" ry="7" /></g>
      <!-- hills -->
      <path d="M0 150 Q80 118 160 140 T320 132 V180 H0Z" fill="#9fd3a8" opacity=".55" />
      <path d="M0 160 Q90 140 180 156 T320 150 V180 H0Z" fill="#7cc08b" />

      @switch (shape()) {
        @case ('house') {
          <g transform="translate(96 62)">
            <rect x="8" y="44" width="112" height="70" rx="3" [attr.fill]="p().wall" stroke="#00000014" />
            <path d="M-4 48 L64 4 L132 48 Z" [attr.fill]="p().roof" />
            <rect x="88" y="10" width="12" height="24" [attr.fill]="p().roof" />
            <rect x="52" y="76" width="24" height="38" rx="2" [attr.fill]="p().door" />
            <circle cx="71" cy="96" r="1.8" [attr.fill]="p().trim" />
            <rect class="win" x="20" y="62" width="22" height="20" rx="2" [attr.fill]="p().trim" />
            <rect class="win w2" x="86" y="62" width="22" height="20" rx="2" [attr.fill]="p().trim" />
            <path d="M31 62 V82 M20 72 H42 M97 62 V82 M86 72 H108" stroke="#fff" stroke-width="1.6" />
          </g>
        }
        @case ('tower') {
          <g transform="translate(110 22)">
            <rect x="0" y="10" width="100" height="144" rx="4" [attr.fill]="p().wall" stroke="#00000014" />
            <rect x="0" y="4" width="100" height="10" rx="3" [attr.fill]="p().roof" />
            @for (r of rows(6); track r) {
              @for (c of [0, 1, 2]; track c) {
                <rect class="win" [class.w2]="(r + c) % 3 === 0" [attr.x]="12 + c * 28" [attr.y]="24 + r * 20" width="20" height="12" rx="1.5" [attr.fill]="p().trim" />
              }
            }
            <rect x="38" y="138" width="24" height="16" [attr.fill]="p().door" />
          </g>
          <g transform="translate(222 86)">
            <rect x="0" y="0" width="44" height="80" rx="3" [attr.fill]="p().wall" opacity=".85" stroke="#00000010" />
            @for (r of rows(3); track r) { <rect class="win w2" x="10" [attr.y]="12 + r * 20" width="24" height="10" rx="1.5" [attr.fill]="p().trim" opacity=".8" /> }
          </g>
        }
        @case ('floors') {
          <g transform="translate(92 40)">
            @for (f of rows(3); track f) {
              <rect x="0" [attr.y]="f * 34" width="136" height="34" [attr.fill]="p().wall" stroke="#00000014" />
              <rect x="-6" [attr.y]="f * 34 + 30" width="148" height="5" rx="2" [attr.fill]="p().roof" />
              @for (c of [0, 1, 2, 3]; track c) {
                <rect class="win" [class.w2]="(f + c) % 2 === 0" [attr.x]="12 + c * 32" [attr.y]="f * 34 + 9" width="18" height="15" rx="1.5" [attr.fill]="p().trim" />
              }
            }
            <path d="M-8 0 L68 -22 L144 0 Z" [attr.fill]="p().roof" />
            <rect x="56" y="102" width="24" height="24" [attr.fill]="p().door" />
          </g>
        }
        @case ('shop') {
          <g transform="translate(86 56)">
            <rect x="0" y="22" width="148" height="92" rx="3" [attr.fill]="p().wall" stroke="#00000014" />
            <rect x="-4" y="8" width="156" height="18" rx="3" [attr.fill]="p().roof" />
            @for (s of rows(8); track s) {
              <path [attr.d]="'M' + (s * 19.5 - 4) + ' 26 h19.5 l-3 14 h-13.5 Z'" [attr.fill]="s % 2 ? p().trim : '#fff'" />
            }
            <rect class="win" x="12" y="54" width="56" height="40" rx="2" [attr.fill]="p().trim" opacity=".85" />
            <rect class="win w2" x="80" y="54" width="56" height="60" rx="2" [attr.fill]="p().door" opacity=".85" />
          </g>
        }
      }
      <!-- trees -->
      <g class="tree"><rect x="60" y="138" width="4" height="16" fill="#7a5537" /><circle cx="62" cy="132" r="12" fill="#3f9a62" /></g>
      <g class="tree t2"><rect x="276" y="140" width="4" height="14" fill="#7a5537" /><circle cx="278" cy="134" r="10" fill="#4caf72" /></g>
    </svg>
  `,
  styles: `
    :host { display: block; overflow: hidden; background: #e8f3ff; }
    svg { display: block; width: 100%; height: 100%; }
    .cloud { animation: drift 14s ease-in-out infinite alternate; }
    .cloud.c2 { animation-duration: 18s; animation-direction: alternate-reverse; }
    .win { animation: glow 4.5s ease-in-out infinite; }
    .win.w2 { animation-delay: 2.2s; }
    .tree { transform-box: fill-box; transform-origin: 50% 100%; animation: sway 5s ease-in-out infinite; }
    .tree.t2 { animation-delay: 1.4s; }
    .sun { animation: pulse 6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
    @keyframes drift { to { transform: translateX(26px); } }
    @keyframes glow { 0%, 100% { opacity: 1; } 50% { opacity: .62; } }
    @keyframes sway { 0%, 100% { transform: rotate(-2deg); } 50% { transform: rotate(2deg); } }
    @keyframes pulse { 50% { transform: scale(1.08); } }
    @media (prefers-reduced-motion: reduce) { .cloud, .win, .tree, .sun { animation: none; } }
  `,
})
export class HouseArtComponent {
  readonly type = input<RentalPropertyType>('independent_house');
  /** Any stable id; picks the colours. */
  readonly seed = input('');

  protected readonly shape = computed(() => SHAPE[this.type()] ?? 'house');
  protected readonly p = computed(() => {
    let h = 0;
    for (const ch of this.seed()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTES[h % PALETTES.length];
  });
  protected readonly gid = computed(() => `sky-${this.seed().replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'x'}-${this.type()}`);
  protected rows(n: number): number[] { return Array.from({ length: n }, (_, i) => i); }
}
