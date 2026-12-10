/**
 * Free balance check by missed call: the user gives their bank's balance-enquiry number a missed
 * call from the registered mobile, the bank replies by SMS, and Nexora reads the balance from
 * that SMS like any other bank alert. No bank API, no login, no cost.
 */
import { BankAccount, Paise } from '../models/domain';
import { parseRupees } from './money';
import { detectBank } from './txn-label';

/**
 * Missed-call balance numbers that public listings agree on (checked December 2026). Banks change
 * these; the user can always edit the number, and banks not listed here need the user to enter it.
 */
export const MISSED_CALL_NUMBERS: Readonly<Record<string, string>> = {
  sbi: '09223766666',
  hdfc: '18002703333',
  icici: '09594612612',
  axis: '18004195959',
  kotak: '18002740110',
  pnb: '18001802223',
  idfc: '18002700720',
};

/** Accounts that hold money (cards and wallets have no missed-call balance). */
export function canCheckBalance(a: Pick<BankAccount, 'account_type' | 'is_own'>): boolean {
  return a.is_own !== false && (a.account_type === 'savings' || a.account_type === 'current' || a.account_type === 'debit_card');
}

/** The suggested number for the account's bank, or null when we don't know one. */
export function suggestedNumber(a: Pick<BankAccount, 'bank_name'>): string | null {
  const key = detectBank(a.bank_name)?.key;
  return key ? (MISSED_CALL_NUMBERS[key] ?? null) : null;
}

/** Keeps digits and a leading +; null when it can't be a phone number. */
export function cleanPhone(raw: string): string | null {
  const v = raw.trim().replace(/[\s()-]/g, '');
  return /^\+?\d{8,15}$/.test(v) ? v : null;
}

const TXN_WORDS = /\b(?:debited|credited|spent|withdrawn|withdrawal|paid|sent|received|purchase|txn|transaction|transferred|deposited|refund(?:ed)?|reversed|emi)\b/i;
/** "Avl Bal Rs 12,345", "available balance of Rs 5,000", "Clr Bal: INR 1,234.50". */
const DIRECT = /\b(?:avl\.?|avbl\.?|available|a\/c|clear|clr\.?|ledger|total)?\s*bal(?:ance)?\s*(?:is|:|-|of)?\s*:?\s*(?:rs\.?|inr|₹)\s*(-?[\d,]+(?:\.\d{1,2})?)/i;
/**
 * Words between "bal" and the amount: "Avl bal in A/c XX1234 as on 09-DEC-26 is INR 12,345.00",
 * "Bal for your Axis Bank A/c no. XX1234 - INR 12345.67" (Axis), "... balance = Rs 500".
 */
const SPLIT = /\bbal(?:ance)?\b[^₹\n]{0,80}?(?:\bis\b|\bof\b|:|-|=)\s*(?:rs\.?|inr|₹)\s*(-?[\d,]+(?:\.\d{1,2})?)/i;
/** Offers and rules that mention a balance without stating the user's own ("maintain a minimum balance of Rs 10,000"). */
const NOT_A_BALANCE = /\b(?:minimum|min\.?|average|avg|maintain|charges?|penalty|fee|offer|pre-?approved|loan|eligible|limit|cashback|reward|win|upto|up to)\b/i;
/** A real balance reply names the account or says "available / clear balance". */
const OWN_BALANCE = /\b(?:avl|avbl|available|clr|clear)\b/i;
const ACCOUNT = /\b(?:a\/c|ac|acct|account)\s*(?:no\.?|number)?\s*(?:ending\s*(?:with|in)?\s*)?[x*•.\s]*(\d{4})\b/i;

export interface BalanceReply {
  balance: Paise;
  accountLast4: string | null;
}

/**
 * Reads a balance-only SMS (the bank's reply to a missed call or balance request). Returns null for
 * transaction alerts, which the normal alert parser already handles, and for anything without a
 * rupee balance.
 */
export function parseBalanceReply(text: string): BalanceReply | null {
  const t = text.replace(/\s+/g, ' ');
  if (TXN_WORDS.test(t) || NOT_A_BALANCE.test(t)) return null;
  const accountLast4 = ACCOUNT.exec(t)?.[1] ?? null;
  if (!accountLast4 && !OWN_BALANCE.test(t)) return null;
  const m = DIRECT.exec(t) ?? SPLIT.exec(t);
  if (!m) return null;
  const raw = parseRupees(m[1].replace(/^-/, ''));
  if (raw === null) return null;
  return { balance: m[1].startsWith('-') ? -raw : raw, accountLast4 };
}
