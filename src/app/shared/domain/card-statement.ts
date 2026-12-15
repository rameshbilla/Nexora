/**
 * Credit card statement and payment SMS / emails. Pure.
 *
 * "HDFC Bank Credit Card XX1234 Statement: Total Amt Due Rs 12,345, Min Amt Due Rs 620,
 * Due Date 15-12-2026" becomes a credit card bill (so reminders, the calendar and Bills all
 * show it). "Payment of Rs 12,345 received towards your Credit Card XX1234" marks it paid.
 * Neither is income or an expense; the transaction filter already keeps them out of totals.
 */
import { IsoDate, Paise } from '../models/domain';
import { parseRupees } from './money';
import { detectBank } from './txn-label';
import { isCardBillPayment } from './txn-filter';

export interface CardStatement {
  cardLast4: string | null;
  bank: string | null;
  totalDue: Paise;
  minDue: Paise | null;
  dueDate: IsoDate;
}

export interface CardPaymentReceived {
  cardLast4: string | null;
  bank: string | null;
  amount: Paise;
}

const MONEY = String.raw`(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)`;
const CREDIT_CARD = /credit\s*card|\bcc\b|\bcard\b/i;
const CARD_LAST4 = /(?:card|cc)\s*(?:a\/c|account)?\s*(?:no\.?|number)?\s*(?:ending\s*(?:with|in)?)?\s*[x*•.\s]*(\d{4})\b/i;
const TOTAL_DUE = new RegExp(
  // "Amt due" / "Amount due" alone (not after "Min") is the total too: "Stmt for card XX1234: Amt due Rs 5,000".
  String.raw`(?:total\s*(?:amt\.?|amount)?\s*(?:due|payable)|total\s*outstanding|outstanding\s*(?:amt\.?|amount|balance)|statement\s*(?:amt\.?|amount|balance)|stmt\s*(?:amt\.?|amount|bal(?:ance)?)|bill\s*(?:amt\.?|amount)|(?<!min(?:imum)?\.?\s{0,2})(?:amt\.?|amount)\s*due|(?:payment|bill)\s+of)\s*(?:is|:|-|of)?\s*:?\s*` + MONEY,
  'i',
);
const MIN_DUE = new RegExp(String.raw`min(?:imum)?\.?\s*(?:amt\.?|amount)?\s*(?:due|payable)\s*(?:is|:|-|of)?\s*:?\s*` + MONEY, 'i');
const ANY_MONEY = new RegExp(MONEY, 'i');
const DUE_WORDS = /\b(?:due\s*(?:date|dt\.?|on|by)?|payable\s*(?:by|on|before)|pay\s*(?:by|before)|last\s*date)\s*(?:is|:|-|of)?\s*:?\s*/i;
const STATEMENT_WORDS = /statement|\bstmt\b|amt\.?\s*due|amount\s*due|total\s*due|min(?:imum)?\.?\s*(?:amt\.?|amount)?\s*due|is\s+due|due\s+date|payable\s+by/i;
const PAYMENT_RECEIVED =
  /(?:payment|paid|amount)\b.{0,60}?\b(?:received|credited|successful(?:ly)?|processed|realised|realized|posted)|received\s+(?:a\s+|your\s+)?payment|thank\s*(?:you|s)\s+for\s+(?:your\s+|the\s+)?payment/i;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(y: number, m: number, d: number): IsoDate | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const yy = y < 100 ? 2000 + y : y;
  return `${yy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** A due date is in the future (or just past): dates without a year take the next occurrence. */
function dueDateFrom(s: string, receivedAt: Date): IsoDate | null {
  let m = /^(20\d{2})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})(?:st|nd|rd|th)?[-\s]?([a-z]{3})[a-z]*[-\s,]*(\d{2,4})?/i.exec(s) ?? null;
  const mm = m ? MONTHS.indexOf(m[2].toLowerCase()) + 1 : 0;
  if (m && mm) {
    if (m[3]) return iso(+m[3], mm, +m[1]);
    let y = receivedAt.getFullYear();
    if (new Date(y, mm - 1, +m[1]) < new Date(receivedAt.getFullYear(), receivedAt.getMonth(), receivedAt.getDate() - 5)) y += 1;
    return iso(y, mm, +m[1]);
  }
  m = /^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s*(\d{4})/i.exec(s);
  if (m && MONTHS.includes(m[1].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  // "due on 15th" (day only): the next 15th on or after the message (a few days' grace).
  m = /^(\d{1,2})(?:st|nd|rd|th)\b/i.exec(s);
  if (m && +m[1] >= 1 && +m[1] <= 31) {
    const r = new Date(receivedAt.getFullYear(), receivedAt.getMonth(), +m[1]);
    if (r < new Date(receivedAt.getFullYear(), receivedAt.getMonth(), receivedAt.getDate() - 3)) r.setMonth(r.getMonth() + 1);
    return iso(r.getFullYear(), r.getMonth() + 1, r.getDate());
  }
  return null;
}

export function findDueDate(text: string, receivedAt: Date): IsoDate | null {
  const re = new RegExp(DUE_WORDS.source, 'gi');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const d = dueDateFrom(text.slice(m.index + m[0].length), receivedAt);
    if (d) return d;
  }
  return null;
}

/** Card a message is about: last 4 and bank (from the sender id first, then the text). */
function cardOf(text: string, sender?: string | null) {
  return { cardLast4: CARD_LAST4.exec(text)?.[1] ?? null, bank: detectBank(sender, text)?.name ?? null };
}

/** A credit card statement / bill-due message, or null. */
export function parseCardStatement(text: string, receivedAt: Date = new Date(), sender?: string | null): CardStatement | null {
  if (!text || !CREDIT_CARD.test(text) || !STATEMENT_WORDS.test(text) || PAYMENT_RECEIVED.test(text)) return null;
  if (/\botp\b|one[\s-]?time\s+password/i.test(text)) return null;
  const dueDate = findDueDate(text, receivedAt);
  if (!dueDate) return null;
  const totalRaw = TOTAL_DUE.exec(text)?.[1] ?? (/(?:is|are)\s+due|payable/i.test(text) ? ANY_MONEY.exec(text)?.[1] : undefined);
  const totalDue = totalRaw ? parseRupees(totalRaw) : null;
  if (totalDue === null) return null;
  const minRaw = MIN_DUE.exec(text)?.[1];
  const minDue = minRaw ? parseRupees(minRaw) : null;
  // A due date months away from the message is a misread.
  const days = (new Date(`${dueDate}T12:00:00`).getTime() - receivedAt.getTime()) / 86_400_000;
  if (days < -10 || days > 70) return null;
  return { ...cardOf(text, sender), totalDue, minDue: minDue !== null && minDue <= totalDue ? minDue : null, dueDate };
}

/** "Payment of Rs X received on your Credit Card XX1234", or null. */
export function parseCardPayment(text: string, sender?: string | null): CardPaymentReceived | null {
  if (!text) return null;
  // "Payment received on your Credit Card", "INR 5,000 credited to Card XX1234", "received for your slice bill".
  const known = /credit\s*card|\bcc\b|\w*card\b/i.test(text) && PAYMENT_RECEIVED.test(text);
  if (!known && !isCardBillPayment(text)) return null;
  if (/\b(?:failed|declined|unsuccessful|reversed|bounced|dishonou?red|refund|cash\s*back)\b/i.test(text)) return null;
  const raw = ANY_MONEY.exec(text)?.[1];
  const amount = raw ? parseRupees(raw) : null;
  if (!amount) return null;
  return { ...cardOf(text, sender), amount };
}

/**
 * Money that left a bank account to pay a credit card bill ("Rs 5,000 debited from A/c XX4521
 * towards Credit Card XX1234", "paid to CRED", "slice repayment"). The card spends were already
 * counted as expenses, so this is a transfer between the user's own accounts, not a new expense.
 */
const CARD_BILL_DEBIT =
  /\b(?:towards|for|to|of)\s+(?:your\s+)?(?:\w+\s+){0,3}(?:credit\s*card|cc)\s*(?:(?:no\.?\s*)?[x*•.\s]*\d{4}\s*)?(?:bill|payment|pymt|dues?|outstanding)?\b|\bcredit\s*card\s+(?:bill\s+)?(?:payment|pymt)\b|\bcc\s*(?:bill|payment|pymt)\b|\bcard\s+bill\s+(?:payment|pymt)\b|\bcred\s*club\b|\b(?:paid|sent|to)\s+(?:vpa\s+)?cred\b|\bcred\.(?:club|\w+)@|\b(?:slice|onecard|uni)\s+(?:card\s+)?(?:bill|repayment|dues?)\b/i;

export function isCardBillPaymentDebit(text: string): boolean {
  return CARD_BILL_DEBIT.test(text) && !/\b(?:refund|reversal|reversed|cash\s*back|failed|declined)\b/i.test(text);
}

/** A credit card message about an amount to pay (statement / due reminder), even if its format is not fully understood. */
export function looksLikeCardDue(text: string): boolean {
  return CREDIT_CARD.test(text) && /\b(?:due|payable|statement|stmt|pay\s+by|minimum|min\.?\s*amt)\b/i.test(text) && ANY_MONEY.test(text) && !PAYMENT_RECEIVED.test(text);
}
