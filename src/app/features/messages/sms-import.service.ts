import { inject, Injectable, signal } from '@angular/core';
import { DataError } from '../../core/data/data-gateway';
import { SecureStore } from '../../core/native/secure-storage';
import { DeviceSms, SMS_SOURCE } from '../../core/native/sms-inbox';
import { DataStore } from '../../core/state/data-store';
import { parseBankAlert } from '../../shared/domain/bank-alert-parser';
import { extractOtp, isOtpExpired, looksLikeOtp, otpExpiry } from '../../shared/domain/otp';
import { parseCardPayment, parseCardStatement } from '../../shared/domain/card-statement';
import { CardBillsService } from '../bills/card-bills.service';
import { FinanceService } from '../finance/finance.service';

const LAST_IMPORT_KEY = 'sms.lastImport';
const FIRST_IMPORT_DAYS = 90;
const READER_VERSION_KEY = 'sms.reader.version';
/** Bump when the native reader starts accepting messages it used to skip. */
const READER_VERSION = '2';

export type SmsPermission = 'granted' | 'denied' | 'prompt' | 'unavailable';

export interface SmsImportResult {
  scanned: number;
  messages: number;
  transactions: number;
  otps: number;
  /** OTPs imported in this run (newest last), so the app can tell the user right away. */
  newOtps: { sender: string; code: string }[];
  /** Credit card statements / payments turned into bills or bill payments. */
  cardBills?: number;
}

/** Re-read a short overlap each time so an SMS that lands during a read is never missed. */
const OVERLAP_MS = 5 * 60_000;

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
  private readonly cardBills = inject(CardBillsService);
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
    const result: SmsImportResult = { scanned: 0, messages: 0, transactions: 0, otps: 0, newOtps: [] };
    if (this.running() || (await this.permission()) !== 'granted') return result;
    this.running.set(true);
    try {
      await Promise.all([this.finance.load(), this.store.messages.load()]);
      let last = Number((await SecureStore.get({ key: LAST_IMPORT_KEY })).value ?? 0);
      // The SMS reader now also accepts senders without the "AX-" prefix (e.g. "SBICRD"): read
      // the last 90 days once more so card statements it used to skip are picked up.
      const rescan = (await SecureStore.get({ key: READER_VERSION_KEY }).catch(() => ({ value: null }))).value !== READER_VERSION;
      if (rescan) last = 0;
      const startedAt = Date.now();
      const sinceMs = last ? last - OVERLAP_MS : startedAt - FIRST_IMPORT_DAYS * 86_400_000;
      const { messages } = await this.source.plugin.readBankMessages({ sinceMs, limit: 500 });
      result.scanned = messages.length;

      // Skip what is already saved, so frequent checks cost nothing when there is nothing new.
      const known = new Set(this.store.messages.items().map((m) => m.external_id));
      for (const sms of [...messages].sort((a, b) => a.receivedAt - b.receivedAt)) {
        if (known.has(`sms:${sms.id}`)) continue;
        await this.importOne(sms, result);
      }
      await SecureStore.set({ key: LAST_IMPORT_KEY, value: String(startedAt) });
      if (rescan) await SecureStore.set({ key: READER_VERSION_KEY, value: READER_VERSION }).catch(() => undefined);
      if (result.messages > 0) await Promise.all([this.store.otpCodes.load(true), this.store.transactions.load(true)]);
      return result;
    } finally {
      this.running.set(false);
    }
  }

  private async importOne(sms: DeviceSms, result: SmsImportResult): Promise<void> {
    const receivedAt = new Date(sms.receivedAt);
    const isOtp = looksLikeOtp(sms.body);
    // Credit card statements ("Total due… due date…") are bills, never income / expenses, even when
    // they also mention spends. Checked first so they are not read as a transaction.
    const statement = isOtp ? null : parseCardStatement(sms.body, receivedAt, sms.sender);
    const parsed = isOtp || statement ? null : parseBankAlert(sms.body, receivedAt);
    const card = statement ? 'Card statement' : isOtp || parsed ? null : parseCardPayment(sms.body, sms.sender) ? 'Card payment received' : null;
    const preview = (isOtp ? sms.body.replace(/\b\d{4,8}\b/g, '••••') : sms.body).replace(/\s+/g, ' ').slice(0, 500);

    let messageId: string;
    try {
      const msg = await this.store.messages.add({
        connected_account_id: null,
        channel: 'sms',
        external_id: `sms:${sms.id}`,
        sender: senderName(sms.sender),
        subject: isOtp ? 'One-time password' : parsed ? `${parsed.direction === 'credit' ? 'Credit' : 'Debit'} alert` : (card ?? preview.slice(0, 60)),
        snippet: preview,
        received_at: receivedAt.toISOString(),
        category: isOtp ? 'otp' : parsed || card ? 'banking' : 'uncategorized',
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
        result.newOtps.push({ sender: senderName(sms.sender), code });
      }
      return;
    }

    if (card) {
      if (await this.cardBills.fromMessage(sms.body, receivedAt, sms.sender, messageId).catch(() => null)) result.cardBills = (result.cardBills ?? 0) + 1;
      return;
    }

    if (parsed) {
      try {
        await this.finance.saveParsed(parsed, { source: 'sms', messageId, receivedAt: receivedAt.toISOString(), text: sms.body, sender: sms.sender });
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
