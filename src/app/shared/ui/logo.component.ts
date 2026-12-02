import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Nexora logo: the "N" emblem (orbit, growth bars, calendar) + the name.
 * The name is text in the theme's ink colour so it stays readable in light and dark mode;
 * the full image wordmark (`brand/nexora-wordmark.png`) is for light backgrounds only.
 */
@Component({
  selector: 'nx-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="logo" [style.font-size.px]="size()">
      <img src="brand/nexora-mark.png" alt="" aria-hidden="true" />
      @if (showName()) {
        <span class="name">Nexora</span>
      }
    </span>
  `,
  styles: `
    .logo { display: inline-flex; align-items: center; gap: 0.3em; font-family: var(--nx-font-display); font-weight: 700; color: var(--nx-ink); letter-spacing: -0.01em; }
    img { height: 1.35em; width: auto; display: block; }
    .name { line-height: 1; }
  `,
})
export class LogoComponent {
  readonly size = input(40);
  readonly showName = input(true);
}
