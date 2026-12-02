/**
 * Which of the user's accounts / cards an SMS or email alert belongs to. Pure.
 *
 * In order:
 * 1. The digits in the alert are a card's last 4 ("Card XX7788") → that card.
 * 2. They are the last 4 of a debit card's linked bank ACCOUNT ("A/c XX4521 debited", NEFT,
 *    IMPS, UPI from the account) → that debit card, else the savings / current account itself.
 * 3. No digits (many UPI alerts): the bank in the alert / sender id, narrowed by the holder
 *    name when it appears in the text, picks the account when exactly one fits. Credit cards
 *    are never guessed this way, because UPI and transfers come from bank accounts.
 */
import { BankAccount } from '../models/domain';
import { detectBank } from './txn-label';

export interface AlertForMatch {
  accountLast4: string | null;
  bank: string | null;
  /** Full alert text (and the sender id, e.g. "VM-HDFCBK") for bank / name detection. */
  text: string;
  sender?: string | null;
}

const CARD_TYPES = new Set<BankAccount['account_type']>(['credit_card', 'debit_card']);

function bankKey(...texts: Array<string | null | undefined>): string | null {
  return detectBank(...texts)?.key ?? null;
}

function sameBank(a: BankAccount, key: string | null): boolean {
  return !key || bankKey(a.bank_name) === key;
}

/** True when the alert names the holder: every word of 3+ letters of the name, or first + last word. */
export function mentionsHolder(text: string, holder: string | null | undefined): boolean {
  const words = (holder ?? '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);
  if (!words.length) return false;
  const t = text.toLowerCase();
  const has = (w: string) => new RegExp(String.raw`\b${w}\b`).test(t);
  return words.every(has) || (words.length >= 2 && has(words[0]) && has(words[words.length - 1]));
}

function pick(list: BankAccount[], key: string | null, text: string): BankAccount | null {
  if (list.length <= 1) return list[0] ?? null;
  const byBank = list.filter((a) => sameBank(a, key));
  if (byBank.length === 1) return byBank[0];
  const pool = byBank.length ? byBank : list;
  const byName = pool.filter((a) => mentionsHolder(text, a.holder_name));
  return byName.length === 1 ? byName[0] : pool[0];
}

export function matchAccount(alert: AlertForMatch, accounts: readonly BankAccount[]): BankAccount | null {
  const live = accounts.filter((a) => !a.deleted_at && a.is_own !== false);
  const key = bankKey(alert.sender, alert.bank, alert.text);
  const d = alert.accountLast4?.toUpperCase() ?? null;

  if (d) {
    // "card" next to the digits means a card number; otherwise prefer the account.
    const cardWording = new RegExp(String.raw`card[^.\d]{0,25}${d}\b`, 'i').test(alert.text);
    const cards = live.filter((a) => CARD_TYPES.has(a.account_type) && a.last4 === d);
    const viaAccount = live.filter((a) => a.account_type === 'debit_card' && a.account_last4?.toUpperCase() === d);
    const plain = live.filter((a) => !CARD_TYPES.has(a.account_type) && a.last4 === d);
    const order = cardWording ? [cards, viaAccount, plain] : [viaAccount, cards, plain];
    for (const list of order) {
      const hit = pick(list, key, alert.text);
      if (hit) return hit;
    }
    return null;
  }

  // No digits: only a bank account or debit card of the alert's bank can be inferred.
  if (!key) return null;
  const candidates = live.filter((a) => a.account_type !== 'credit_card' && a.account_type !== 'cash' && sameBank(a, key));
  if (candidates.length === 1) return candidates[0];
  if (!candidates.length) return null;
  // Several accounts at this bank: the holder name decides, debit cards first; else unknown.
  const named = candidates.filter((a) => mentionsHolder(alert.text, a.holder_name));
  if (named.length === 1) return named[0];
  const debit = (named.length ? named : candidates).filter((a) => a.account_type === 'debit_card');
  return debit.length === 1 ? debit[0] : null;
}

/** Latest "Avl Bal" seen in alerts for an account: { balance, at }. */
export interface BalanceSnapshot {
  balance: number;
  at: string;
}
