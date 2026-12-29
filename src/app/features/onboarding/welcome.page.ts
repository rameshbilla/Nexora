import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { LogoComponent } from '../../shared/ui/logo.component';

/**
 * Landing screen. The illustration animates continuously: the icons fly in from outside the
 * screen and gather around the wallet, float there, then scatter and gather again; the wallet
 * bobs, the shield pulses and its tick redraws. Everything stays still with reduced motion.
 */
@Component({
  selector: 'nx-welcome',
  imports: [IonContent, RouterLink, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content [fullscreen]="true">
      <main class="welcome">
        <div class="brand">
          <nx-logo [size]="44" />
          <p class="tag">Your Life. Your Money. One Place.</p>
        </div>

        <svg class="art" viewBox="0 0 320 300" role="img" aria-label="A wallet protected by a shield, surrounded by mail, chat, calendar and home icons">
          <defs>
            <linearGradient id="wWallet" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#6B4BF5" /><stop offset="1" stop-color="#3B22B8" />
            </linearGradient>
            <linearGradient id="wShield" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#3FC3FF" /><stop offset="1" stop-color="#1F7BEF" />
            </linearGradient>
            <linearGradient id="wCoin" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#FFD36A" /><stop offset="1" stop-color="#F2A814" />
            </linearGradient>
            <radialGradient id="wGlow" cx="0.5" cy="0.55" r="0.5">
              <stop offset="0" stop-color="#B9A9FF" stop-opacity="0.55" /><stop offset="1" stop-color="#B9A9FF" stop-opacity="0" />
            </radialGradient>
          </defs>
          <ellipse class="glow" cx="160" cy="170" rx="150" ry="120" fill="url(#wGlow)" />
          <ellipse class="shadow" cx="160" cy="262" rx="120" ry="16" fill="#5B3FE4" opacity="0.12" />

          <!-- twinkles -->
          <g class="sparks" fill="#fff">
            <circle class="sp s1" cx="118" cy="40" r="2.2" />
            <circle class="sp s2" cx="290" cy="110" r="1.8" />
            <circle class="sp s3" cx="20" cy="110" r="2" />
            <circle class="sp s4" cx="300" cy="215" r="2.4" />
            <circle class="sp s5" cx="210" cy="18" r="1.6" />
          </g>

          <!-- coins (gather from bottom-left) -->
          <g class="gather coins"><g class="float f2">
            <ellipse cx="88" cy="238" rx="26" ry="9" fill="#E09A0E" /><ellipse cx="88" cy="232" rx="26" ry="9" fill="url(#wCoin)" /><ellipse cx="94" cy="222" rx="26" ry="9" fill="#E09A0E" /><ellipse cx="94" cy="216" rx="26" ry="9" fill="url(#wCoin)" />
          </g></g>

          <!-- wallet -->
          <g class="rise"><g class="bob">
            <rect x="96" y="110" width="150" height="128" rx="22" fill="url(#wWallet)" />
            <rect x="96" y="110" width="150" height="34" rx="17" fill="#8A6FFF" opacity="0.55" />
            <rect x="196" y="160" width="58" height="40" rx="12" fill="#4527C9" />
            <circle cx="216" cy="180" r="7" fill="#B4A5FF" />
          </g></g>

          <!-- floating tiles: each flies in from outside, floats, scatters, and gathers again -->
          <g class="gather mail"><g class="float f1">
            <g transform="translate(64 64) rotate(-12)"><rect width="46" height="46" rx="12" fill="#5B3FE4" /><path d="M11 16h24v16H11z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" /><path d="M11 17l12 9 12-9" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" /></g>
          </g></g>
          <g class="gather chat"><g class="float f2">
            <g transform="translate(142 20) rotate(8)"><rect width="44" height="40" rx="12" fill="#2EC4B6" /><path d="M10 13h24M10 21h16" stroke="#fff" stroke-width="3" stroke-linecap="round" /><path d="M14 40l6-6" stroke="#2EC4B6" stroke-width="6" /></g>
          </g></g>
          <g class="gather cal"><g class="float f3">
            <g transform="translate(222 48) rotate(10)"><rect width="46" height="46" rx="12" fill="#7C5CF7" /><rect x="10" y="13" width="26" height="22" rx="4" fill="none" stroke="#fff" stroke-width="3" /><path d="M10 20h26M17 10v6M29 10v6" stroke="#fff" stroke-width="3" stroke-linecap="round" /></g>
          </g></g>
          <g class="gather home"><g class="float f4">
            <g transform="translate(26 140) rotate(-8)"><rect width="44" height="44" rx="12" fill="#4B2BD6" /><path d="M10 24l12-11 12 11v11H10z" fill="#fff" /></g>
          </g></g>
          <g class="gather dollar"><g class="float f1"><g class="flip">
            <g transform="translate(252 140)"><circle r="18" cx="18" cy="18" fill="url(#wCoin)" /><text x="18" y="25" text-anchor="middle" font-family="Poppins, sans-serif" font-weight="700" font-size="18" fill="#fff">$</text></g>
          </g></g></g>

          <!-- shield -->
          <g class="drop"><g class="pulse">
            <path d="M214 138 l44 14 v32 c0 30 -20 50 -44 60 c-24 -10 -44 -30 -44 -60 v-32 z" fill="url(#wShield)" stroke="#fff" stroke-width="5" />
            <path class="tick" d="M196 188 l13 13 25 -27" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" />
          </g></g>
        </svg>

        <div class="cta">
          <!-- Accounts are created by the super admin (public sign-up is off). -->
          <a class="nx-btn" routerLink="/auth/sign-in">Sign In</a>
          <p class="no-account">Don't have an account? Ask your admin, owner or lender to create one for you.</p>
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .no-account { margin: 4px 0 0; text-align: center; font-size: 13px; opacity: 0.8; }
    ion-content {
      --background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--nx-primary) 14%, var(--nx-bg)) 0%,
        var(--nx-bg) 45%,
        color-mix(in srgb, var(--nx-primary) 9%, var(--nx-bg)) 100%
      );
    }
    .welcome {
      min-height: 100%;
      display: flex; flex-direction: column; justify-content: space-between; align-items: center;
      padding: calc(56px + env(safe-area-inset-top, 0px)) 24px calc(28px + env(safe-area-inset-bottom, 0px));
      gap: 16px; text-align: center; overflow: hidden;
    }
    .tag { margin: 10px 0 0; font-weight: 500; color: var(--nx-ink); }
    .art { width: min(100%, 340px); height: auto; overflow: visible; }
    .cta { width: 100%; max-width: 360px; display: flex; flex-direction: column; gap: 8px; }

    /* Brand and buttons ease in. */
    .brand { animation: fade-down .8s cubic-bezier(.2,.8,.2,1) both; }
    .tag { animation: fade-in .8s .3s ease both; }
    .cta { animation: fade-up .8s 1.4s cubic-bezier(.2,.8,.2,1) both; }

    svg g { transform-box: fill-box; transform-origin: center; }

    /* Background glow breathes; the floor shadow follows the wallet. */
    .glow { transform-box: fill-box; transform-origin: center; animation: breathe 4s ease-in-out infinite; }
    .shadow { transform-box: fill-box; transform-origin: center; animation: shadow 4s ease-in-out infinite; }

    /* Wallet rises from below once, then bobs. */
    .rise { animation: rise 1s cubic-bezier(.2,.9,.3,1.2) both; }
    .bob { animation: bob 4s 1s ease-in-out infinite; }

    /* Shield drops in, then gently pulses; the tick redraws. */
    .drop { animation: drop .9s .6s cubic-bezier(.2,.9,.3,1.3) both; }
    .pulse { animation: pulse 3s 1.6s ease-in-out infinite; }
    .tick { stroke-dasharray: 60; stroke-dashoffset: 60; animation: tick 4s 1.3s ease-in-out infinite; }

    /*
     * Icons: one 10 s cycle — fly in from outside (--fx/--fy), settle, stay, scatter, repeat.
     * Staggered delays keep them arriving one after another every cycle.
     */
    .gather { animation: gather 10s cubic-bezier(.25,.8,.3,1) infinite both; }
    .mail   { --fx: -260px; --fy: -220px; --fr: -120deg; animation-delay: .5s; }
    .chat   { --fx: 0px;    --fy: -320px; --fr: 90deg;   animation-delay: .7s; }
    .cal    { --fx: 260px;  --fy: -240px; --fr: 140deg;  animation-delay: .9s; }
    .home   { --fx: -300px; --fy: 40px;   --fr: -90deg;  animation-delay: 1.1s; }
    .dollar { --fx: 300px;  --fy: 60px;   --fr: 180deg;  animation-delay: 1.3s; }
    .coins  { --fx: -240px; --fy: 220px;  --fr: -40deg;  animation-delay: 1.5s; }

    .float { animation: float 3.6s ease-in-out infinite; }
    .f1 { --dy: -8px; --rot: 4deg; animation-duration: 3.4s; }
    .f2 { --dy: -6px; --rot: -3deg; animation-duration: 4.1s; animation-delay: -1s; }
    .f3 { --dy: -9px; --rot: -5deg; animation-duration: 3.8s; animation-delay: -2s; }
    .f4 { --dy: -7px; --rot: 3deg; animation-duration: 4.4s; animation-delay: -.6s; }
    .flip { animation: flip 3s 2s ease-in-out infinite; }

    .sp { transform-box: fill-box; transform-origin: center; opacity: 0; animation: twinkle 2.6s ease-in-out infinite; }
    .s2 { animation-delay: .5s; } .s3 { animation-delay: 1s; } .s4 { animation-delay: 1.6s; } .s5 { animation-delay: 2.1s; }

    @keyframes gather {
      0%   { transform: translate(var(--fx), var(--fy)) rotate(var(--fr)) scale(.3); opacity: 0; }
      10%  { opacity: 1; }
      14%  { transform: translate(0, 0) rotate(0) scale(1.12); }
      18%  { transform: translate(0, 0) rotate(0) scale(1); opacity: 1; }
      86%  { transform: translate(0, 0) rotate(0) scale(1); opacity: 1; }
      92%  { transform: translate(0, 0) rotate(0) scale(1.1); opacity: 1; }
      100% { transform: translate(var(--fx), var(--fy)) rotate(var(--fr)) scale(.3); opacity: 0; }
    }
    @keyframes float { 0%, 100% { transform: translate(0, 0) rotate(0); } 50% { transform: translate(0, var(--dy)) rotate(var(--rot)); } }
    @keyframes flip { 0%, 60%, 100% { transform: scaleX(1); } 75% { transform: scaleX(-1); } 90% { transform: scaleX(1); } }
    @keyframes rise { from { transform: translateY(260px) scale(.6); opacity: 0; } to { transform: none; opacity: 1; } }
    @keyframes bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
    @keyframes shadow { 0%, 100% { transform: scale(1); opacity: .12; } 50% { transform: scale(.92); opacity: .08; } }
    @keyframes drop { from { transform: translate(140px, -320px) rotate(40deg) scale(.4); opacity: 0; } to { transform: none; opacity: 1; } }
    @keyframes pulse { 0%, 100% { transform: scale(1); } 15% { transform: scale(1.06); } 30% { transform: scale(1); } 45% { transform: scale(1.04); } 60% { transform: scale(1); } }
    @keyframes tick { 0%, 10% { stroke-dashoffset: 60; } 35%, 85% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: 0; } }
    @keyframes breathe { 0%, 100% { transform: scale(.94); opacity: .8; } 50% { transform: scale(1.06); opacity: 1; } }
    @keyframes twinkle { 0%, 100% { opacity: 0; transform: scale(.4); } 50% { opacity: .9; transform: scale(1.4); } }
    @keyframes fade-down { from { opacity: 0; transform: translateY(-24px); } to { opacity: 1; transform: none; } }
    @keyframes fade-up { from { opacity: 0; transform: translateY(32px); } to { opacity: 1; transform: none; } }
    @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }

    @media (prefers-reduced-motion: reduce) {
      .brand, .tag, .cta, .glow, .shadow, .rise, .bob, .drop, .pulse, .gather, .float, .flip { animation: none !important; }
      .tick { animation: none; stroke-dashoffset: 0; }
      .sp { display: none; }
    }
  `,
})
export class WelcomePage {}
