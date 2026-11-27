import { Paise, TxnDirection } from '../models/domain';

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
