import { inject, Injectable, signal } from '@angular/core';
import { DataError } from '../../core/data/data-gateway';
import { SecureStore } from '../../core/native/secure-storage';
import { DeviceSms, SMS_SOURCE } from '../../core/native/sms-inbox';
import { DataStore } from '../../core/state/data-store';
import { parseBankAlert } from '../../shared/domain/bank-alert-parser';
import { extractOtp, isOtpExpired, looksLikeOtp, otpExpiry } from '../../shared/domain/otp';
import { FinanceService } from '../finance/finance.service';

const LAST_IMPORT_KEY = 'sms.lastImport';
const FIRST_IMPORT_DAYS = 90;

export type SmsPermission = 'granted' | 'denied' | 'prompt' | 'unavailable';

export interface SmsImportResult {
  scanned: number;
  messages: number;
  transactions: number;
  otps: number;
}

/**
 * Imports bank SMS from the phone (smsEnabled build only). Everything is parsed ON THE
 * DEVICE with rules; raw SMS are never sent to AI. Stored per message: sender, a short
 * preview (OTP digits masked) and the parsed transaction. OTP codes go to the 48-hour
 * OTP Manager only. Re-running is safe: message ids and transaction dedupe keys are unique.
 */
@Injectable({ providedIn: 'root' })
export class SmsImportService {
  private readonly store = inject(DataStore);
  private readonly finance = inject(FinanceService);
  private readonly source = inject(SMS_SOURCE);
  readonly running = signal(false);

  available(): boolean {
    return this.source.available();
  }

  async permission(): Promise<SmsPermission> {
    if (!this.available()) return 'unavailable';
    const s = (await this.source.plugin.checkPermissions()).sms;
    return s === 'granted' ? 'granted' : s === 'denied' ? 'denied' : 'prompt';
  }

  async request(): Promise<SmsPermission> {
    if (!this.available()) return 'unavailable';
    const s = (await this.source.plugin.requestPermissions()).sms;
    return s === 'granted' ? 'granted' : s === 'denied' ? 'denied' : 'prompt';
  }

  /** Imports bank SMS received since the last import (first run: last 90 days). */
  async importNew(): Promise<SmsImportResult> {
    const result: SmsImportResult = { scanned: 0, messages: 0, transactions: 0, otps: 0 };
    if (this.running() || (await this.permission()) !== 'granted') return result;
    this.running.set(true);
    try {
      await this.finance.load();
      const last = Number((await SecureStore.get({ key: LAST_IMPORT_KEY })).value ?? 0);
      const sinceMs = last || Date.now() - FIRST_IMPORT_DAYS * 86_400_000;
      const { messages } = await this.source.plugin.readBankMessages({ sinceMs, limit: 500 });
      result.scanned = messages.length;

      for (const sms of [...messages].sort((a, b) => a.receivedAt - b.receivedAt)) {
        await this.importOne(sms, result);
      }
      await SecureStore.set({ key: LAST_IMPORT_KEY, value: String(Date.now()) });
      await Promise.all([this.store.messages.load(true), this.store.otpCodes.load(true), this.store.transactions.load(true)]);
      return result;
    } finally {
      this.running.set(false);
    }
  }

  private async importOne(sms: DeviceSms, result: SmsImportResult): Promise<void> {
    const receivedAt = new Date(sms.receivedAt);
    const isOtp = looksLikeOtp(sms.body);
    const parsed = isOtp ? null : parseBankAlert(sms.body);
    const preview = (isOtp ? sms.body.replace(/\b\d{4,8}\b/g, '••••') : sms.body).replace(/\s+/g, ' ').slice(0, 500);

    let messageId: string;
    try {
      const msg = await this.store.messages.add({
        connected_account_id: null,
        channel: 'sms',
        external_id: `sms:${sms.id}`,
        sender: senderName(sms.sender),
        subject: isOtp ? 'One-time password' : parsed ? `${parsed.direction === 'credit' ? 'Credit' : 'Debit'} alert` : preview.slice(0, 60),
        snippet: preview,
        received_at: receivedAt.toISOString(),
        category: isOtp ? 'otp' : parsed ? 'banking' : 'uncategorized',
        category_source: 'rule',
        confidence: null,
        is_important: false,
        is_read: false,
        is_archived: false,
      });
      messageId = msg.id;
      result.messages++;
    } catch (e) {
      if (e instanceof DataError && e.code === 'conflict') return; // already imported
      throw e;
    }

    if (isOtp) {
      const code = extractOtp(sms.body);
      const expires = otpExpiry(receivedAt).toISOString();
      if (code && !isOtpExpired(expires)) {
        await this.store.otpCodes.add({ message_id: messageId, channel: 'sms', sender: senderName(sms.sender), code, received_at: receivedAt.toISOString(), expires_at: expires });
        result.otps++;
      }
      return;
    }

    if (parsed) {
      try {
        await this.finance.saveParsed(parsed, { source: 'sms', messageId });
        result.transactions++;
      } catch (e) {
        if (!(e instanceof DataError && e.code === 'conflict')) throw e; // same alert also came by email
      }
    }
  }
}

/** "VM-HDFCBK" → "HDFCBK" (the bank part of an Indian SMS sender id). */
export function senderName(address: string): string {
  const parts = address.toUpperCase().split('-');
  return parts.length >= 2 ? parts[1] : address;
}
