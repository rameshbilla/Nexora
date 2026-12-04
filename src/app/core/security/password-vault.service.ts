import { inject, Injectable, signal } from '@angular/core';
import { SecureStore } from '../native/secure-storage';
import { CardVaultService } from './card-vault.service';

/** Listed without unlocking (still encrypted at rest). */
export interface PasswordEntry {
  id: string;
  /** What the login is for: "Gmail", "Income Tax", "GitHub"… */
  title: string;
  /** Login ID / e-mail / phone. */
  username: string;
  updatedAt: string;
}

/** Read only after fingerprint / screen-lock verification. */
export interface PasswordSecret {
  password: string;
  notes: string;
}

export interface PasswordInput {
  title: string;
  username: string;
  password: string;
  notes: string;
}

const INDEX_KEY = 'pw.vault.index';
const secKey = (id: string) => `pw.sec.${id}`;

/**
 * On-device password vault. Entries are encrypted with the Android Keystore (AES-256-GCM,
 * SecureStorePlugin.kt) and are NEVER sent to Nexora's servers, never synced and never
 * passed to the AI service. Reading a password needs BiometricPrompt; the unlock is shared
 * with the card vault (one minute, ends when the app goes to the background). Not backed up:
 * uninstalling the app or signing out deletes them.
 */
@Injectable({ providedIn: 'root' })
export class PasswordVaultService {
  private readonly cards = inject(CardVaultService);
  private readonly _entries = signal<PasswordEntry[]>([]);
  private loaded = false;
  readonly entries = this._entries.asReadonly();

  async load(): Promise<PasswordEntry[]> {
    if (!this.loaded) {
      try {
        this._entries.set(JSON.parse((await SecureStore.get({ key: INDEX_KEY })).value ?? '[]') as PasswordEntry[]);
      } catch {
        this._entries.set([]);
      }
      this.loaded = true;
    }
    return this._entries();
  }

  unlock(reason = 'Show password'): Promise<boolean> {
    return this.cards.unlock(reason);
  }

  async deviceSecure(): Promise<boolean> {
    return this.cards.deviceSecure();
  }

  /** Returns the password after verification, or null if cancelled / missing. */
  async reveal(id: string, reason?: string): Promise<PasswordSecret | null> {
    if (!(await this.unlock(reason))) return null;
    const v = (await SecureStore.get({ key: secKey(id) })).value;
    return v ? (JSON.parse(v) as PasswordSecret) : { password: '', notes: '' };
  }

  /** Every login with its password, after one verification (for the encrypted backup). Null if cancelled. */
  async exportAll(): Promise<PasswordInput[] | null> {
    if (!(await this.unlock('Back up passwords'))) return null;
    const out: PasswordInput[] = [];
    for (const e of await this.load()) {
      const v = (await SecureStore.get({ key: secKey(e.id) })).value;
      const s = v ? (JSON.parse(v) as PasswordSecret) : { password: '', notes: '' };
      out.push({ title: e.title, username: e.username, password: s.password, notes: s.notes });
    }
    return out;
  }

  /** Creates (no id) or updates an entry. Needs a secured phone. Returns the id. */
  async save(input: PasswordInput, id?: string): Promise<string> {
    if (!(await this.deviceSecure())) throw new Error('Set a screen lock or fingerprint on your phone to save passwords.');
    await this.load();
    const entryId = id ?? crypto.randomUUID();
    const entry: PasswordEntry = { id: entryId, title: input.title.trim(), username: input.username.trim(), updatedAt: new Date().toISOString() };
    await SecureStore.set({ key: secKey(entryId), value: JSON.stringify({ password: input.password, notes: input.notes.trim() } satisfies PasswordSecret) });
    const list = this._entries().filter((e) => e.id !== entryId);
    await this.writeIndex([...list, entry]);
    return entryId;
  }

  /** Saves many entries at once (bulk import). */
  async saveMany(inputs: PasswordInput[]): Promise<number> {
    if (!(await this.deviceSecure())) throw new Error('Set a screen lock or fingerprint on your phone to save passwords.');
    await this.load();
    const now = new Date().toISOString();
    const added: PasswordEntry[] = [];
    for (const i of inputs) {
      const id = crypto.randomUUID();
      await SecureStore.set({ key: secKey(id), value: JSON.stringify({ password: i.password, notes: i.notes.trim() } satisfies PasswordSecret) });
      added.push({ id, title: i.title.trim(), username: i.username.trim(), updatedAt: now });
    }
    await this.writeIndex([...this._entries(), ...added]);
    return added.length;
  }

  async remove(id: string): Promise<void> {
    await this.load();
    await SecureStore.remove({ key: secKey(id) });
    await this.writeIndex(this._entries().filter((e) => e.id !== id));
  }

  /** Deletes every saved password (sign-out / account deletion). */
  async wipe(): Promise<void> {
    await this.load();
    for (const e of this._entries()) await SecureStore.remove({ key: secKey(e.id) });
    await SecureStore.remove({ key: INDEX_KEY });
    this._entries.set([]);
  }

  private async writeIndex(list: PasswordEntry[]): Promise<void> {
    list.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    await SecureStore.set({ key: INDEX_KEY, value: JSON.stringify(list) });
    this._entries.set(list);
  }
}

/** Entries whose title or login matches words in a question ("gmail password" → Gmail rows). */
export function matchEntries(question: string, entries: PasswordEntry[]): PasswordEntry[] {
  const stop = /^(my|the|of|for|show|what|whats|is|are|give|me|tell|password|passwords|pwd|login|logins|credentials?|id|ids|username|user|account|accounts|saved|all|and|a|an|to|in)$/;
  const words = question.toLowerCase().replace(/[^a-z0-9@.\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2 && !stop.test(w));
  if (!words.length) return entries;
  // Title matches win: "gmail" should list Gmail rows, not every site that uses a gmail login.
  const byTitle = entries.filter((e) => words.some((w) => e.title.toLowerCase().includes(w)));
  return byTitle.length ? byTitle : entries.filter((e) => words.some((w) => e.username.toLowerCase().includes(w)));
}
