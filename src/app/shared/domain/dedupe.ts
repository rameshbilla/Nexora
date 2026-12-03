import { Paise, Transaction, TxnDirection } from '../models/domain';

/**
 * Stable duplicate key for a transaction. The same bank alert often arrives by SMS and by
 * email; both produce the same key, so the database unique constraint rejects the second.
 *
 * When a bank reference (UTR/RRN) exists it identifies the transaction on its own.
 * Otherwise the key falls back to account + direction + amount + calendar date.
 */
export function transactionDedupeKey(input: {
  accountLast4: string | null;
  direction: TxnDirection;
  amount: Paise;
  txnAt: string;
  reference: string | null;
}): string {
  const ref = input.reference?.replace(/\s/g, '').toUpperCase();
  if (ref && ref.length >= 6) return `ref:${ref}`;
  const day = input.txnAt.slice(0, 10);
  return `acct:${input.accountLast4 ?? 'na'}|${input.direction}|${input.amount}|${day}`;
}

/** Reminder key: one reminder per entity per due date per lead time. */
export function reminderDedupeKey(entityType: string, entityId: string | null, dueDate: string, leadDays: number): string {
  return `${entityType}:${entityId ?? 'none'}:${dueDate}:${leadDays}`;
}

/**
 * Extra copies of one payment: the same bank reference (6+ characters), amount and direction
 * within 3 days, e.g. the alert came by SMS and by e-mail but the account number was missing in
 * one, so the dedupe keys differ. Returns the ids to set aside, keeping the copy the user
 * touched (manual / categorised / linked) or else the earliest one.
 */
export function duplicateCopies(txns: readonly Transaction[]): string[] {
  const groups = new Map<string, Transaction[]>();
  for (const t of txns) {
    const ref = (t.reference ?? '').replace(/\s+/g, '').toUpperCase();
    if (t.deleted_at || t.status === 'rejected' || ref.length < 6) continue;
    const k = `${t.direction}|${t.amount}|${ref}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out: string[] = [];
  const score = (t: Transaction) => (t.source === 'manual' ? 8 : 0) + (t.category_id ? 4 : 0) + (t.linked_loan_id || t.linked_policy_id ? 4 : 0) + (t.status === 'confirmed' ? 2 : 0) + (t.bank_account_id ? 1 : 0);
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => score(b) - score(a) || a.created_at.localeCompare(b.created_at));
    const keep = list[0];
    for (const t of list.slice(1)) {
      if (Math.abs(new Date(t.txn_at).getTime() - new Date(keep.txn_at).getTime()) <= 3 * 86_400_000) out.push(t.id);
    }
  }
  return out;
}
