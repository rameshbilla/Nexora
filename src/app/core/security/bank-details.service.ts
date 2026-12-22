import { Injectable, signal } from '@angular/core';
import { SecureStore } from '../native/secure-storage';

/** What someone needs to send money to this account. */
export interface BankShareDetails {
  holder: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
}

const INDEX_KEY = 'bank.details.index';
const key = (id: string) => `bank.details.${id}`;

/**
 * Full account number, IFSC and branch for sharing ("send me money here"). Kept encrypted on
 * this phone only (Android Keystore via SecureStore); the server keeps just the last 4 digits.
 * Not secret like a PIN, so reading needs no fingerprint.
 */
@Injectable({ providedIn: 'root' })
export class BankDetailsService {
  /** Bumps when details change so screens re-read them. */
  readonly version = signal(0);

  async get(accountId: string): Promise<BankShareDetails | null> {
    try {
      const v = (await SecureStore.get({ key: key(accountId) })).value;
      return v ? (JSON.parse(v) as BankShareDetails) : null;
    } catch {
      return null;
    }
  }

  async save(accountId: string, d: BankShareDetails): Promise<void> {
    await SecureStore.set({ key: key(accountId), value: JSON.stringify(d) });
    const ids = await this.index();
    if (!ids.includes(accountId)) await SecureStore.set({ key: INDEX_KEY, value: JSON.stringify([...ids, accountId]) });
    this.version.update((v) => v + 1);
  }

  async remove(accountId: string): Promise<void> {
    await SecureStore.remove({ key: key(accountId) });
    await SecureStore.set({ key: INDEX_KEY, value: JSON.stringify((await this.index()).filter((x) => x !== accountId)) });
    this.version.update((v) => v + 1);
  }

  /** Sign-out / another account on this phone. */
  async wipe(): Promise<void> {
    for (const id of await this.index()) await SecureStore.remove({ key: key(id) });
    await SecureStore.remove({ key: INDEX_KEY });
    this.version.update((v) => v + 1);
  }

  private async index(): Promise<string[]> {
    try {
      return JSON.parse((await SecureStore.get({ key: INDEX_KEY })).value ?? '[]') as string[];
    } catch {
      return [];
    }
  }
}

/** Indian IFSC: 4 letters, 0, 6 letters/digits (e.g. HDFC0001234). */
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** Text for the share sheet / WhatsApp. */
export function bankShareText(bankName: string, d: BankShareDetails): string {
  return [
    `${bankName} account details`,
    d.holder && `Name: ${d.holder}`,
    `Account number: ${d.accountNumber}`,
    `IFSC: ${d.ifsc}`,
    d.branch && `Branch: ${d.branch}`,
  ]
    .filter(Boolean)
    .join('\n');
}
