import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Circular avatar: the user's photo when there is one, else their initials on the brand gradient. */
@Component({
  selector: 'nx-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    class="av"
    [style.width.px]="size()"
    [style.height.px]="size()"
    [style.font-size.px]="size() * 0.38"
    aria-hidden="true"
  >
    @if (src()) {
      <img [src]="src()" alt="" />
    } @else {
      {{ initials() }}
    }
  </span>`,
  styles: `
    .av {
      display: inline-grid;
      place-items: center;
      border-radius: 50%;
      background: var(--nx-hero-gradient);
      color: #fff;
      font-family: var(--nx-font-display);
      font-weight: 600;
      flex: none;
      box-shadow: 0 0 0 3px var(--nx-surface);
      overflow: hidden;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
  `,
})
export class AvatarComponent {
  readonly name = input('');
  readonly size = input(48);
  /** Photo URL (data URL or https). Null / empty shows initials. */
  readonly src = input<string | null>(null);
  readonly initials = computed(
    () =>
      this.name()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join('') || 'N',
  );
}
