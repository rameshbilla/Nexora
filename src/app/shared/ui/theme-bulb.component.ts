import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { SettingsService } from '../../core/settings/settings.service';
import { ThemeService } from '../../core/ui/theme.service';
import { ToastService } from '../../core/ui/toast.service';

/** How far the finger must pull the bulb before letting go switches the light. */
export const PULL_TO_SWITCH = 40;
const MAX_DROP = 84;

/** How far the bulb moves for a pull: it follows the finger, then the wire gets stiffer. */
export function bulbDrop(dy: number): number {
  if (dy <= 0) return 0;
  return dy <= PULL_TO_SWITCH ? dy : Math.min(MAX_DROP, PULL_TO_SWITCH + (dy - PULL_TO_SWITCH) * 0.5);
}

const sway = (deg: number, y = 0): Keyframe => ({ transform: `rotate(${deg}deg) translateY(${y}px)` });

/**
 * A bulb hanging on a wire from the top of the screen. Pull it down and let go (or tap it) to switch
 * between light (bulb on) and dark (bulb off) until the next 6 o'clock. Place it in the top row of a screen: the wire
 * runs up from the bulb past the screen edge.
 */
@Component({
  selector: 'nx-theme-bulb',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-no-tab-swipe': '' },
  template: `
    <button
      #cord type="button" class="cord" role="switch" aria-label="Light theme" title="Pull for light / dark"
      [attr.aria-checked]="lit()" [class.lit]="lit()" [class.held]="held()"
      (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up()" (pointercancel)="cancel()"
      (touchstart)="$event.stopPropagation()" (click)="tap($event)"
    >
      <span class="rig" #rig>
        <span class="hang" [style.transform]="'rotate(' + tilt() + 'deg) translateY(' + drop() + 'px)'">
          <i class="wire"></i>
          <i class="glow"></i>
          <svg viewBox="0 0 30 44" aria-hidden="true" focusable="false">
            <path class="glass" d="M11 13 C11 18 4 20 4 29 A11 11 0 0 0 26 29 C26 20 19 18 19 13 Z" />
            <path class="filament" d="M12.5 14 V25 L14 28 L15 25 L16 28 L17.5 25 V14" />
            <path class="shine" d="M8 28 A7 7 0 0 1 11 22.5" />
            <rect class="cap" x="10" y="3" width="10" height="11" rx="2" />
            <path class="thread" d="M10 7 H20 M10 10.5 H20" />
          </svg>
        </span>
      </span>
    </button>
  `,
  styles: `
    :host { display: block; position: relative; z-index: 5; width: 34px; height: 40px; flex: none; --pivot: calc(-14px - env(safe-area-inset-top, 0px)); }
    .cord { appearance: none; display: block; width: 100%; height: 100%; padding: 0; border: 0; border-radius: 12px; background: none; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
    .cord.held { cursor: grabbing; }
    .cord:focus-visible { outline: 2px solid var(--nx-primary); outline-offset: 2px; }
    /* Both swing from the top edge of the screen, where the wire is fixed. */
    .rig, .hang { position: absolute; inset: 0; transform-origin: 50% var(--pivot); }
    .hang { transition: transform .55s cubic-bezier(.3, 1.9, .5, 1); }
    .held .hang { transition: none; }
    /* Long enough to still reach the edge when the bulb is pulled down or the page is over-scrolled. */
    .wire { position: absolute; left: 50%; bottom: calc(100% - 4px); width: 2px; height: 320px; margin-left: -1px; border-radius: 1px; background: color-mix(in srgb, var(--nx-ink) 60%, var(--nx-bg)); }
    svg { position: absolute; left: 2px; top: 0; width: 30px; height: 44px; overflow: visible; }
    .glow { position: absolute; left: 50%; top: 28px; width: 92px; height: 92px; margin: -46px 0 0 -46px; border-radius: 50%; background: radial-gradient(circle, rgba(255, 196, 46, .5), rgba(255, 196, 46, .16) 45%, transparent 70%); opacity: 0; transform: scale(.5); transition: opacity .35s, transform .35s; pointer-events: none; }
    .lit .glow { opacity: 1; transform: none; }
    .glass { fill: color-mix(in srgb, var(--nx-muted) 20%, var(--nx-surface)); stroke: var(--nx-muted); stroke-width: 1.3; transition: fill .3s, stroke .3s; }
    .lit .glass { fill: #ffd24a; stroke: #d98e04; }
    .filament { fill: none; stroke: var(--nx-muted); stroke-width: 1.1; stroke-linejoin: round; stroke-linecap: round; }
    .lit .filament { stroke: #b45309; }
    .shine { fill: none; stroke: #fff; stroke-width: 1.8; stroke-linecap: round; opacity: .35; }
    .lit .shine { opacity: .9; }
    .cap { fill: #64708a; }
    .thread { stroke: #a9b3c8; stroke-width: 1.1; }
  `,
})
export class ThemeBulbComponent {
  private readonly theme = inject(ThemeService);
  private readonly settings = inject(SettingsService);
  private readonly toast = inject(ToastService);
  private readonly cord = viewChild.required<ElementRef<HTMLElement>>('cord');
  private readonly rig = viewChild.required<ElementRef<HTMLElement>>('rig');

  readonly lit = computed(() => !this.theme.dark());
  readonly held = signal(false);
  readonly drop = signal(0);
  readonly tilt = signal(0);

  private start = { x: 0, y: 0 };
  private pulled = 0;
  private dragged = false;
  private swinging?: Animation;

  down(e: PointerEvent): void {
    if (!e.isPrimary || e.button !== 0) return;
    this.cord().nativeElement.setPointerCapture(e.pointerId);
    this.start = { x: e.clientX, y: e.clientY };
    this.pulled = 0;
    this.dragged = false;
    this.held.set(true);
    this.swinging?.cancel();
  }

  move(e: PointerEvent): void {
    if (!this.held() || !e.isPrimary) return;
    const dx = e.clientX - this.start.x;
    this.pulled = e.clientY - this.start.y;
    if (Math.hypot(dx, this.pulled) > 6) this.dragged = true;
    this.drop.set(bulbDrop(this.pulled));
    this.tilt.set(Math.max(-16, Math.min(16, -dx * 0.3)));
  }

  up(): void {
    if (!this.held()) return;
    const pulled = this.dragged && this.pulled >= PULL_TO_SWITCH;
    this.letGo();
    if (pulled) void this.toggle();
  }

  cancel(): void {
    if (this.held()) this.letGo();
  }

  /** A tap, or Enter / Space (detail 0). The click that ends a drag is already handled in up(). */
  tap(e: MouseEvent): void {
    if (this.dragged && e.detail !== 0) return;
    this.swing(true);
    void this.toggle();
  }

  private letGo(): void {
    this.held.set(false);
    this.drop.set(0);
    this.tilt.set(0);
    if (this.dragged) this.swing(false);
  }

  /** One gentle swing that dies out, for when the screen opens. Never switches the light. */
  greet(): void {
    if (this.held() || this.swinging?.playState === 'running') return;
    this.play([0, 12, -9, 6, -4, 2, 0].map((deg) => sway(deg)), 2200);
  }

  /** The bulb swings a little and settles; a tap also tugs the wire first. */
  private swing(tug: boolean): void {
    this.play([sway(0), sway(tug ? 2 : 7, tug ? 16 : 0), sway(-6), sway(4), sway(-2), sway(0)], 1300);
  }

  private play(frames: Keyframe[], duration: number): void {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.swinging?.cancel();
    // Eased between frames, so the bulb slows at each end of the swing like a pendulum.
    this.swinging = this.rig().nativeElement.animate?.(frames.map((f) => ({ ...f, easing: 'ease-in-out' })), { duration });
  }

  private async toggle(): Promise<void> {
    const next = this.lit() ? 'dark' : 'light';
    const r = this.cord().nativeElement.getBoundingClientRect();
    this.theme.switchFor(next, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    // The bulb follows the time of day; only App Settings keeps one theme for good.
    if (this.settings.settings()?.theme === 'system') return;
    try {
      await this.settings.update({ theme: 'system' });
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
