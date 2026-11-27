import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { LogoComponent } from '../../shared/ui/logo.component';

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
          <ellipse cx="160" cy="170" rx="150" ry="120" fill="url(#wGlow)" />
          <ellipse cx="160" cy="262" rx="120" ry="16" fill="#5B3FE4" opacity="0.12" />

          <!-- floating tiles -->
          <g transform="translate(64 64) rotate(-12)"><rect width="46" height="46" rx="12" fill="#5B3FE4" /><path d="M11 16h24v16H11z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" /><path d="M11 17l12 9 12-9" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" /></g>
          <g transform="translate(142 20) rotate(8)"><rect width="44" height="40" rx="12" fill="#2EC4B6" /><path d="M10 13h24M10 21h16" stroke="#fff" stroke-width="3" stroke-linecap="round" /><path d="M14 40l6-6" stroke="#2EC4B6" stroke-width="6" /></g>
          <g transform="translate(222 48) rotate(10)"><rect width="46" height="46" rx="12" fill="#7C5CF7" /><rect x="10" y="13" width="26" height="22" rx="4" fill="none" stroke="#fff" stroke-width="3" /><path d="M10 20h26M17 10v6M29 10v6" stroke="#fff" stroke-width="3" stroke-linecap="round" /></g>
          <g transform="translate(26 140) rotate(-8)"><rect width="44" height="44" rx="12" fill="#4B2BD6" /><path d="M10 24l12-11 12 11v11H10z" fill="#fff" /></g>
          <g transform="translate(252 140)"><circle r="18" cx="18" cy="18" fill="url(#wCoin)" /><text x="18" y="25" text-anchor="middle" font-family="Poppins, sans-serif" font-weight="700" font-size="18" fill="#fff">$</text></g>

          <!-- coins -->
          <g><ellipse cx="88" cy="238" rx="26" ry="9" fill="#E09A0E" /><ellipse cx="88" cy="232" rx="26" ry="9" fill="url(#wCoin)" /><ellipse cx="94" cy="222" rx="26" ry="9" fill="#E09A0E" /><ellipse cx="94" cy="216" rx="26" ry="9" fill="url(#wCoin)" /></g>

          <!-- wallet -->
          <rect x="96" y="110" width="150" height="128" rx="22" fill="url(#wWallet)" />
          <rect x="96" y="110" width="150" height="34" rx="17" fill="#8A6FFF" opacity="0.55" />
          <rect x="196" y="160" width="58" height="40" rx="12" fill="#4527C9" />
          <circle cx="216" cy="180" r="7" fill="#B4A5FF" />

          <!-- shield -->
          <path d="M214 138 l44 14 v32 c0 30 -20 50 -44 60 c-24 -10 -44 -30 -44 -60 v-32 z" fill="url(#wShield)" stroke="#fff" stroke-width="5" />
          <path d="M196 188 l13 13 25 -27" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>

        <div class="cta">
          <a class="nx-btn" routerLink="/auth/sign-up">Get Started</a>
          <a class="nx-btn ghost" routerLink="/auth/sign-in">Sign In</a>
        </div>
      </main>
    </ion-content>
  `,
  styles: `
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
      gap: 16px; text-align: center;
    }
    .tag { margin: 10px 0 0; font-weight: 500; color: var(--nx-ink); }
    .art { width: min(100%, 340px); height: auto; }
    .cta { width: 100%; max-width: 360px; display: flex; flex-direction: column; gap: 8px; }  `,
})
export class WelcomePage {}
