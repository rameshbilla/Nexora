import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Decorative finance illustration for the Home balance card: a wallet with a card, a stack of
 * gold coins and a rising bar chart, gently floating. Drawn in SVG so it is crisp, themed by the
 * card's gradient behind it and works offline.
 */
@Component({
  selector: 'nx-money-art',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 160 130" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="nxmaWallet" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".95" /><stop offset="1" stop-color="#dbe7ff" stop-opacity=".9" /></linearGradient>
        <linearGradient id="nxmaFlap" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c7d8ff" /><stop offset="1" stop-color="#9db8ff" /></linearGradient>
        <linearGradient id="nxmaCard" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22d3ee" /><stop offset="1" stop-color="#3b82f6" /></linearGradient>
        <linearGradient id="nxmaCoin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a" /><stop offset="1" stop-color="#f5a623" /></linearGradient>
        <linearGradient id="nxmaBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".95" /><stop offset="1" stop-color="#ffffff" stop-opacity=".35" /></linearGradient>
      </defs>

      <!-- rising bars + arrow -->
      <g class="bars">
        <rect x="96" y="70" width="12" height="30" rx="3" fill="url(#nxmaBar)" />
        <rect x="113" y="56" width="12" height="44" rx="3" fill="url(#nxmaBar)" />
        <rect x="130" y="40" width="12" height="60" rx="3" fill="url(#nxmaBar)" />
        <path class="arrow" d="M92 62 L112 46 L124 52 L146 26" fill="none" stroke="#3cf0a0" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M138 24 L148 24 L148 34" fill="none" stroke="#3cf0a0" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
      </g>

      <!-- wallet -->
      <g class="wallet">
        <rect x="18" y="58" width="78" height="54" rx="12" fill="url(#nxmaWallet)" />
        <rect x="28" y="44" width="54" height="30" rx="5" fill="url(#nxmaCard)" transform="rotate(-10 55 59)" />
        <rect x="31" y="52" width="40" height="4" rx="2" fill="#ffffff" opacity=".7" transform="rotate(-10 55 59)" />
        <path d="M18 70 Q18 60 30 60 L96 60 L96 74 L18 74 Z" fill="url(#nxmaFlap)" />
        <rect x="70" y="78" width="30" height="20" rx="8" fill="#9db8ff" />
        <circle cx="82" cy="88" r="4" fill="#ffffff" />
      </g>

      <!-- coins -->
      <g class="coins">
        <ellipse cx="22" cy="116" rx="15" ry="5" fill="#d98b0f" />
        <rect x="7" y="104" width="30" height="12" fill="url(#nxmaCoin)" />
        <ellipse cx="22" cy="104" rx="15" ry="5" fill="#ffe27a" />
        <rect x="7" y="94" width="30" height="10" fill="url(#nxmaCoin)" />
        <ellipse cx="22" cy="94" rx="15" ry="5" fill="#fff0b3" />
        <text x="22" y="97.5" text-anchor="middle" font-size="8" font-weight="800" fill="#c47c00">₹</text>
      </g>
      <g class="coin">
        <circle cx="120" cy="14" r="9" fill="url(#nxmaCoin)" />
        <text x="120" y="17.5" text-anchor="middle" font-size="10" font-weight="800" fill="#b46d00">₹</text>
      </g>
      <circle class="spark s1" cx="12" cy="40" r="2.2" fill="#ffffff" />
      <circle class="spark s2" cx="150" cy="58" r="1.8" fill="#ffffff" />
      <circle class="spark s3" cx="88" cy="20" r="1.6" fill="#ffffff" />
    </svg>
  `,
  styles: `
    :host { display: block; pointer-events: none; }
    svg { width: 100%; height: 100%; display: block; overflow: visible; filter: drop-shadow(0 10px 16px rgba(0, 0, 0, .18)); }
    .wallet { animation: float 5s ease-in-out infinite; transform-origin: center; }
    .coins { animation: float 5s .6s ease-in-out infinite; }
    .bars { animation: float 6s 1.2s ease-in-out infinite; }
    .coin { animation: bob 3.2s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
    .arrow { stroke-dasharray: 80; stroke-dashoffset: 80; animation: draw 1.2s .4s cubic-bezier(.3,.7,.2,1) forwards; }
    .spark { animation: twinkle 2.6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
    .s2 { animation-delay: .9s; } .s3 { animation-delay: 1.7s; }
    @keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
    @keyframes bob { 0%, 100% { transform: translateY(0) rotate(0); } 50% { transform: translateY(-6px) rotate(12deg); } }
    @keyframes draw { to { stroke-dashoffset: 0; } }
    @keyframes twinkle { 0%, 100% { opacity: .25; transform: scale(.7); } 50% { opacity: 1; transform: scale(1.2); } }
    @media (prefers-reduced-motion: reduce) { .wallet, .coins, .bars, .coin, .spark { animation: none; } .arrow { animation: none; stroke-dashoffset: 0; } }
  `,
})
export class MoneyArtComponent {}
