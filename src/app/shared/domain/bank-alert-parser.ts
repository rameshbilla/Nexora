import { Paise, TxnChannel, TxnDirection } from '../models/domain';
import { parseRupees } from './money';
import { looksLikeOtp } from './otp';
import { cardOrAccountActivity, hasExecutedWording, nonTransactionReason } from './txn-filter';

export interface ParsedBankAlert {
  direction: TxnDirection;
  amount: Paise;
  accountLast4: string | null;
  txnDate: string | null;
  reference: string | null;
  channel: TxnChannel;
  counterparty: string | null;
  bank: string | null;
  /** "Avl Bal Rs 12,345" in the alert: the account balance right after this transaction. */
  balance: Paise | null;
  /** 0–1. Rules that found every field score higher. */
  confidence: number;
}

const AMOUNT = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;
/** SBI-style alerts without a currency word: "A/C X1234 debited by 50.0". */
const AMOUNT_BARE = /\b(?:debited|credited|deducted)\s+(?:by|for|with)\s+([\d,]+(?:\.\d{1,2})?)\b/i;
const ACCOUNT = /(?:a\/c|acct|account|card)(?:\s*no\.?)?\s*(?:ending\s*(?:with)?\s*)?[x*\s]*(\d{4})\b/i;
// Bare "sent"/"received" are not enough ("request received", "OTP sent"): they must be about money.
const MONEY = String.raw`(?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?`;
const DEBIT = new RegExp(String.raw`\b(debited|spent|withdrawn|withdrawal|paid|purchase|deducted|dr\b|sent\s+(?:rs\.?|inr|₹))|${MONEY}\s+(?:has\s+been\s+|was\s+)?sent\b`, 'i');
const CREDIT = new RegExp(
  String.raw`\b(credited|deposited|refunded|reversed|cr\b|received\s*[-:]?\s*(?:rs\.?|inr|₹)|you\s+have\s+received|received\s+(?:in|into)\s+your|refund\s+of\s+${MONEY}\s+(?:has\s+been\s+)?(?:credited|processed))|${MONEY}\s+(?:has\s+been\s+|was\s+|is\s+)?received\s+(?:in|into|from)\b`,
  'i',
);
const BALANCE = /\b(?:avl\.?\s*bal(?:ance)?|avbl\.?\s*bal(?:ance)?|available\s+bal(?:ance)?|a\/c\s+bal(?:ance)?|clear\s+bal(?:ance)?|bal(?:ance)?)\s*(?:is|:|-|of)?\s*:?\s*(?:rs\.?|inr|₹)\s*(-?[\d,]+(?:\.\d{1,2})?)/i;
const REF = /(?:ref(?:erence)?\s*(?:no\.?|number|#)?|utr|rrn|txn\s*id)\s*[:.\-]?\s*([a-z0-9]{6,22})/i;
const VPA = /\b(?:to|from|by|at)\s+(?:vpa\s+)?([a-z0-9.\-_]+@[a-z]+)/i;
const MERCHANT = /\b(?:at|to|towards|info:?)\s+([A-Za-z][A-Za-z0-9&.\- ]{2,40}?)(?=\s+(?:on|via|ref|upi|avl|bal|\.|$))/;

const DATE_PATTERNS: Array<[RegExp, (m: RegExpExecArray) => string | null]> = [
  // 2026-11-12 (card alerts: "on 2026-11-12:14:02:11")
  [/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/, (m) => isoFrom(+m[1], +m[2], +m[3])],
  [/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/, (m) => isoFrom(+m[3], +m[2], +m[1])],
  [/\b(\d{1,2})[-\s]?([A-Za-z]{3})[A-Za-z]*[-\s,]?(\d{2,4})\b/, (m) => isoFrom(+m[3], monthIndex(m[2]), +m[1])],
];

/** Dates written without a year ("25-Oct", "on 25 Oct", "on 25/10"): the year comes from when the SMS arrived. */
const DATE_NO_YEAR: Array<[RegExp, (m: RegExpExecArray) => [number, number] | null]> = [
  [/\b(\d{1,2})[-\s]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b(?![-\s,]?\d)/i, (m) => [monthIndex(m[2]), +m[1]]],
  [/\bon\s+(\d{1,2})[/-](\d{1,2})\b(?![/-]\d)/i, (m) => [+m[2], +m[1]]],
];

function withInferredYear(month: number, day: number, ref: Date): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  // An alert cannot describe the future: if this year's date is after the SMS, it is last year's.
  let y = ref.getFullYear();
  if (new Date(y, month - 1, day) > new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 1)) y -= 1;
  return isoFrom(y, month, day);
}

/**
 * When a transaction from an alert happened. The date written in the alert is used only when it
 * is plausible for when the message arrived (same day keeps the exact received time; otherwise up
 * to 45 days before). Without one, the time the SMS / email was RECEIVED, never the import time.
 */
export function resolveTxnAt(txnDate: string | null, receivedAt: string | null, now: Date = new Date()): string {
  const rec = receivedAt ? new Date(receivedAt) : null;
  if (txnDate) {
    const d = new Date(`${txnDate}T12:00:00`);
    if (!rec) return d.getTime() <= now.getTime() + 86_400_000 ? d.toISOString() : now.toISOString();
    const recDay = `${rec.getFullYear()}-${String(rec.getMonth() + 1).padStart(2, '0')}-${String(rec.getDate()).padStart(2, '0')}`;
    if (recDay === txnDate) return rec.toISOString();
    const daysBefore = (rec.getTime() - d.getTime()) / 86_400_000;
    if (daysBefore >= -1 && daysBefore <= 45) return d.toISOString();
  }
  return (rec ?? now).toISOString();
}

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
  [/\bequitas\b/i, 'Equitas Small Finance Bank'],
  [/\byes bank\b/i, 'Yes Bank'],
  [/\bindusind\b/i, 'IndusInd Bank'],
  [/\bau\s+(?:small\s+finance\s+)?bank\b|\bau\s+(?:credit\s+card|sfb)\b|\baubank\b/i, 'AU Small Finance Bank'],
  [/\bslice\b/i, 'slice'],
  [/\bone\s?card\b/i, 'OneCard'],
  [/\brbl\b/i, 'RBL Bank'],
  [/\bfederal\s+bank\b/i, 'Federal Bank'],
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
export function parseBankAlert(text: string, receivedAt: Date = new Date()): ParsedBankAlert | null {
  if (!text || looksLikeOtp(text)) return null;
  // Requests, mandates, blocked amounts, future/failed payments, bills and offers are not transactions.
  if (nonTransactionReason(text)) return null;
  // The balance must not be read as the transaction amount ("... Avl Bal Rs 5,000").
  const balMatch = BALANCE.exec(text);
  const amountText = balMatch ? text.slice(0, balMatch.index) + text.slice(balMatch.index + balMatch[0].length) : text;
  const amountMatch = AMOUNT_BARE.exec(amountText) && !AMOUNT.exec(amountText) ? AMOUNT_BARE.exec(amountText) : AMOUNT.exec(amountText);
  if (!amountMatch) return null;
  const amount = parseRupees(amountMatch[1]);
  if (amount === null || amount === 0) return null;

  const isCredit = CREDIT.test(text);
  // Card / account spends worded as "charged", "successfully processed", "executed" are debits.
  const isDebit = DEBIT.test(text) || (!isCredit && cardOrAccountActivity(text));
  if (!isDebit && !isCredit) return null;

  // "debited ... and credited to <payee>" is a debit for this user. Use the first verb.
  let direction: TxnDirection;
  if (isDebit && isCredit) {
    const d = text.search(DEBIT);
    direction = d >= 0 && d < text.search(CREDIT) ? 'debit' : 'credit';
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
  if (!txnDate) {
    for (const [re, fn] of DATE_NO_YEAR) {
      const m = re.exec(text);
      const md = m ? fn(m) : null;
      if (md) {
        txnDate = withInferredYear(md[0], md[1], receivedAt);
        if (txnDate) break;
      }
    }
  }

  const accountLast4 = ACCOUNT.exec(text)?.[1] ?? null;
  const reference = REF.exec(text)?.[1]?.toUpperCase() ?? null;
  const counterparty = VPA.exec(text)?.[1] ?? MERCHANT.exec(text)?.[1]?.trim() ?? null;
  const bank = BANKS.find(([re]) => re.test(text))?.[1] ?? null;

  const channel = detectChannel(text);
  // Card spend alerts never carry a reference number: the card's last 4 identifies them instead.
  const cardRef = channel === 'card' && accountLast4 ? accountLast4 : null;
  const found = [accountLast4, txnDate, reference ?? cardRef, counterparty, bank].filter(Boolean).length;
  // Without explicit "debited/credited/sent Rs" wording, never auto-confirm: send it to Review.
  const confidence = hasExecutedWording(text) ? Math.min(0.55 + found * 0.08, 0.95) : Math.min(0.5 + found * 0.05, 0.7);

  const balRaw = balMatch ? parseRupees(balMatch[1].replace(/^-/, '')) : null;
  const balance = balRaw === null ? null : balMatch![1].startsWith('-') ? -balRaw : balRaw;

  return { direction, amount, accountLast4, txnDate, reference, channel, counterparty, bank, balance, confidence };
}
