import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Decorative finance illustration for the Home balance card: a blue wallet with gold
 * coins, the coins gently floating. Drawn in SVG so it is crisp, themed by the
 * card's gradient behind it and works offline.
 */
@Component({
  selector: 'nx-money-art',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 160 130" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="nxmaWallet" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9fd0ff" /><stop offset="1" stop-color="#3f8df5" /></linearGradient>
        <linearGradient id="nxmaFlap" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c9e4ff" /><stop offset="1" stop-color="#76b4ff" /></linearGradient>
        <linearGradient id="nxmaCoin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a" /><stop offset="1" stop-color="#f5a623" /></linearGradient>
      </defs>
      <g class="coin">
        @for (c of coins; track c.x) {
          <g [attr.transform]="'translate(' + c.x + ' ' + c.y + ') rotate(' + c.r + ')'"><circle r="15" fill="url(#nxmaCoin)" /><circle r="11" fill="none" stroke="#d98b0f" stroke-width="1.6" opacity=".7" /><text y="5" text-anchor="middle" font-size="14" font-weight="800" fill="#a86400">₹</text></g>
        }
      </g>
      <g class="wallet" transform="rotate(-6 100 78)">
        <rect x="46" y="44" width="100" height="70" rx="15" fill="url(#nxmaWallet)" />
        <path d="M46 62 V59 Q46 44 61 44 H131 Q146 44 146 59 V62 Z" fill="url(#nxmaFlap)" />
        <rect x="114" y="70" width="38" height="24" rx="12" fill="#2a74e6" />
        <circle cx="127" cy="82" r="5" fill="#ffffff" />
      </g>
      <g class="coins">
        @for (y of [116, 107, 98]; track y) { <rect x="14" [attr.y]="y - 8" width="40" height="11" rx="5.5" fill="url(#nxmaCoin)" stroke="#d98b0f" stroke-width="1" /> }
      </g>
    </svg>
  `,
  styles: `
    :host { display: block; pointer-events: none; }
    svg { width: 100%; height: 100%; display: block; overflow: visible; filter: drop-shadow(0 10px 16px rgba(0, 0, 0, .18)); }
    
    .coins { animation: float 5s .6s ease-in-out infinite; }
    .coin { animation: bob 3.2s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
    @keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
    @keyframes bob { 0%, 100% { transform: translateY(0) rotate(0); } 50% { transform: translateY(-6px) rotate(12deg); } }
    @media (prefers-reduced-motion: reduce) { .wallet, .coins, .coin { animation: none; } }
  `,
})
export class MoneyArtComponent {
  readonly coins = [{ x: 78, y: 32, r: -12 }, { x: 108, y: 24, r: 10 }];
}
