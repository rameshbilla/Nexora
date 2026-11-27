import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Nexora wordmark: gradient "N" monogram + name. */
@Component({
  selector: 'nx-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="logo" [style.font-size.px]="size()">
      <svg viewBox="0 0 64 56" aria-hidden="true" [style.height.em]="1.05">
        <defs>
          <linearGradient id="nxLogoA" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#2F6BFF" />
            <stop offset="1" stop-color="#6A3CF0" />
          </linearGradient>
          <linearGradient id="nxLogoB" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#7A5CF5" />
            <stop offset="1" stop-color="#4B2BD6" />
          </linearGradient>
        </defs>
        <path d="M6 54 L18 2 H30 L18 54 Z" fill="url(#nxLogoA)" />
        <path d="M18 2 H30 L46 54 H34 Z" fill="url(#nxLogoB)" />
        <path d="M46 54 L58 2 H46 L34 54 Z" fill="url(#nxLogoA)" opacity="0.9" />
      </svg>
      @if (showName()) {
        <span class="name">Nexora</span>
      }
    </span>
  `,
  styles: `
    .logo { display: inline-flex; align-items: center; gap: 0.35em; font-family: var(--nx-font-display); font-weight: 700; color: var(--nx-ink); letter-spacing: -0.01em; }
    svg { width: auto; }
  `,
})
export class LogoComponent {
  readonly size = input(40);
  readonly showName = input(true);
}
