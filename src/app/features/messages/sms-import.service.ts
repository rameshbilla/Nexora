import { inject, Injectable, signal } from '@angular/core';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { SecureStore } from '../../core/native/secure-storage';
import { DeviceSms, isPersonalSender, SMS_SOURCE } from '../../core/native/sms-inbox';
import { DataStore } from '../../core/state/data-store';
import { Message, NewRow } from '../../shared/models/domain';
import { parseBalanceReply } from '../../shared/domain/balance-enquiry';
import { parseBankAlert } from '../../shared/domain/bank-alert-parser';
import { detectBank } from '../../shared/domain/txn-label';
import { extractOtp, isOtpExpired, looksLikeOtp, otpExpiry } from '../../shared/domain/otp';
import { parseCardPayment, parseCardStatement } from '../../shared/domain/card-statement';
import { CardBillsService } from '../bills/card-bills.service';
import { BillsService } from '../bills/bills.service';
import { UtilityBillsService } from '../bills/utility-bills.service';
import { parseUtilityMessage } from '../../shared/domain/utility-bill';
import { FinanceService } from '../finance/finance.service';

const LAST_IMPORT_KEY = 'sms.lastImport';
const FIRST_IMPORT_DAYS = 90;
const READER_VERSION_KEY = 'sms.reader.version';
/** Bump when the native reader starts accepting messages it used to skip. */
const READER_VERSION = '5';

export type SmsPermission = 'granted' | 'denied' | 'prompt' | 'unavailable';

export interface SmsImportResult {
  scanned: number;
  messages: number;
  transactions: number;
  otps: number;
  /** OTPs imported in this run (newest last), so the app can tell the user right away. */
  newOtps: { sender: string; code: string }[];
  /** Bills created / updated or marked paid from card statements, utility bills and payment messages. */
  cardBills?: number;
}

/**
 * Re-read the last 2 days each time. Android stamps an SMS with the time the network says it was
 * sent, so a message delivered late (phone off, weak signal) can carry a time well before the last
 * read and would be skipped by a short overlap. Already-saved SMS are filtered out on the phone,
 * so the wider window costs nothing extra on the server.
 */
const OVERLAP_MS = 48 * 3600_000;
/** New SMS saved per request. */
const BATCH = 100;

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
  private readonly utilityBills = inject(UtilityBillsService);
  private readonly bills = inject(BillsService);
  private readonly source = inject(SMS_SOURCE);
  private readonly gateway = inject(DataGateway);
  readonly running = signal(false);
  /** An SMS arrived while an import was running: read again as soon as it finishes. */
  private again = false;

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
    if (this.running()) {
      this.again = true;
      return result;
    }
    if ((await this.permission()) !== 'granted') return result;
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
      // Personal SMS are read too, so a full rescan needs a bigger window than bank alerts alone.
      const { messages } = await this.source.plugin.readBankMessages({ sinceMs, limit: last ? 500 : 3000, includePersonal: true });
      result.scanned = messages.length;

      // Skip what is already saved, so frequent checks cost nothing when there is nothing new.
      const known = new Set(this.store.messages.items().map((m) => m.external_id));
      const fresh = [...messages].sort((a, b) => a.receivedAt - b.receivedAt).filter((sms) => !known.has(`sms:${sms.id}`));
      await this.importBatch(fresh, result);
      await SecureStore.set({ key: LAST_IMPORT_KEY, value: String(startedAt) });
      if (rescan) await SecureStore.set({ key: READER_VERSION_KEY, value: READER_VERSION }).catch(() => undefined);
      if (result.messages > 0) await Promise.all([this.store.otpCodes.load(true), this.store.transactions.load(true)]);
      // A bank / card debit that paid a tracked bill (amount + provider or consumer number) marks it Paid.
      if (result.transactions > 0) await this.bills.autoMatchAll().catch(() => 0);
      return result;
    } finally {
      this.running.set(false);
      if (this.again) {
        this.again = false;
        setTimeout(() => void this.importNew().catch(() => undefined), 0);
      }
    }
  }

  /**
   * Saves new SMS 100 at a time (one request per batch instead of one per SMS), then handles
   * OTPs, card statements and transactions. Offline, batch saves fail: falls back to one by one,
   * which queues each row for upload.
   */
  private async importBatch(list: DeviceSms[], result: SmsImportResult): Promise<void> {
    for (let i = 0; i < list.length; i += BATCH) {
      const chunk = list.slice(i, i + BATCH).map((sms) => ({ sms, ...this.classify(sms) }));
      let saved: Message[] | null = null;
      try {
        saved = await this.gateway.insertMany('messages', chunk.map((c) => c.row), 'user_id,channel,external_id');
      } catch {
        saved = null;
      }
      if (!saved) {
        for (const c of chunk) await this.importOne(c, result);
        continue;
      }
      this.store.messages.addSaved(saved);
      const byExt = new Map(saved.map((m) => [m.external_id, m.id]));
      for (const c of chunk) {
        const id = byExt.get(c.row.external_id);
        if (!id) continue; // already imported (duplicate skipped by the server)
        result.messages++;
        await this.afterSave(c, id, result);
      }
    }
  }

  private classify(sms: DeviceSms) {
    const receivedAt = new Date(sms.receivedAt);
    // From a person's phone number: listed under "Personal", never read as money or an OTP
    // (a forwarded bank SMS must not add a transaction twice).
    const personal = isPersonalSender(sms.sender);
    const isOtp = !personal && looksLikeOtp(sms.body);
    // Credit card statements ("Total due… due date…") are bills, never income / expenses, even when
    // they also mention spends. Checked first so they are not read as a transaction.
    const statement = isOtp || personal ? null : parseCardStatement(sms.body, receivedAt, sms.sender);
    const parsed = isOtp || statement || personal ? null : parseBankAlert(sms.body, receivedAt);
    const card = statement ? 'Card statement' : isOtp || parsed || personal ? null : parseCardPayment(sms.body, sms.sender) ? 'Card payment received' : null;
    // The bank's reply to a missed-call balance check: no transaction, just the balance.
    const balanceReply = !isOtp && !parsed && !card && !personal && parseBalanceReply(sms.body) !== null;
    // Electricity / water / internet bill or a payment towards one: updates the matching bill.
    const utility = isOtp || parsed || card || personal || balanceReply ? null : parseUtilityMessage(sms.body, receivedAt);
    // Other SMS from a bank's sender id (account updates, KYC, limits…) belong under Banking, not
    // "Other messages". Promotions from banks are still moved to "Other messages" by the list rules.
    const fromBank = !isOtp && !personal && detectBank(senderName(sms.sender)) !== null;
    const preview = (isOtp ? sms.body.replace(/\b\d{4,8}\b/g, '••••') : sms.body).replace(/\s+/g, ' ').slice(0, 500);
    const row: NewRow<'messages'> = {
      connected_account_id: null,
      channel: 'sms',
      external_id: `sms:${sms.id}`,
      sender: senderName(sms.sender),
      subject: isOtp ? 'One-time password' : parsed ? `${parsed.direction === 'credit' ? 'Credit' : 'Debit'} alert` : balanceReply ? 'Balance update' : utility ? (utility.kind === 'bill' ? 'Bill due' : 'Bill payment received') : (card ?? preview.slice(0, 60)),
      snippet: preview,
      received_at: receivedAt.toISOString(),
      category: personal ? 'personal' : isOtp ? 'otp' : parsed || card || balanceReply || fromBank ? 'banking' : utility ? 'bills' : 'uncategorized',
      category_source: 'rule',
      confidence: null,
      is_important: false,
      is_read: false,
      is_archived: false,
    };
    return { receivedAt, isOtp, parsed, card, utility, row };
  }

  private async importOne(c: Classified, result: SmsImportResult): Promise<void> {
    let messageId: string;
    try {
      const msg = await this.store.messages.add(c.row);
      messageId = msg.id;
      result.messages++;
    } catch (e) {
      if (e instanceof DataError && e.code === 'conflict') return; // already imported
      throw e;
    }
    await this.afterSave(c, messageId, result);
  }

  private async afterSave(c: Classified, messageId: string, result: SmsImportResult): Promise<void> {
    const { sms, receivedAt, isOtp, parsed, card, utility } = c;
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

    if (utility) {
      const r = await this.utilityBills.fromMessage(sms.body, receivedAt, messageId).catch(() => ({ kind: 'none' as const }));
      if (r.kind !== 'none') result.cardBills = (result.cardBills ?? 0) + 1;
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

type Classified = ReturnType<SmsImportService['classify']> & { sms: DeviceSms };

/** "VM-HDFCBK" → "HDFCBK" (the bank part of an Indian SMS sender id). */
export function senderName(address: string): string {
  const parts = address.toUpperCase().split('-');
  return parts.length >= 2 ? parts[1] : address;
}
