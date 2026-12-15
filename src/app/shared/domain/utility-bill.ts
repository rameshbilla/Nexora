/**
 * Utility bill SMS / emails (electricity, water, gas, internet, DTH, postpaid). Pure.
 *
 * "TSSPDCL: Bill for USC No 112233445 is Rs.850.00, due date 20-12-2026" is a bill notice: the
 * matching bill in Nexora gets that amount and due date (or a new cycle is added). "Payment of
 * Rs 850 received for USC 112233445. Thank you" is a payment notice: that bill turns Paid.
 * Credit card statements and payments are handled in card-statement.ts, not here.
 */
import { BillType, IsoDate, Paise } from '../models/domain';
import { findDueDate } from './card-statement';
import { parseRupees } from './money';

export interface UtilityBillNotice {
  kind: 'bill';
  amount: Paise;
  dueDate: IsoDate | null;
  /** Consumer / service / account number as written (digits and letters only). */
  consumerRef: string | null;
  billType: BillType | null;
}

export interface UtilityPaymentNotice {
  kind: 'payment';
  amount: Paise;
  consumerRef: string | null;
  billType: BillType | null;
}

export type UtilityNotice = UtilityBillNotice | UtilityPaymentNotice;

const MONEY = String.raw`(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)`;
const ANY_MONEY = new RegExp(MONEY, 'i');
/** The bill amount when the message names it ("Bill Amt Rs 850", "amount payable Rs 850", "bill of Rs 850"). */
const BILL_AMOUNT = new RegExp(
  String.raw`(?:bill\s*(?:amt\.?|amount)|amount\s*(?:due|payable)|amt\.?\s*(?:due|payable)|net\s*(?:amt\.?|amount)?\s*payable|total\s*(?:amt\.?|amount)?\s*(?:due|payable)|bill\s+(?:of|for\s+rs)|current\s+(?:bill|dues?))\s*(?:is|:|-|of|for)?\s*:?\s*` + MONEY,
  'i',
);
/** "Consumer No 1234", "USC: 1122", "Service No.", "CA No", "K No", "A/c 5566", "Customer ID 77", "BP No", "IVRS 12". */
const CONSUMER = /\b(?:consumer|service|usc|uscno|scno|sc|ca|can|customer|cust|account|a\/c|acct|ac|k|bp|connection|conn|subscriber|sub|relationship|ivrs|rr|meter|landline|dsl|broadband|fixedline)\s*(?:no\.?|number|num|id|#)?\s*[:.\-]?\s*([A-Z0-9][A-Z0-9/\-]{3,24})/gi;
const CREDIT_CARD = /credit\s*card|\bcc\b|card\s*(?:no\.?\s*)?(?:ending|xx|[x*]{2,}\d{4})/i;
const BILL_WORDS = /\bbill\b|\bamount\s+(?:due|payable)\b|\bdue\s+(?:date|on|by)\b|\bpayable\s+(?:by|on|before)\b|\blast\s+date\b|\binvoice\b/i;
const PAYMENT_WORDS =
  /\b(?:payment|paid|amount)\b.{0,60}?\b(?:received|credited|successful(?:ly)?|realised|realized|posted|accepted|processed)\b|\breceived\s+(?:a\s+|your\s+)?payment\b|\bthank\s*(?:you|s)\s+for\s+(?:your\s+|the\s+)?payment\b|\b(?:recharge|bill\s+payment)\s+(?:of\s+(?:rs\.?|inr|₹)?\s*[\d,.]+\s+)?(?:is\s+|was\s+|has\s+been\s+)?successful\b/i;
const NOT_UTILITY = /\botp\b|one[\s-]?time\s+password|\b(?:failed|declined|unsuccessful|bounced|reversed)\b|\b(?:offer|cashback\s+up\s*to|discount|voucher|coupon)\b/i;

const TYPE_WORDS: Array<[BillType, RegExp]> = [
  ['electricity', /\belectricity\b|\bpower\b|\bdiscom\b|\bkwh\b|\bunits?\s+consumed\b|\b(?:ts|ap|e)spdcl\b|\bapepdcl\b|\bapcpdcl\b|\bbescom\b|\bhescom\b|\bmsedcl\b|\bmahavitaran\b|\btangedco\b|\btneb\b|\bkseb\b|\bbses\b|\btata\s*power\b|\badani\s*electricity\b|\bcesc\b|\bwbsedcl\b|\btpddl\b|\bpspcl\b|\buppcl\b|\bjvvnl\b|\bavvnl\b|\bjdvvnl\b|\bmpez\b|\bdhbvn\b|\buhbvn\b|\bnbpdcl\b|\bsbpdcl\b|\btorrent\s*power\b|\bcescom\b|\bgescom\b|\bmescom\b|\bbest\b.{0,20}\belectric/i],
  ['water', /\bwater\b|\bjal\s*board\b|\bhmwssb\b|\bbwssb\b|\bcmwssb\b|\bwssb\b|\bsewerage\b/i],
  ['gas', /\bpiped\s+gas\b|\bpng\b|\bgas\s+bill\b|\bigl\b|\bmahanagar\s+gas\b|\bmgl\b|\bgail\s+gas\b|\bgujarat\s+gas\b|\badani\s+gas\b|\bbhagyanagar\s+gas\b/i],
  ['internet', /\bbroadband\b|\bfib(?:er|re)\b|\binternet\b|\bwi-?fi\b|\bxstream\b|\bjiofiber\b|\bact\s+fibernet\b|\bhathway\b|\bftth\b|\bexcitel\b|\btikona\b/i],
  ['dth', /\bdth\b|\btata\s*(?:play|sky)\b|\bdish\s*tv\b|\bd2h\b|\bsun\s*direct\b|\bairtel\s+digital\s+tv\b/i],
  ['mobile_postpaid', /\bpostpaid\b|\bmobile\s+bill\b/i],
];

/** Digits and letters only, upper case: "USC-1122/33" → "USC112233". */
export function normalizeRef(ref: string): string {
  return ref.replace(/[^a-z0-9]/gi, '').toUpperCase();
}

/** Last 4 digits of a consumer number ("ABC1234567" → "4567"), or null when it has fewer than 4 digits. */
export function refLast4(ref: string | null | undefined): string | null {
  const digits = (ref ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

export function detectBillType(text: string): BillType | null {
  return TYPE_WORDS.find(([, re]) => re.test(text))?.[0] ?? null;
}

/** Every consumer / account reference written in the text (must contain digits). */
export function consumerRefs(text: string): string[] {
  const out: string[] = [];
  CONSUMER.lastIndex = 0;
  for (let m = CONSUMER.exec(text); m; m = CONSUMER.exec(text)) {
    const ref = normalizeRef(m[1]);
    if (/\d{3,}/.test(ref) && !out.includes(ref)) out.push(ref);
  }
  return out;
}

/** A utility bill or a payment towards one, or null for anything else. */
export function parseUtilityMessage(text: string, receivedAt: Date = new Date()): UtilityNotice | null {
  if (!text || NOT_UTILITY.test(text) || CREDIT_CARD.test(text)) return null;
  const billType = detectBillType(text);
  const refs = consumerRefs(text);
  // Must be about a utility: a known type, or a consumer number together with bill wording.
  if (!billType && !refs.length) return null;
  const consumerRef = refs[0] ?? null;

  if (PAYMENT_WORDS.test(text)) {
    const raw = ANY_MONEY.exec(text)?.[1];
    const amount = raw ? parseRupees(raw) : null;
    return amount ? { kind: 'payment', amount, consumerRef, billType } : null;
  }

  if (!BILL_WORDS.test(text)) return null;
  const raw = BILL_AMOUNT.exec(text)?.[1] ?? ANY_MONEY.exec(text)?.[1];
  const amount = raw ? parseRupees(raw) : null;
  if (!amount) return null;
  const dueDate = findDueDate(text, receivedAt);
  // A due date months away from the message is a misread.
  if (dueDate) {
    const days = (new Date(`${dueDate}T12:00:00`).getTime() - receivedAt.getTime()) / 86_400_000;
    if (days < -15 || days > 75) return { kind: 'bill', amount, dueDate: null, consumerRef, billType };
  }
  return { kind: 'bill', amount, dueDate, consumerRef, billType };
}
