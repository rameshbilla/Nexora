import { inject, Injectable } from '@angular/core';
import { SecureStore } from '../../core/native/secure-storage';
import { DataStore } from '../../core/state/data-store';
import { CardPaymentReceived, CardStatement, parseCardPayment, parseCardStatement } from '../../shared/domain/card-statement';
import { detectBank } from '../../shared/domain/txn-label';
import { BillView } from '../../shared/domain/bill-status';
import { BankAccount, Bill, IsoDate, Message, Paise } from '../../shared/models/domain';
import { BillsService } from './bills.service';

/** Bump when statement / payment rules change so saved messages are scanned again once. */
export const CARD_BILL_RULES_VERSION = '3';

export type CardBillResult = 'statement' | 'payment' | null;

/**
 * Credit card bills from SMS / email, with no typing:
 *  - a statement message ("Total due Rs 12,345, Min due Rs 620, due 15-12-26") creates (or
 *    updates) a credit card bill, so Bills, the calendar and reminders show it;
 *  - a "payment received on your card" message records a payment against that bill, so it
 *    turns Paid and its reminders stop.
 */
@Injectable({ providedIn: 'root' })
export class CardBillsService {
  private readonly store = inject(DataStore);
  private readonly bills = inject(BillsService);

  /** Handles one message. Safe to call again for the same message. */
  async fromMessage(text: string, receivedAt: Date, sender: string | null, messageId: string | null): Promise<CardBillResult> {
    const st = parseCardStatement(text, receivedAt, sender);
    const pay = st ? null : parseCardPayment(text, sender);
    if (!st && !pay) return null;
    await Promise.all([this.bills.load(), this.store.bankAccounts.load()]);
    if (st) return (await this.upsertStatement(st)) ? 'statement' : null;
    if (pay) return (await this.recordPayment(pay, receivedAt, messageId)) ? 'payment' : null;
    return null;
  }

  /** The credit card bill this message's statement is tracked as, if any. */
  billForMessage(m: Message): BillView | null {
    const st = parseCardStatement(`${m.subject}\n${m.snippet}`, new Date(m.received_at), m.sender) ?? parseCardStatement(m.snippet, new Date(m.received_at), m.sender);
    if (!st) return null;
    const card = this.cardFor(st.cardLast4, st.bank);
    const last4 = card?.last4 ?? st.cardLast4;
    return this.bills.views().find((v) => v.bill.bill_type === 'credit_card' && !v.bill.deleted_at && v.bill.due_date === st.dueDate && (!last4 || v.bill.consumer_ref_last4 === last4 || !v.bill.consumer_ref_last4)) ?? null;
  }

  /** Statement details read from a message (for the "track as card bill" form), or null. */
  readStatement(m: Message): CardStatement | null {
    return parseCardStatement(`${m.subject}\n${m.snippet}`, new Date(m.received_at), m.sender) ?? parseCardStatement(m.snippet, new Date(m.received_at), m.sender);
  }

  /** Adds (or updates) a card bill the user entered, e.g. from a due message Nexora could not read. */
  async addManual(card: BankAccount, totalDue: Paise, minDue: Paise | null, dueDate: IsoDate): Promise<Bill | null> {
    await Promise.all([this.bills.load(), this.store.bankAccounts.load()]);
    return this.upsertStatement({ cardLast4: card.last4, bank: card.bank_name, totalDue, minDue: minDue !== null && minDue <= totalDue ? minDue : null, dueDate });
  }

  /** Scans saved messages once per rules version (statements first, then payments, oldest first). */
  async scanSavedOnce(): Promise<number> {
    const key = 'cardbills.rules.version';
    if ((await SecureStore.get({ key }).catch(() => ({ value: null }))).value === CARD_BILL_RULES_VERSION) return 0;
    await Promise.all([this.bills.load(), this.store.messages.load(), this.store.bankAccounts.load()]);
    const msgs = [...this.store.messages.items()].filter((m) => !m.deleted_at && m.category !== 'otp' && m.category !== 'personal').sort((a, b) => a.received_at.localeCompare(b.received_at));
    let n = 0;
    try {
      for (const m of msgs) if (await this.fromMessage(`${m.subject}\n${m.snippet}`, new Date(m.received_at), m.sender, m.id)) n++;
    } catch {
      return n; // offline: try again next start
    }
    await SecureStore.set({ key, value: CARD_BILL_RULES_VERSION }).catch(() => undefined);
    return n;
  }

  private cards(): BankAccount[] {
    return this.store.bankAccounts.items().filter((a) => a.account_type === 'credit_card' && !a.deleted_at);
  }

  /** The user's credit card a message is about: last 4 first, else the only card of that bank. */
  private cardFor(last4: string | null, bank: string | null): BankAccount | null {
    const cards = this.cards();
    if (last4) return cards.find((c) => c.last4 === last4) ?? null;
    const key = detectBank(bank)?.key;
    const ofBank = key ? cards.filter((c) => detectBank(c.bank_name)?.key === key) : [];
    return ofBank.length === 1 ? ofBank[0] : null;
  }

  private providerFor(card: BankAccount | null, bank: string | null, last4: string | null): string {
    const name = card?.bank_name ?? bank ?? 'Credit card';
    const digits = card?.last4 ?? last4;
    return `${name} Credit Card${digits ? ' ••' + digits : ''}`.slice(0, 80);
  }

  private async upsertStatement(st: CardStatement): Promise<Bill | null> {
    const card = this.cardFor(st.cardLast4, st.bank);
    const last4 = card?.last4 ?? st.cardLast4;
    const provider = this.providerFor(card, st.bank, last4);
    const existing = this.store.bills
      .items()
      .find((b) => !b.deleted_at && b.bill_type === 'credit_card' && b.due_date === st.dueDate && (last4 ? b.consumer_ref_last4 === last4 : b.provider === provider));
    if (existing) {
      if (existing.expected_amount !== st.totalDue || (existing.min_due ?? null) !== st.minDue) {
        await this.bills.update(existing.id, { expected_amount: st.totalDue, min_due: st.minDue });
      }
      return existing;
    }
    return this.bills.add({
      provider,
      bill_type: 'credit_card',
      consumer_ref_last4: last4 && /^\d{4}$/.test(last4) ? last4 : null,
      expected_amount: st.totalDue,
      min_due: st.minDue,
      due_date: st.dueDate,
      // Each statement brings its own amount and date: no guessed next bill.
      recurrence: 'none',
      autopay: false,
      status: 'confirmed',
    });
  }

  private async recordPayment(p: CardPaymentReceived, receivedAt: Date, messageId: string | null): Promise<boolean> {
    const ref = messageId ? `msg:${messageId}` : null;
    if (ref && this.store.billPayments.items().some((x) => x.reference === ref && !x.deleted_at)) return false;
    const card = this.cardFor(p.cardLast4, p.bank);
    const last4 = card?.last4 ?? p.cardLast4;
    if (!last4) return false;
    const t = receivedAt.getTime();
    // The open statement this payment is for: due within 40 days before / 45 days after the payment.
    const open = this.bills
      .upcoming()
      .filter((v) => v.bill.bill_type === 'credit_card' && v.bill.consumer_ref_last4 === last4)
      .filter((v) => {
        const days = (new Date(`${v.bill.due_date}T12:00:00`).getTime() - t) / 86_400_000;
        return days >= -40 && days <= 45;
      })
      .sort((a, b) => a.bill.due_date.localeCompare(b.bill.due_date));
    const target = open[0];
    if (!target) return false;
    await this.bills.recordPayment(target.bill, { amount: p.amount, paidAt: receivedAt.toISOString(), reference: ref, transactionId: null });
    return true;
  }
}
