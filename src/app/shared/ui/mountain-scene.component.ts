import { ChangeDetectionStrategy, Component, input } from '@angular/core';

let uid = 0;

/**
 * A small looping scene: mountains, a glowing sun, drifting clouds, a waving flag on the peak
 * and a dotted trail with a climber walking up it ("small steps, big dreams").
 * `tone="hero"` draws it in soft white for purple / coloured cards; `tone="page"` in the theme colour.
 * Decorative only (aria-hidden); stops moving for "reduce motion".
 */
@Component({
  selector: 'nx-mountain-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class]': "'tone-' + tone()" },
  template: `
    <svg viewBox="0 0 220 170" preserveAspectRatio="xMaxYMax meet">
      <defs>
        <linearGradient [attr.id]="id + 'a'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="m1a" /><stop offset="1" class="m1b" /></linearGradient>
        <linearGradient [attr.id]="id + 'b'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="m2a" /><stop offset="1" class="m2b" /></linearGradient>
      </defs>
      <circle class="glow" cx="168" cy="38" r="30" />
      <circle class="sun" cx="168" cy="38" r="20" />
      <g class="cloud c1"><ellipse cx="40" cy="34" rx="20" ry="8" /><ellipse cx="54" cy="30" rx="12" ry="9" /></g>
      <g class="cloud c2"><ellipse cx="120" cy="22" rx="16" ry="6" /><ellipse cx="130" cy="19" rx="9" ry="7" /></g>
      <g class="birds"><path d="M70 50 q4 -4 8 0 q4 -4 8 0" /><path d="M92 42 q3 -3 6 0 q3 -3 6 0" /></g>
      <path d="M0 170 L70 70 L110 118 L150 58 L220 170 Z" [attr.fill]="'url(#' + id + 'a)'" class="back" />
      <path d="M-10 170 L60 108 L100 140 L150 96 L230 170 Z" [attr.fill]="'url(#' + id + 'b)'" />
      <path [attr.id]="id + 'p'" class="trail" d="M70 165 C 90 150, 80 135, 105 128 S 130 110, 150 98" />
      <g class="flag"><line x1="150" y1="58" x2="150" y2="22" /><path d="M150 22 L178 29 L150 37 Z" /></g>
      <circle class="step s1" cx="88" cy="148" r="3" /><circle class="step s2" cx="104" cy="129" r="3" /><circle class="step s3" cx="128" cy="113" r="3" />
      <g class="climber">
        <circle r="4.5" />
        <animateMotion dur="7s" repeatCount="indefinite" rotate="0" keyPoints="0;1;1" keyTimes="0;0.85;1" calcMode="linear">
          <mpath [attr.href]="'#' + id + 'p'" />
        </animateMotion>
      </g>
    </svg>
  `,
  styles: `
    :host { display: block; pointer-events: none; }
    svg { width: 100%; height: 100%; display: block; overflow: visible; }
    .sun { fill: #fbbf24; animation: sunpulse 4s ease-in-out infinite; transform-origin: 168px 38px; }
    .glow { fill: #fbbf24; opacity: .25; animation: glow 4s ease-in-out infinite; transform-origin: 168px 38px; }
    @keyframes sunpulse { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
    @keyframes glow { 0%, 100% { transform: scale(.85); opacity: .15; } 50% { transform: scale(1.15) translateY(-4px); opacity: .35; } }
    .cloud { fill: #fff; opacity: .9; animation: drift 9s ease-in-out infinite alternate; }
    .c2 { animation-duration: 13s; animation-direction: alternate-reverse; }
    @keyframes drift { from { transform: translateX(-12px); } to { transform: translateX(14px); } }
    .birds path { fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; opacity: .6; }
    .birds { animation: fly 16s linear infinite; }
    @keyframes fly { from { transform: translate(-60px, 8px); } 50% { transform: translate(40px, -4px); } to { transform: translate(140px, 6px); } }
    .back { opacity: .55; }
    .trail { fill: none; stroke: #fff; stroke-width: 2.5; stroke-dasharray: 5 6; stroke-linecap: round; opacity: .85; animation: walk 1.8s linear infinite; }
    @keyframes walk { to { stroke-dashoffset: -22; } }
    .flag line { stroke: currentColor; stroke-width: 2.5; }
    .flag path { fill: #ff4f8b; transform-origin: 150px 29px; animation: wave 1.6s ease-in-out infinite; }
    @keyframes wave { 0%, 100% { transform: scaleX(1) skewY(0); } 50% { transform: scaleX(.84) skewY(5deg); } }
    .step { fill: #fbbf24; animation: blink 2.4s ease-in-out infinite; }
    .s2 { animation-delay: .4s; } .s3 { animation-delay: .8s; }
    @keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
    .climber circle { fill: #fbbf24; stroke: #fff; stroke-width: 1.5; }

    /* In the theme colour, on light cards. */
    :host(.tone-page) { color: var(--nx-ink); }
    :host(.tone-page) .m1a { stop-color: var(--nx-hero-b); } :host(.tone-page) .m1b { stop-color: var(--nx-primary); }
    :host(.tone-page) .m2a { stop-color: var(--nx-primary); } :host(.tone-page) .m2b { stop-color: var(--nx-hero-a); }
    /* Soft white on the purple hero cards. */
    :host(.tone-hero) { color: rgba(255, 255, 255, .85); }
    :host(.tone-hero) .m1a { stop-color: #fff; stop-opacity: .35; } :host(.tone-hero) .m1b { stop-color: #fff; stop-opacity: .08; }
    :host(.tone-hero) .m2a { stop-color: #fff; stop-opacity: .45; } :host(.tone-hero) .m2b { stop-color: #fff; stop-opacity: .1; }
    :host(.tone-hero) .cloud { opacity: .55; }
    :host(.tone-hero) .back { opacity: 1; }

    @media (prefers-reduced-motion: reduce) {
      * { animation: none !important; }
      .climber { display: none; }
    }
  `,
})
export class MountainSceneComponent {
  readonly tone = input<'hero' | 'page'>('page');
  /** Unique ids for the gradients and the trail path (several scenes can be on screen). */
  readonly id = `nxms${++uid}`;
}
