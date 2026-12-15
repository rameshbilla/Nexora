import { effect, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway } from '../../core/data/data-gateway';
import type { CropArea } from '../../shared/ui/image-crop.component';

const CACHE_KEY = 'nx.profilePhoto';
/** Saved photos are square and small: enough for an 80 px avatar on a 3x screen. */
const SIZE = 320;
const MAX_INPUT_BYTES = 15 * 1024 * 1024;

interface Cached {
  path: string;
  dataUrl: string;
}

/**
 * The user's profile photo. The file lives in the private `profile-images` bucket
 * (`{user_id}/{uuid}.jpg`, path saved on the profile); signed URLs last 60 seconds, so the
 * picture is kept on the phone as a small data URL and shown offline and without flicker.
 */
@Injectable({ providedIn: 'root' })
export class ProfilePhotoService {
  private readonly auth = inject(AuthService);
  private readonly gateway = inject(DataGateway);
  private readonly _url = signal<string | null>(readCache()?.dataUrl ?? null);
  /** Data URL of the photo, or null to show initials. */
  readonly url = this._url.asReadonly();
  readonly busy = signal(false);

  constructor() {
    // Signed in on another phone, or the photo changed elsewhere: fetch it once.
    effect(() => {
      const profile = this.auth.profile();
      // Signed out: the next person on this phone must not see this photo.
      if (this.auth.status() === 'signed_out') {
        writeCache(null);
        this._url.set(null);
        return;
      }
      if (profile === null) return;
      void this.sync(profile.avatar_path);
    });
  }

  /** Crops the picked image (the chosen area, else the centre square), shrinks it, uploads it and saves it on the profile. */
  async set(file: File, crop?: CropArea): Promise<void> {
    const userId = this.auth.userId();
    if (!userId) throw new Error('Sign in to add a photo.');
    if (!file.type.startsWith('image/')) throw new Error('Pick an image file (JPG, PNG or WebP).');
    if (file.size > MAX_INPUT_BYTES)
      throw new Error('That image is too large. Pick one under 15 MB.');
    this.busy.set(true);
    try {
      const blob = await squareJpeg(file, SIZE, crop);
      const old = this.auth.profile()?.avatar_path ?? null;
      const path = `${userId}/${crypto.randomUUID()}.jpg`;
      await this.gateway.upload('profile-images', path, blob, 'image/jpeg');
      await this.auth.updateProfile({ avatar_path: path });
      const dataUrl = await toDataUrl(blob);
      writeCache({ path, dataUrl });
      this._url.set(dataUrl);
      // Files are immutable (no UPDATE policy): the old one is deleted, best effort.
      if (old && old !== path)
        await this.gateway.removeFile('profile-images', old).catch(() => undefined);
    } finally {
      this.busy.set(false);
    }
  }

  /** Removes the photo; the avatar goes back to initials. */
  async remove(): Promise<void> {
    const old = this.auth.profile()?.avatar_path ?? null;
    this.busy.set(true);
    try {
      await this.auth.updateProfile({ avatar_path: null });
      writeCache(null);
      this._url.set(null);
      if (old) await this.gateway.removeFile('profile-images', old).catch(() => undefined);
    } finally {
      this.busy.set(false);
    }
  }

  private async sync(path: string | null): Promise<void> {
    if (!path) {
      writeCache(null);
      this._url.set(null);
      return;
    }
    const cached = readCache();
    if (cached?.path === path) {
      if (this._url() !== cached.dataUrl) this._url.set(cached.dataUrl);
      return;
    }
    try {
      const signed = await this.gateway.signedUrl('profile-images', path);
      const res = await fetch(signed);
      if (!res.ok) return;
      const dataUrl = await toDataUrl(await res.blob());
      writeCache({ path, dataUrl });
      this._url.set(dataUrl);
    } catch {
      /* offline: keep showing what we have */
    }
  }
}

function readCache(): Cached | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Cached) : null;
  } catch {
    return null;
  }
}

function writeCache(value: Cached | null): void {
  try {
    if (value) localStorage.setItem(CACHE_KEY, JSON.stringify(value));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    /* storage full or blocked: the photo still shows this session */
  }
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Crops the image to `crop` (default: the centre square), scales it to `size` px and encodes it as JPEG. */
async function squareJpeg(file: File, size: number, crop?: CropArea): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('This image could not be opened.'));
      i.src = url;
    });
    const side = crop ? Math.min(crop.side, img.naturalWidth, img.naturalHeight) : Math.min(img.naturalWidth, img.naturalHeight);
    const sx = crop ? Math.min(Math.max(0, crop.sx), img.naturalWidth - side) : (img.naturalWidth - side) / 2;
    const sy = crop ? Math.min(Math.max(0, crop.sy), img.naturalHeight - side) : (img.naturalHeight - side) / 2;
    const out = Math.min(size, side);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This image could not be processed.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out, out);
    ctx.drawImage(
      img,
      sx,
      sy,
      side,
      side,
      0,
      0,
      out,
      out,
    );
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('This image could not be processed.'))),
        'image/jpeg',
        0.85,
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
