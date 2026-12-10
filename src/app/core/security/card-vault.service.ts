import { Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Biometric } from '../native/biometric';
import { isNative } from '../native/platform';
import { SecureStore } from '../native/secure-storage';

/** Shown on the card front without unlocking. */
export interface CardPublic {
  holder: string;
  /** "MM/YY" */
  expiry: string;
  network: string;
  /** Debit cards: the bank account number the card spends from (kept on this phone; only its last 4 go to the server). */
  accountNumber?: string;
}

/** Never leaves the phone. Read only after fingerprint / screen-lock verification. */
export interface CardSecrets {
  number: string;
  cvv: string;
  pin: string;
  mobilePin: string;
}

const INDEX_KEY = 'card.vault.index';
const pubKey = (id: string) => `card.pub.${id}`;
const secKey = (id: string) => `card.sec.${id}`;
/** How long one verification keeps secrets readable. */
const UNLOCK_MS = 60_000;

/**
 * On-device card vault (like a password manager). Card number, CVV, card PIN and mobile PIN
 * are encrypted with the Android Keystore (AES-256-GCM, see SecureStorePlugin.kt) and are
 * NEVER sent to Nexora's servers: storing CVVs or PINs on a server is unsafe and not allowed
 * under PCI DSS. Reading them requires BiometricPrompt (fingerprint / face / screen lock) and
 * the unlock lasts one minute or until the app goes to the background. Not backed up: on a
 * new phone or reinstall the details must be entered again.
 */
@Injectable({ providedIn: 'root' })
export class CardVaultService {
  private unlockedUntil = 0;
  /** Bumps when vault contents change so screens can re-read public details. */
  readonly version = signal(0);

  constructor() {
    if (isNative()) void App.addListener('pause', () => this.lock());
  }

  lock(): void {
    this.unlockedUntil = 0;
  }

  isUnlocked(): boolean {
    return Date.now() < this.unlockedUntil;
  }

  /** Whether the phone has a fingerprint or screen lock: without one the vault refuses secrets. */
  async deviceSecure(): Promise<boolean> {
    if (!isNative()) return true; // browser development only
    const a = await Biometric.isAvailable();
    return a.available;
  }

  /** Asks for fingerprint / screen lock unless verified in the last minute. */
  async unlock(reason = 'Show card details'): Promise<boolean> {
    if (this.isUnlocked()) return true;
    if (!(await this.deviceSecure())) return false;
    const r = await Biometric.authenticate({ title: reason, subtitle: 'Use your fingerprint or screen lock', allowDeviceCredential: true });
    if (r.success) this.unlockedUntil = Date.now() + UNLOCK_MS;
    return r.success;
  }

  async getPublic(cardId: string): Promise<CardPublic | null> {
    const v = (await SecureStore.get({ key: pubKey(cardId) })).value;
    return v ? (JSON.parse(v) as CardPublic) : null;
  }

  /** Returns the secrets after verification, or null if the user cancels / none are saved. */
  async getSecrets(cardId: string, reason?: string): Promise<CardSecrets | null> {
    if (!(await this.unlock(reason))) return null;
    const v = (await SecureStore.get({ key: secKey(cardId) })).value;
    return v ? (JSON.parse(v) as CardSecrets) : null;
  }

  async hasSecrets(cardId: string): Promise<boolean> {
    return !!(await SecureStore.get({ key: secKey(cardId) })).value;
  }

  /** Saves public details and (when given) secrets. Secrets require a secured phone. */
  async save(cardId: string, pub: CardPublic, secrets: CardSecrets | null): Promise<void> {
    await SecureStore.set({ key: pubKey(cardId), value: JSON.stringify(pub) });
    if (secrets) {
      if (!(await this.deviceSecure())) throw new Error('Set a screen lock or fingerprint on your phone to save the card number, CVV and PINs.');
      await SecureStore.set({ key: secKey(cardId), value: JSON.stringify(secrets) });
    }
    await this.addToIndex(cardId);
    this.version.update((v) => v + 1);
  }

  async remove(cardId: string): Promise<void> {
    await SecureStore.remove({ key: pubKey(cardId) });
    await SecureStore.remove({ key: secKey(cardId) });
    const ids = (await this.index()).filter((x) => x !== cardId);
    await SecureStore.set({ key: INDEX_KEY, value: JSON.stringify(ids) });
    this.version.update((v) => v + 1);
  }

  /**
   * Every saved card's details (and secrets), after one verification, for the encrypted backup.
   * Null if verification is cancelled.
   */
  async exportAll(): Promise<Array<{ cardId: string; pub: CardPublic; secrets: CardSecrets | null }> | null> {
    const ids = await this.index();
    if (!ids.length) return [];
    if (!(await this.unlock('Back up card details'))) return null;
    const out: Array<{ cardId: string; pub: CardPublic; secrets: CardSecrets | null }> = [];
    for (const id of ids) {
      const pub = await this.getPublic(id);
      if (!pub) continue;
      const sec = (await SecureStore.get({ key: secKey(id) })).value;
      out.push({ cardId: id, pub, secrets: sec ? (JSON.parse(sec) as CardSecrets) : null });
    }
    return out;
  }

  /** Card ids that have details saved on this phone. */
  savedIds(): Promise<string[]> {
    return this.index();
  }

  /** Wipes every saved card (sign-out / account deletion). */
  async wipe(): Promise<void> {
    for (const id of await this.index()) {
      await SecureStore.remove({ key: pubKey(id) });
      await SecureStore.remove({ key: secKey(id) });
    }
    await SecureStore.remove({ key: INDEX_KEY });
    this.lock();
    this.version.update((v) => v + 1);
  }

  private async index(): Promise<string[]> {
    try {
      return JSON.parse((await SecureStore.get({ key: INDEX_KEY })).value ?? '[]') as string[];
    } catch {
      return [];
    }
  }

  private async addToIndex(id: string): Promise<void> {
    const ids = await this.index();
    if (!ids.includes(id)) await SecureStore.set({ key: INDEX_KEY, value: JSON.stringify([...ids, id]) });
  }
}

// ---- card number helpers ------------------------------------------------------------------------

/** Digits only. */
export const cardDigits = (v: string) => v.replace(/\D/g, '');

/** "4111 1111 1111 1111" (Amex: 4-6-5). */
export function formatCardNumber(v: string): string {
  const d = cardDigits(v);
  if (/^3[47]/.test(d)) return [d.slice(0, 4), d.slice(4, 10), d.slice(10, 15)].filter(Boolean).join(' ');
  return d.replace(/(.{4})/g, '$1 ').trim();
}

/** Luhn checksum: catches mistyped card numbers. */
export function luhnValid(v: string): boolean {
  const d = cardDigits(v);
  if (d.length < 12 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export function detectNetwork(v: string): string {
  const d = cardDigits(v);
  if (/^4/.test(d)) return 'Visa';
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(d)) return 'Mastercard';
  if (/^3[47]/.test(d)) return 'Amex';
  if (/^(60|65|81|82|508|353|356)/.test(d)) return 'RuPay';
  if (/^3(0[0-5]|[689])/.test(d)) return 'Diners';
  return '';
}

/** "MM/YY" valid and not in the past. */
export function expiryValid(v: string, today = new Date()): boolean {
  const m = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(v.trim());
  if (!m) return false;
  const end = new Date(2000 + Number(m[2]), Number(m[1]), 0, 23, 59, 59);
  return end >= new Date(today.getFullYear(), today.getMonth(), 1);
}

/** Copies text and clears the clipboard 30 s later (best effort). */
export async function copySensitive(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  setTimeout(() => {
    void navigator.clipboard
      .readText()
      .then((cur) => (cur === text ? navigator.clipboard.writeText('') : undefined))
      .catch(() => navigator.clipboard.writeText('').catch(() => undefined));
  }, 30_000);
}
