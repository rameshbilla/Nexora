import { inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { DocRef, docRefAvailable } from '../../core/native/doc-ref';
import { SecureStore } from '../../core/native/secure-storage';

const DEVICE_KEY = 'pvault.device';
const refsKey = (uid: string) => `pvault.refs.${uid}`;

/**
 * Phone-only part of the Personal Vault: the Android content URI of each device source, kept in
 * Keystore-encrypted storage on this phone and never sent to the server. Keyed by the source
 * row's id and the signed-in user, so another account on the same phone sees none of them.
 */
@Injectable({ providedIn: 'root' })
export class VaultRefsService {
  private readonly auth = inject(AuthService);
  private readonly refs = signal<Readonly<Record<string, string>>>({});
  private loadedFor: string | null = null;
  private device: { id: string; label: string } | null = null;

  /** Random id for this install (not a hardware id). Lets other devices say "on your Pixel 8". */
  async deviceInfo(): Promise<{ id: string; label: string }> {
    if (this.device) return this.device;
    let id = (await SecureStore.get({ key: DEVICE_KEY })).value;
    if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) {
      id = crypto.randomUUID();
      await SecureStore.set({ key: DEVICE_KEY, value: id });
    }
    const label = docRefAvailable() ? (await DocRef.device().catch(() => ({ label: 'This phone' }))).label : 'This browser';
    this.device = { id, label: label || 'This phone' };
    return this.device;
  }

  deviceIdSync(): string | null {
    return this.device?.id ?? null;
  }

  async load(): Promise<void> {
    const uid = this.auth.userId();
    if (!uid || this.loadedFor === uid) return;
    try {
      const raw = (await SecureStore.get({ key: refsKey(uid) })).value;
      const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      // Only content:// references are ever kept.
      this.refs.set(Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string' && v.startsWith('content://'))));
    } catch {
      this.refs.set({});
    }
    this.loadedFor = uid;
    await this.deviceInfo();
  }

  has(sourceId: string): boolean {
    return !!this.refs()[sourceId];
  }

  get(sourceId: string): string | null {
    return this.refs()[sourceId] ?? null;
  }

  async set(sourceId: string, uri: string): Promise<void> {
    if (!uri.startsWith('content://')) throw new Error('Not a phone document reference.');
    await this.save({ ...this.refs(), [sourceId]: uri });
  }

  /**
   * Forgets a reference. The persisted Android permission is given back only when no other
   * source still points at the same file. The file itself is never touched.
   */
  async remove(sourceId: string): Promise<void> {
    const uri = this.refs()[sourceId];
    if (!uri) return;
    const { [sourceId]: _, ...rest } = this.refs();
    await this.save(rest);
    if (!Object.values(rest).includes(uri) && docRefAvailable()) await DocRef.release({ uri }).catch(() => undefined);
  }

  private async save(next: Record<string, string>): Promise<void> {
    const uid = this.auth.userId();
    if (!uid) throw new Error('Please sign in again.');
    this.refs.set(next);
    await SecureStore.set({ key: refsKey(uid), value: JSON.stringify(next) });
  }
}
