import { computed, inject, Injectable } from '@angular/core';
import { DataStore } from '../../core/state/data-store';
import { BillView, computeBillStatus, isOpen, nextDueDate } from '../../shared/domain/bill-status';
import { canAutoMatch, findPaymentCandidates, MatchCandidate } from '../../shared/domain/payment-matching';
import { detectBank } from '../../shared/domain/txn-label';
import { BankAccount, Bill, NewRow, Paise } from '../../shared/models/domain';
import { ConsumerNumbersService } from './consumer-numbers.service';

export type BillFilter = 'upcoming' | 'paid' | 'all';

@Injectable({ providedIn: 'root' })
export class BillsService {
  private readonly store = inject(DataStore);
  private readonly numbers = inject(ConsumerNumbersService);

  readonly loading = computed(() => this.store.bills.loading());
  readonly error = this.store.bills.error;

  readonly views = computed<BillView[]>(() => {
    const today = new Date();
    const payments = this.store.billPayments.items();
    return this.store.bills
      .items()
      .filter((b) => b.status !== 'rejected')
      .map((b) => computeBillStatus(b, payments, today))
      .sort((a, b) => a.bill.due_date.localeCompare(b.bill.due_date));
  });

  readonly upcoming = computed(() => this.views().filter((v) => isOpen(v.status)));
  /** Paid bills, most recently paid first (latest payment date and time; due date for ties). */
  readonly paid = computed(() => {
    const last = new Map<string, string>();
    for (const p of this.store.billPayments.items()) {
      if (p.deleted_at || !p.confirmed) continue;
      if ((last.get(p.bill_id) ?? '') < p.paid_at) last.set(p.bill_id, p.paid_at);
    }
    return this.views()
      .filter((v) => v.status === 'paid')
      .sort((a, b) => (last.get(b.bill.id) ?? b.bill.due_date).localeCompare(last.get(a.bill.id) ?? a.bill.due_date));
  });
  readonly pendingTotal = computed(() => this.upcoming().reduce((s, v) => s + v.bill.expected_amount - v.paidAmount, 0));

  load(force = false) {
    return Promise.all([this.store.bills.load(force), this.store.billPayments.load(force), this.store.transactions.load(force), this.store.messages.load()]);
  }

  list(filter: BillFilter): BillView[] {
    if (filter === 'upcoming') return this.upcoming();
    if (filter === 'paid') return this.paid();
    // "All": latest due date on top. (Upcoming stays soonest-due first: what to pay next.)
    return [...this.views()].reverse();
  }

  /**
   * Credit card statement bills for a card, newest due date first: bills carrying the card's
   * last 4 digits, plus (when it is the user's only card of that bank) statements that did not
   * mention the card digits but name the same bank.
   */
  cardBills(card: Pick<BankAccount, 'id' | 'last4' | 'bank_name'>): BillView[] {
    const cards = this.store.bankAccounts.items().filter((a) => a.account_type === 'credit_card' && !a.deleted_at);
    const bankKey = detectBank(card.bank_name)?.key ?? null;
    const sole = !!bankKey && cards.filter((c) => detectBank(c.bank_name)?.key === bankKey).length === 1;
    return this.views()
      .filter((v) => v.bill.bill_type === 'credit_card' && !v.bill.deleted_at)
      .filter((v) => v.bill.consumer_ref_last4 === card.last4 || (sole && !v.bill.consumer_ref_last4 && detectBank(v.bill.provider)?.key === bankKey))
      .sort((a, b) => b.bill.due_date.localeCompare(a.bill.due_date));
  }

  /** The bill to show for a card: the oldest unpaid statement, else the latest one. */
  cardBill(card: Pick<BankAccount, 'id' | 'last4' | 'bank_name'>): BillView | null {
    const all = this.cardBills(card);
    const open = all.filter((v) => isOpen(v.status)).sort((a, b) => a.bill.due_date.localeCompare(b.bill.due_date));
    return open[0] ?? all[0] ?? null;
  }

  view(id: string): BillView | undefined {
    return this.views().find((v) => v.bill.id === id);
  }

  history(billId: string) {
    return this.store.billPayments
      .items()
      .filter((p) => p.bill_id === billId)
      .sort((a, b) => b.paid_at.localeCompare(a.paid_at));
  }

  add(row: NewRow<'bills'>) {
    return this.store.bills.add(row);
  }

  update(id: string, patch: Partial<NewRow<'bills'>>) {
    return this.store.bills.patch(id, patch);
  }

  remove(id: string) {
    return this.store.bills.remove(id);
  }

  /** Transactions that could be this bill's payment, best first. */
  candidates(bill: Bill): MatchCandidate[] {
    const used = new Set(this.store.billPayments.items().map((p) => p.transaction_id).filter(Boolean));
    const msgs = new Map(this.store.messages.items().map((m) => [m.id, m]));
    const textOf = (t: { source_message_id: string | null }) => {
      const m = t.source_message_id ? msgs.get(t.source_message_id) : undefined;
      return m ? `${m.sender} ${m.subject} ${m.snippet}` : '';
    };
    return findPaymentCandidates(bill, this.store.transactions.items(), textOf, this.numbers.get(bill)).filter((c) => !used.has(c.transaction.id));
  }

  /**
   * Records a payment the user confirmed. When the bill is now fully paid and recurs,
   * the next cycle's bill is created so reminders continue.
   */
  async recordPayment(bill: Bill, input: { amount: Paise; paidAt: string; reference: string | null; transactionId: string | null }): Promise<void> {
    await this.store.billPayments.add({
      bill_id: bill.id,
      transaction_id: input.transactionId,
      paid_amount: input.amount,
      paid_at: input.paidAt,
      reference: input.reference,
      match_method: input.transactionId ? 'deterministic' : 'user',
      confirmed: true,
    });
    await this.rollForwardIfPaid(bill.id);
  }

  /** A paid bill that repeats on its own gets its next cycle. Template bills get theirs from the template. */
  async rollForwardIfPaid(id: string): Promise<void> {
    const v = this.view(id);
    if (v?.status === 'paid' && !v.bill.template_id) await this.rollForward(v.bill);
  }

  /**
   * Links matching transactions automatically, but only in the strictest case
   * (exact amount, provider match, score ≥ 90). Everything else waits for the user.
   */
  async autoMatchAll(): Promise<number> {
    await this.numbers.load();
    let matched = 0;
    for (const v of this.upcoming()) {
      // Bills Manager bills are never marked paid on their own: the match is offered on the bill instead.
      if (v.bill.category_id) continue;
      const best = this.candidates(v.bill)[0];
      if (best && canAutoMatch(v.bill, best)) {
        await this.recordPayment(v.bill, {
          amount: best.transaction.amount,
          paidAt: best.transaction.txn_at,
          reference: best.transaction.reference,
          transactionId: best.transaction.id,
        });
        matched++;
      }
    }
    return matched;
  }

  private async rollForward(bill: Bill): Promise<void> {
    const next = nextDueDate(bill.due_date, bill.recurrence);
    if (!next) return;
    const exists = this.store.bills.items().some((b) => b.provider === bill.provider && b.due_date === next && !b.deleted_at);
    if (exists) return;
    await this.store.bills.add({
      provider: bill.provider,
      bill_type: bill.bill_type,
      consumer_ref_last4: bill.consumer_ref_last4,
      expected_amount: bill.expected_amount,
      due_date: next,
      recurrence: bill.recurrence,
      autopay: bill.autopay,
      status: 'confirmed',
      ...carryOver(bill),
    });
  }
}

/** What a biller's next bill keeps from the last one (nothing extra for bills without these). */
export function carryOver(b: Bill): Partial<NewRow<'bills'>> {
  return b.category_id ? { name: b.name ?? '', category_id: b.category_id, payment_method: b.payment_method ?? null, remind_on: b.remind_on ?? true, remind_days: b.remind_days ?? null, notes: '' } : {};
}
