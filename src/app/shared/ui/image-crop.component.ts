import { ChangeDetectionStrategy, Component, computed, ElementRef, input, OnDestroy, OnInit, output, signal, viewChild } from '@angular/core';
import { IonIcon } from '@ionic/angular';

/** Square area of the source image, in its natural pixels. */
export interface CropArea {
  sx: number;
  sy: number;
  side: number;
}

/**
 * Full-screen crop step for a profile photo: drag to move, pinch or use the slider to zoom.
 * The round guide shows what the avatar will look like; the saved picture is the square around it.
 */
@Component({
  selector: 'nx-image-crop',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ov" role="dialog" aria-modal="true" aria-label="Crop photo">
      <header>
        <button type="button" class="hb" (click)="cancel.emit()">Cancel</button>
        <h2>Move and zoom</h2>
        <button type="button" class="hb done" (click)="finish()" [disabled]="!ready()">Done</button>
      </header>

      <div
        #vp
        class="vp"
        [style.width.px]="view()"
        [style.height.px]="view()"
        (pointerdown)="down($event)"
        (pointermove)="move($event)"
        (pointerup)="up($event)"
        (pointercancel)="up($event)"
        (wheel)="wheel($event)"
      >
        @if (url(); as u) {
          <img
            [src]="u"
            alt=""
            draggable="false"
            (load)="loaded($event)"
            [style.width.px]="natW() * scale()"
            [style.height.px]="natH() * scale()"
            [style.transform]="'translate(' + x() + 'px,' + y() + 'px)'"
          />
        }
        <span class="ring" aria-hidden="true"></span>
      </div>

      <div class="zoom">
        <ion-icon name="remove" aria-hidden="true"></ion-icon>
        <input type="range" min="1" max="4" step="0.01" [value]="zoom()" (input)="setZoom(+$any($event.target).value)" aria-label="Zoom" />
        <ion-icon name="add" aria-hidden="true"></ion-icon>
      </div>
      <p class="hint">Drag the photo to position your face inside the circle.</p>
    </div>
  `,
  styles: `
    .ov { position: fixed; inset: 0; z-index: 1000; background: #0d0b16; color: #fff; display: flex; flex-direction: column; align-items: center; gap: 22px; padding: calc(12px + env(safe-area-inset-top, 0px)) 16px calc(20px + env(safe-area-inset-bottom, 0px)); }
    header { width: 100%; display: flex; align-items: center; justify-content: space-between; }
    h2 { margin: 0; font-family: var(--nx-font-display); font-size: 17px; font-weight: 600; }
    .hb { background: none; border: 0; color: #fff; font: 500 15px var(--nx-font-body); padding: 8px 4px; cursor: pointer; }
    .hb.done { color: #b9a9ff; font-weight: 700; }
    .hb:disabled { opacity: 0.4; }
    .vp { position: relative; overflow: hidden; touch-action: none; border-radius: 12px; background: #000; margin-top: auto; cursor: grab; user-select: none; }
    .vp img { position: absolute; left: 0; top: 0; max-width: none; transform-origin: 0 0; pointer-events: none; }
    .ring { position: absolute; inset: 0; border-radius: 50%; box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.55); border: 2px solid rgba(255, 255, 255, 0.9); pointer-events: none; }
    .zoom { display: flex; align-items: center; gap: 12px; width: min(100%, 340px); font-size: 20px; }
    .zoom input { flex: 1; accent-color: #9b86ff; }
    .hint { margin: 0 0 auto; font-size: 13px; opacity: 0.7; text-align: center; }
  `,
})
export class ImageCropComponent implements OnInit, OnDestroy {
  readonly file = input.required<File>();
  readonly done = output<CropArea>();
  readonly cancel = output<void>();

  private readonly vp = viewChild<ElementRef<HTMLElement>>('vp');
  readonly url = signal<string | null>(null);
  readonly view = signal(Math.max(200, Math.min(340, (typeof window !== 'undefined' ? window.innerWidth : 360) - 40)));
  readonly natW = signal(0);
  readonly natH = signal(0);
  readonly zoom = signal(1);
  readonly x = signal(0);
  readonly y = signal(0);
  readonly ready = computed(() => this.natW() > 0);
  /** Displayed pixels per image pixel: at zoom 1 the image just covers the square. */
  readonly scale = computed(() => (this.ready() ? (this.view() / Math.min(this.natW(), this.natH())) * this.zoom() : 1));

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinchStart: { dist: number; zoom: number } | null = null;

  ngOnInit(): void {
    this.url.set(URL.createObjectURL(this.file()));
  }

  ngOnDestroy(): void {
    const u = this.url();
    if (u) URL.revokeObjectURL(u);
  }

  loaded(ev: Event): void {
    const img = ev.target as HTMLImageElement;
    this.natW.set(img.naturalWidth);
    this.natH.set(img.naturalHeight);
    // Start centred.
    const s = this.scale();
    this.x.set((this.view() - img.naturalWidth * s) / 2);
    this.y.set((this.view() - img.naturalHeight * s) / 2);
  }

  setZoom(z: number, cx = this.view() / 2, cy = this.view() / 2): void {
    const next = Math.min(4, Math.max(1, z));
    const before = this.scale();
    this.zoom.set(next);
    const after = this.scale();
    // Keep the point under the fingers (or the centre) where it is.
    this.x.set(cx - ((cx - this.x()) * after) / before);
    this.y.set(cy - ((cy - this.y()) * after) / before);
    this.clamp();
  }

  down(ev: PointerEvent): void {
    (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId);
    this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this.pointers.size === 2) this.pinchStart = { dist: this.distance(), zoom: this.zoom() };
  }

  move(ev: PointerEvent): void {
    const prev = this.pointers.get(ev.pointerId);
    if (!prev) return;
    const cur = { x: ev.clientX, y: ev.clientY };
    this.pointers.set(ev.pointerId, cur);
    if (this.pointers.size >= 2 && this.pinchStart) {
      const [a, b] = [...this.pointers.values()];
      const rect = this.vp()?.nativeElement.getBoundingClientRect();
      const cx = (a.x + b.x) / 2 - (rect?.left ?? 0);
      const cy = (a.y + b.y) / 2 - (rect?.top ?? 0);
      this.setZoom(this.pinchStart.zoom * (this.distance() / this.pinchStart.dist), cx, cy);
      return;
    }
    this.x.update((v) => v + cur.x - prev.x);
    this.y.update((v) => v + cur.y - prev.y);
    this.clamp();
  }

  up(ev: PointerEvent): void {
    this.pointers.delete(ev.pointerId);
    if (this.pointers.size < 2) this.pinchStart = null;
  }

  wheel(ev: WheelEvent): void {
    ev.preventDefault();
    const rect = this.vp()?.nativeElement.getBoundingClientRect();
    this.setZoom(this.zoom() * (ev.deltaY < 0 ? 1.08 : 1 / 1.08), ev.clientX - (rect?.left ?? 0), ev.clientY - (rect?.top ?? 0));
  }

  finish(): void {
    if (!this.ready()) return;
    const s = this.scale();
    const side = Math.min(this.view() / s, this.natW(), this.natH());
    const sx = Math.min(Math.max(0, -this.x() / s), this.natW() - side);
    const sy = Math.min(Math.max(0, -this.y() / s), this.natH() - side);
    this.done.emit({ sx, sy, side });
  }

  /** The image must always cover the whole square. */
  private clamp(): void {
    const s = this.scale();
    const v = this.view();
    this.x.set(Math.min(0, Math.max(v - this.natW() * s, this.x())));
    this.y.set(Math.min(0, Math.max(v - this.natH() * s, this.y())));
  }

  private distance(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) || 1 : 1;
  }
}
