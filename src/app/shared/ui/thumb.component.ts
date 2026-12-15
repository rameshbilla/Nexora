import { ChangeDetectionStrategy, Component, computed, inject, Injectable, input, signal } from '@angular/core';
import { DataGateway, StorageBucket } from '../../core/data/data-gateway';
import { StoredDocument } from '../models/domain';

const SIZE = 112; // px: a 44px tile at up to ~2.5x screen density
const RETRY_MS = 60_000;

/** Where an image lives: a stored document, or a file in a storage bucket (trip receipts). */
export type ThumbSource = { doc: StoredDocument } | { bucket: StorageBucket; path: string; mime?: string | null; key?: string };

/**
 * Small square thumbnails of private images, made once per image and kept in memory for this
 * session only (nothing is written to the phone's storage). Shared by every list in the app.
 */
@Injectable({ providedIn: 'root' })
export class ThumbsService {
  private readonly gateway = inject(DataGateway);
  private readonly cache = signal<ReadonlyMap<string, string>>(new Map());
  private readonly failedAt = new Map<string, number>();
  private readonly pending = new Set<string>();

  /** The thumbnail (data URL) once ready; null while loading, for non-images, or when it cannot be loaded. */
  thumb(src: ThumbSource | null | undefined): string | null {
    if (!src) return null;
    const { key, mime, bucket, path } = 'doc' in src ? { key: src.doc.id, mime: src.doc.mime_type, bucket: src.doc.bucket, path: src.doc.storage_path } : { key: src.key ?? `${src.bucket}/${src.path}`, mime: src.mime ?? null, bucket: src.bucket, path: src.path };
    if (mime ? !mime.startsWith('image/') : !/\.(jpe?g|png|webp|gif|heic)$/i.test(path)) return null;
    const hit = this.cache().get(key);
    if (hit) return hit;
    const failed = this.failedAt.get(key);
    if (!this.pending.has(key) && (!failed || Date.now() - failed > RETRY_MS)) {
      this.pending.add(key);
      queueMicrotask(() => void this.make(key, bucket, path));
    }
    return null;
  }

  private async make(key: string, bucket: StorageBucket, path: string): Promise<void> {
    try {
      const small = await shrink(await this.gateway.signedUrl(bucket, path));
      this.failedAt.delete(key);
      this.cache.update((m) => new Map(m).set(key, small));
    } catch {
      this.failedAt.set(key, Date.now());
    } finally {
      this.pending.delete(key);
    }
  }
}

/** First image among attached files (earliest attached first); null when there is none. */
export function firstImage<T extends { doc: StoredDocument; at?: string | null }>(files: readonly T[]): StoredDocument | null {
  const images = files.filter((f) => f.doc?.mime_type?.startsWith('image/'));
  images.sort((a, b) => (a.at ?? a.doc.created_at).localeCompare(b.at ?? b.doc.created_at));
  return images[0]?.doc ?? null;
}

/**
 * Loads the image as an <img> (allowed by the app's security policy for private storage links),
 * centre-crops it to a square and scales it down to a small JPEG data URL.
 */
async function shrink(url: string): Promise<string> {
  const img = new Image();
  if (!url.startsWith('blob:') && !url.startsWith('data:')) img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error('empty image');
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(SIZE, side);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

/**
 * Shows a record's first image as its tile, or the tile placed inside it (the usual icon)
 * when there is no image or it cannot be loaded:
 * `<nx-thumb [src]="{ doc }"><span class="nx-tile green">…</span></nx-thumb>`
 */
@Component({
  selector: 'nx-thumb',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (url(); as u) {
      <span class="nx-tile photo" [class]="tileClass()"><img [src]="u" alt="" /></span>
    } @else {
      <ng-content />
    }
  `,
  styles: `
    :host { display: contents; }
    .photo { padding: 0; overflow: hidden; background: var(--nx-surface-2); flex: none; }
    .photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
  `,
})
export class ThumbComponent {
  private readonly thumbs = inject(ThumbsService);
  readonly src = input<ThumbSource | null | undefined>(null);
  /** Extra classes for the photo tile (e.g. a larger tile size used by the page). */
  readonly tileClass = input('');
  readonly url = computed(() => this.thumbs.thumb(this.src()));
}
