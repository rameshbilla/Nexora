import { Paise, Transaction, TxnDirection } from '../models/domain';

/**
 * Stable duplicate key for a transaction (the database keeps one row per key).
 *
 * - A bank reference (UTR/RRN) identifies the transaction on its own, so the SMS and e-mail copy
 *   of one alert share it.
 * - Otherwise a transaction made from a message is keyed by that message: two separate alerts for
 *   the same amount on the same day (e.g. two ATM withdrawals of ₹2,000) are two transactions.
 * - Otherwise account + direction + amount + date AND time (to the minute) + payee.
 *
 * Copies of one alert that arrive through different channels (SMS and e-mail, or a pasted SMS)
 * get different keys; {@link duplicateCopies} sets the extra copy aside afterwards.
 */
export function transactionDedupeKey(input: {
  accountLast4: string | null;
  direction: TxnDirection;
  amount: Paise;
  txnAt: string;
  reference: string | null;
  messageId?: string | null;
  counterparty?: string | null;
}): string {
  const ref = input.reference?.replace(/\s/g, '').toUpperCase();
  if (ref && ref.length >= 6) return `ref:${ref}`;
  if (input.messageId) return `msg:${input.messageId}`;
  const minute = input.txnAt.slice(0, 16);
  return `acct:${input.accountLast4 ?? 'na'}|${input.direction}|${input.amount}|${minute}|${partyKey(input.counterparty)}`;
}

/** Reminder key: one reminder per entity per due date per lead time. */
export function reminderDedupeKey(entityType: string, entityId: string | null, dueDate: string, leadDays: number): string {
  return `${entityType}:${entityId ?? 'none'}:${dueDate}:${leadDays}`;
}

const DAY = 86_400_000;

/** "Paid to SWIGGY Ltd." → "paidtoswiggyltd": letters and digits only, for comparing payees. */
function partyKey(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Placeholder payees the parser uses when the alert names nobody. */
const GENERIC_PARTY = new Set(['', 'debit', 'credit', 'na', 'unknown']);

/** Both name a payee and the names clearly differ: then they are two transactions. */
function differentParty(a: Transaction, b: Transaction): boolean {
  const x = partyKey(a.counterparty);
  const y = partyKey(b.counterparty);
  if (GENERIC_PARTY.has(x) || GENERIC_PARTY.has(y) || x.length < 3 || y.length < 3) return false;
  return !x.includes(y) && !y.includes(x);
}

/** Calendar day in India (where the alerts come from), for "same day" checks. */
function istDay(iso: string): string {
  return new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * Extra copies of one payment, to set aside. Two rows are copies of one payment when:
 *
 * 1. they carry the same bank reference (6+ characters), amount and direction within 3 days; or
 * 2. they came through DIFFERENT channels (SMS vs e-mail vs pasted SMS), with the same amount,
 *    direction and account, on the same day (within 30 minutes when both carry an exact time),
 *    and their payees do not clearly differ.
 *
 * Two alerts from the SAME channel without a shared reference are never copies: the user really
 * did two withdrawals / payments of the same amount. Each copy is paired with at most one other
 * row, so two real payments that each came by SMS and by e-mail leave two rows, not one.
 *
 * Keeps the copy the user touched (manual / categorised / linked) or else the earliest one.
 */
export function duplicateCopies(txns: readonly Transaction[]): string[] {
  const live = txns.filter((t) => !t.deleted_at && t.status !== 'rejected');
  const score = (t: Transaction) =>
    (t.source === 'manual' ? 8 : 0) + (t.category_id ? 4 : 0) + (t.linked_loan_id || t.linked_policy_id ? 4 : 0) + (t.status === 'confirmed' ? 2 : 0) + (t.bank_account_id ? 1 : 0);
  const best = (a: Transaction, b: Transaction) => score(b) - score(a) || a.created_at.localeCompare(b.created_at);
  const out = new Set<string>();

  // 1. Same bank reference.
  const byRef = new Map<string, Transaction[]>();
  for (const t of live) {
    const ref = (t.reference ?? '').replace(/\s+/g, '').toUpperCase();
    if (ref.length < 6) continue;
    const k = `${t.direction}|${t.amount}|${ref}`;
    byRef.set(k, [...(byRef.get(k) ?? []), t]);
  }
  for (const list of byRef.values()) {
    if (list.length < 2) continue;
    list.sort(best);
    const keep = list[0];
    for (const t of list.slice(1)) {
      if (Math.abs(new Date(t.txn_at).getTime() - new Date(keep.txn_at).getTime()) <= 3 * DAY) out.add(t.id);
    }
  }

  // 2. Same alert through another channel (no shared reference needed).
  const byAmount = new Map<string, Transaction[]>();
  for (const t of live) {
    if (out.has(t.id) || t.source === 'manual') continue;
    const k = `${t.direction}|${t.amount}|${istDay(t.txn_at)}`;
    byAmount.set(k, [...(byAmount.get(k) ?? []), t]);
  }
  const paired = new Set<string>();
  for (const list of byAmount.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.txn_at.localeCompare(b.txn_at) || a.created_at.localeCompare(b.created_at));
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (paired.has(a.id)) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (paired.has(b.id) || a.source === b.source) continue;
        if (a.bank_account_id && b.bank_account_id && a.bank_account_id !== b.bank_account_id) continue;
        if (differentParty(a, b)) continue;
        if (a.reference && b.reference && a.reference.replace(/\s+/g, '').toUpperCase() !== b.reference.replace(/\s+/g, '').toUpperCase()) continue;
        // A time is "exact" unless it is the noon placeholder used when only a date was known.
        const exact = (t: Transaction) => !/T(06:30|12:00):00/.test(t.txn_at);
        if (exact(a) && exact(b) && Math.abs(new Date(a.txn_at).getTime() - new Date(b.txn_at).getTime()) > 30 * 60_000) continue;
        paired.add(a.id);
        paired.add(b.id);
        out.add(best(a, b) <= 0 ? b.id : a.id);
        break;
      }
    }
  }
  return [...out];
}
