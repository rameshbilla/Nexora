import { Injectable, signal } from '@angular/core';
import { SecureStore } from '../../core/native/secure-storage';
import { normalizeRef } from '../../shared/domain/utility-bill';
import { Bill } from '../../shared/models/domain';

const NUMBERS_KEY = 'bills.consumerNumbers';

type BillerRef = Pick<Bill, 'bill_type' | 'provider' | 'consumer_ref_last4'>;

/** Identifies one biller account across its monthly bill rows. */
export function seriesKey(b: BillerRef): string {
  return `${b.bill_type}|${b.provider.trim().toLowerCase()}|${b.consumer_ref_last4 ?? ''}`;
}

/**
 * Full consumer / service / account numbers of the user's billers, kept ON THIS PHONE only
 * (secure storage). The server stores just the last 4 digits on each bill.
 */
@Injectable({ providedIn: 'root' })
export class ConsumerNumbersService {
  private readonly map = signal<Record<string, string>>({});
  private loaded: Promise<void> | null = null;

  load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        this.map.set(JSON.parse((await SecureStore.get({ key: NUMBERS_KEY })).value ?? '{}') as Record<string, string>);
      } catch {
        this.map.set({});
      }
    })();
    return this.loaded;
  }

  /** The saved number (after `load()`), or null. */
  get(b: BillerRef): string | null {
    return this.map()[seriesKey(b)] ?? null;
  }

  all(): Record<string, string> {
    return this.map();
  }

  async set(b: BillerRef, number: string | null): Promise<void> {
    await this.load();
    const next = { ...this.map() };
    const key = seriesKey(b);
    if (number && normalizeRef(number)) next[key] = number.trim();
    else delete next[key];
    this.map.set(next);
    await SecureStore.set({ key: NUMBERS_KEY, value: JSON.stringify(next) });
  }
}
