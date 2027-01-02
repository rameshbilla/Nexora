import { inject, Injectable, signal } from '@angular/core';
import { SecureStore } from '../../core/native/secure-storage';
import { DataStore } from '../../core/state/data-store';
import { isOpen } from '../../shared/domain/bill-status';
import { providerTokens } from '../../shared/domain/payment-matching';
import { normalizeRef, parseUtilityMessage, refLast4, UtilityBillNotice, UtilityNotice, UtilityPaymentNotice } from '../../shared/domain/utility-bill';
import { Bill, Message } from '../../shared/models/domain';
import { BillsService, carryOver } from './bills.service';
import { ConsumerNumbersService, seriesKey } from './consumer-numbers.service';

/** The biller's message carries the real amount: it is no longer an estimate. */
const known = (b: Bill) => (b.amount_estimated ? { amount_estimated: false } : {});

/** Bump when the bill / payment message rules change so saved messages are read again once. */
export const UTILITY_RULES_VERSION = '1';

export type FetchResult = { kind: 'updated'; bill: Bill } | { kind: 'added'; bill: Bill } | { kind: 'paid'; bill: Bill } | { kind: 'none' };

/**
 * Utility bills (electricity, water, internet…) kept up to date from the biller's own SMS / emails:
 *  - the full consumer number is kept ON THIS PHONE only (the server stores its last 4 digits);
 *  - a "your bill is Rs X, due on D" message updates the open bill (or adds the new cycle), so
 *    Bills, the calendar and reminders show the real amount and date;
 *  - a "payment received" message marks that bill Paid. Bank / card debits are matched separately.
 */
@Injectable({ providedIn: 'root' })
export class UtilityBillsService {
  private readonly store = inject(DataStore);
  private readonly bills = inject(BillsService);
  private readonly numbers = inject(ConsumerNumbersService);
  readonly fetching = signal<string | null>(null);

  // ---- messages ----

  /** Applies one message. Safe to call again for the same message. */
  async fromMessage(text: string, receivedAt: Date, messageId: string | null): Promise<FetchResult> {
    const notice = parseUtilityMessage(text, receivedAt);
    if (!notice) return { kind: 'none' };
    await this.bills.load();
    const series = await this.seriesFor(notice, text);
    if (!series) return { kind: 'none' };
    return notice.kind === 'bill' ? this.applyBill(series, notice, receivedAt) : this.applyPayment(series, notice, receivedAt, messageId);
  }

  /**
   * "Fetch latest bill": reads the saved SMS / emails for this biller (oldest first, so the newest
   * bill wins) and applies them, then links bank / card payments. Returns what changed last.
   */
  async fetchFor(bill: Bill): Promise<FetchResult> {
    this.fetching.set(bill.id);
    try {
      await Promise.all([this.bills.load(true), this.store.messages.load(true)]);
      const key = seriesKey(bill);
      let last: FetchResult = { kind: 'none' };
      for (const m of this.candidates()) {
        const notice = parseUtilityMessage(m.snippet, new Date(m.received_at));
        if (!notice) continue;
        const series = await this.seriesFor(notice, m.snippet);
        if (!series || seriesKey(series) !== key) continue;
        const r = notice.kind === 'bill' ? await this.applyBill(series, notice, new Date(m.received_at)) : await this.applyPayment(series, notice, new Date(m.received_at), m.id);
        if (r.kind !== 'none') last = r;
      }
      if ((await this.bills.autoMatchAll().catch(() => 0)) > 0 && last.kind === 'none') last = { kind: 'paid', bill };
      return last;
    } finally {
      this.fetching.set(null);
    }
  }

  /** Reads every saved message once per rules version (oldest first). */
  async scanSavedOnce(): Promise<number> {
    const key = 'utilitybills.rules.version';
    if ((await SecureStore.get({ key }).catch(() => ({ value: null }))).value === UTILITY_RULES_VERSION) return 0;
    await Promise.all([this.bills.load(), this.store.messages.load()]);
    let n = 0;
    try {
      for (const m of this.candidates()) if ((await this.fromMessage(m.snippet, new Date(m.received_at), m.id)).kind !== 'none') n++;
    } catch {
      return n; // offline: try again next start
    }
    await SecureStore.set({ key, value: UTILITY_RULES_VERSION }).catch(() => undefined);
    return n;
  }

  private candidates(): Message[] {
    return [...this.store.messages.items()]
      .filter((m) => !m.deleted_at && m.category !== 'otp' && m.category !== 'personal' && m.category !== 'spam')
      .sort((a, b) => a.received_at.localeCompare(b.received_at));
  }

  /**
   * The user's biller this message is about (its latest bill row): the full consumer number in
   * the text, else the last 4 digits of a consumer number plus the provider name or bill type.
   */
  private async seriesFor(notice: UtilityNotice, text: string): Promise<Bill | null> {
    const latest = new Map<string, Bill>();
    for (const b of this.store.bills.items()) {
      if (b.deleted_at || b.status === 'rejected' || b.bill_type === 'credit_card') continue;
      const k = seriesKey(b);
      if ((latest.get(k)?.due_date ?? '') < b.due_date) latest.set(k, b);
    }
    const flat = normalizeRef(text);
    const lower = text.toLowerCase();
    await this.numbers.load();
    const numbers = this.numbers.all();
    const noticeLast4 = refLast4(notice.consumerRef);
    let best: { bill: Bill; score: number } | null = null;
    for (const [k, b] of latest) {
      const full = numbers[k] ? normalizeRef(numbers[k]) : null;
      const providerHit = providerTokens(b.provider).some((t) => lower.includes(t));
      const typeHit = notice.billType === b.bill_type;
      let score = 0;
      if (full && full.length >= 4 && flat.includes(full)) score = 100;
      else if (b.consumer_ref_last4 && noticeLast4 === b.consumer_ref_last4 && (providerHit || typeHit)) score = 70;
      else if (!b.consumer_ref_last4 && !full && providerHit && typeHit) score = 50;
      if (score && (!best || score > best.score)) best = { bill: b, score };
    }
    return best?.bill ?? null;
  }

  private rowsOf(series: Bill): Bill[] {
    const key = seriesKey(series);
    return this.store.bills.items().filter((b) => !b.deleted_at && b.status !== 'rejected' && seriesKey(b) === key);
  }

  private async applyBill(series: Bill, n: UtilityBillNotice, receivedAt: Date): Promise<FetchResult> {
    const rows = this.rowsOf(series);
    const views = new Map(this.bills.views().map((v) => [v.bill.id, v]));
    const open = rows.filter((b) => {
      const v = views.get(b.id);
      return !v || isOpen(v.status);
    });
    if (n.dueDate) {
      const due = n.dueDate;
      // Already recorded with this due date (paid or not): nothing new.
      const same = rows.find((b) => b.due_date === due);
      if (same) {
        if ((same.expected_amount !== n.amount || same.amount_estimated) && open.includes(same)) {
          await this.bills.update(same.id, { expected_amount: n.amount, ...known(same) });
          return { kind: 'updated', bill: { ...same, expected_amount: n.amount } };
        }
        return { kind: 'none' };
      }
      // An open (guessed) cycle near this date becomes the real bill.
      const near = open
        .map((b) => ({ b, gap: Math.abs(new Date(`${b.due_date}T12:00:00`).getTime() - new Date(`${due}T12:00:00`).getTime()) / 86_400_000 }))
        .filter((x) => x.gap <= 25)
        .sort((a, b) => a.gap - b.gap)[0]?.b;
      if (near) {
        await this.bills.update(near.id, { expected_amount: n.amount, due_date: due, ...known(near) });
        return { kind: 'updated', bill: { ...near, expected_amount: n.amount, due_date: due } };
      }
      // Old bills that were never tracked are not added afterwards.
      if (new Date(`${due}T12:00:00`).getTime() < Date.now() - 40 * 86_400_000) return { kind: 'none' };
      const added = await this.bills.add({
        provider: series.provider,
        bill_type: series.bill_type,
        consumer_ref_last4: series.consumer_ref_last4,
        expected_amount: n.amount,
        due_date: due,
        recurrence: series.recurrence,
        autopay: series.autopay,
        status: 'confirmed',
        ...carryOver(series),
        ...(series.template_id ? { template_id: series.template_id } : {}),
      });
      return { kind: 'added', bill: added };
    }
    // No due date in the message: only correct the amount of the bill that is open right now.
    const current = open
      .filter((b) => {
        const days = (new Date(`${b.due_date}T12:00:00`).getTime() - receivedAt.getTime()) / 86_400_000;
        return days >= -5 && days <= 45;
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
    if (current && (current.expected_amount !== n.amount || current.amount_estimated)) {
      await this.bills.update(current.id, { expected_amount: n.amount, ...known(current) });
      return { kind: 'updated', bill: { ...current, expected_amount: n.amount } };
    }
    return { kind: 'none' };
  }

  private async applyPayment(series: Bill, n: UtilityPaymentNotice, receivedAt: Date, messageId: string | null): Promise<FetchResult> {
    const ref = messageId ? `msg:${messageId}` : null;
    const payments = this.store.billPayments.items().filter((p) => !p.deleted_at);
    if (ref && payments.some((p) => p.reference === ref)) return { kind: 'none' };
    const t = receivedAt.getTime();
    const target = this.bills
      .upcoming()
      .filter((v) => seriesKey(v.bill) === seriesKey(series))
      .filter((v) => {
        const days = (new Date(`${v.bill.due_date}T12:00:00`).getTime() - t) / 86_400_000;
        return days >= -40 && days <= 45;
      })
      .sort((a, b) => a.bill.due_date.localeCompare(b.bill.due_date))[0];
    // Bills Manager bills are marked paid by the user only.
    if (!target || target.bill.category_id) return { kind: 'none' };
    // The same payment already linked from the bank / card debit (same amount within 3 days).
    const dup = payments.some((p) => p.bill_id === target.bill.id && p.paid_amount === n.amount && Math.abs(new Date(p.paid_at).getTime() - t) <= 3 * 86_400_000);
    if (dup) return { kind: 'none' };
    await this.bills.recordPayment(target.bill, { amount: n.amount, paidAt: receivedAt.toISOString(), reference: ref, transactionId: null });
    return { kind: 'paid', bill: target.bill };
  }
}
