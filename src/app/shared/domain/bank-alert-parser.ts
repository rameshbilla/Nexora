import { Paise, TxnChannel, TxnDirection } from '../models/domain';
import { parseRupees } from './money';
import { looksLikeOtp } from './otp';

export interface ParsedBankAlert {
  direction: TxnDirection;
  amount: Paise;
  accountLast4: string | null;
  txnDate: string | null;
  reference: string | null;
  channel: TxnChannel;
  counterparty: string | null;
  bank: string | null;
  /** 0–1. Rules that found every field score higher. */
  confidence: number;
}

const AMOUNT = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;
const ACCOUNT = /(?:a\/c|acct|account|card)(?:\s*no\.?)?\s*(?:ending\s*(?:with)?\s*)?[x*\s]*(\d{4})\b/i;
const DEBIT = /\b(debited|spent|withdrawn|paid|sent|purchase|deducted|dr\b)/i;
const CREDIT = /\b(credited|received|deposited|refund(?:ed)?|cr\b)/i;
const REF = /(?:ref(?:erence)?\s*(?:no\.?|number|#)?|utr|rrn|txn\s*id)\s*[:.\-]?\s*([a-z0-9]{6,22})/i;
const VPA = /\b(?:to|from|by|at)\s+(?:vpa\s+)?([a-z0-9.\-_]+@[a-z]+)/i;
const MERCHANT = /\b(?:at|to|towards|info:?)\s+([A-Za-z][A-Za-z0-9&.\- ]{2,40}?)(?=\s+(?:on|via|ref|upi|avl|bal|\.|$))/;

const DATE_PATTERNS: Array<[RegExp, (m: RegExpExecArray) => string | null]> = [
  [/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/, (m) => isoFrom(+m[3], +m[2], +m[1])],
  [/\b(\d{1,2})[-\s]?([A-Za-z]{3})[-\s]?(\d{2,4})\b/, (m) => isoFrom(+m[3], monthIndex(m[2]), +m[1])],
];

const BANKS: Array<[RegExp, string]> = [
  [/\bhdfc\b/i, 'HDFC Bank'],
  [/\bsbi\b|state bank/i, 'SBI'],
  [/\bicici\b/i, 'ICICI Bank'],
  [/\baxis\b/i, 'Axis Bank'],
  [/\bkotak\b/i, 'Kotak Mahindra Bank'],
  [/\bpnb\b|punjab national/i, 'PNB'],
  [/\bbob\b|bank of baroda/i, 'Bank of Baroda'],
  [/\bcanara\b/i, 'Canara Bank'],
  [/\bunion bank\b/i, 'Union Bank'],
  [/\bidfc\b/i, 'IDFC FIRST Bank'],
  [/\byes bank\b/i, 'Yes Bank'],
  [/\bindusind\b/i, 'IndusInd Bank'],
];

function monthIndex(name: string): number {
  return ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(name.toLowerCase().slice(0, 3)) + 1;
}

function isoFrom(year: number, month: number, day: number): string | null {
  const y = year < 100 ? 2000 + year : year;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function detectChannel(text: string): TxnChannel {
  if (/\bupi\b|vpa|@[a-z]+/i.test(text)) return 'upi';
  if (/\bneft\b/i.test(text)) return 'neft';
  if (/\bimps\b/i.test(text)) return 'imps';
  if (/\brtgs\b/i.test(text)) return 'rtgs';
  if (/\batm\b|withdrawn/i.test(text)) return 'atm';
  if (/\bcard\b|pos\b/i.test(text)) return 'card';
  if (/net ?banking/i.test(text)) return 'netbanking';
  return 'other';
}

/**
 * Rule-based parser for Indian bank SMS/email alerts. Runs on the device for text the
 * user shares into Nexora, and in Edge Functions before any AI is used. Returns null for
 * OTP messages and for text that is not a transaction alert.
 */
export function parseBankAlert(text: string): ParsedBankAlert | null {
  if (!text || looksLikeOtp(text)) return null;
  const amountMatch = AMOUNT.exec(text);
  if (!amountMatch) return null;
  const amount = parseRupees(amountMatch[1]);
  if (amount === null || amount === 0) return null;

  const isDebit = DEBIT.test(text);
  const isCredit = CREDIT.test(text);
  if (!isDebit && !isCredit) return null;

  // "debited ... and credited to <payee>" is a debit for this user. Use the first verb.
  let direction: TxnDirection;
  if (isDebit && isCredit) {
    direction = text.search(DEBIT) < text.search(CREDIT) ? 'debit' : 'credit';
  } else {
    direction = isDebit ? 'debit' : 'credit';
  }

  let txnDate: string | null = null;
  for (const [re, fn] of DATE_PATTERNS) {
    const m = re.exec(text);
    if (m) {
      txnDate = fn(m);
      if (txnDate) break;
    }
  }

  const accountLast4 = ACCOUNT.exec(text)?.[1] ?? null;
  const reference = REF.exec(text)?.[1]?.toUpperCase() ?? null;
  const counterparty = VPA.exec(text)?.[1] ?? MERCHANT.exec(text)?.[1]?.trim() ?? null;
  const bank = BANKS.find(([re]) => re.test(text))?.[1] ?? null;

  const found = [accountLast4, txnDate, reference, counterparty, bank].filter(Boolean).length;
  const confidence = Math.min(0.55 + found * 0.08, 0.95);

  return { direction, amount, accountLast4, txnDate, reference, channel: detectChannel(text), counterparty, bank, confidence };
}
