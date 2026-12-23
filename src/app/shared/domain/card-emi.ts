/**
 * Credit card EMIs and what counts against a card's payable. Pure.
 *
 * A converted purchase stops counting in full; each instalment (principal + interest) counts from
 * its date, and the processing fee with the first one. The principal not yet billed still blocks
 * the card limit. Refunds credited to a card do not reduce the payable: only bill payments do.
 */
import { CardEmi, IsoDate, Paise, Transaction } from '../models/domain';
import { addMonths, fromIsoDate, toIsoDate } from './dates';
import { emiFor } from './loan-math';
import { parseCardPayment } from './card-statement';

export interface EmiInstallment {
  no: number;
  date: IsoDate;
  amount: Paise;
  principal: Paise;
  interest: Paise;
  /** Principal left after this instalment. */
  balance: Paise;
}

export const EMI_TENURES = [3, 6, 9, 12, 18, 24, 36, 48, 60] as const;

/** Standard EMI for the inputs (reducing balance; no-cost EMI = principal / months). */
export function suggestedEmi(principal: Paise, rateBps: number, months: number): Paise {
  return emiFor(principal, rateBps, months);
}

/** Monthly schedule. The last instalment clears what is left, so rounding never leaves a balance. */
export function emiSchedule(e: Pick<CardEmi, 'principal' | 'interest_rate_bps' | 'tenure_months' | 'emi_amount' | 'first_emi_date'>): EmiInstallment[] {
  const r = e.interest_rate_bps / 10000 / 12;
  const first = fromIsoDate(e.first_emi_date);
  const out: EmiInstallment[] = [];
  let bal = e.principal;
  for (let i = 0; i < e.tenure_months && bal > 0; i++) {
    const interest = Math.round(bal * r);
    const last = i === e.tenure_months - 1;
    let principal = last ? bal : Math.min(bal, Math.max(0, e.emi_amount - interest));
    if (principal <= 0 && !last) principal = 0;
    bal -= principal;
    out.push({ no: i + 1, date: toIsoDate(addMonths(first, i)), amount: principal + interest, principal, interest, balance: bal });
  }
  return out;
}

export interface EmiStatus {
  schedule: EmiInstallment[];
  /** Instalments whose date has come (all of them once closed early). */
  billedCount: number;
  /** Instalments + fee (+ the balance when closed early) that have reached the card bill. */
  billedAmount: Paise;
  /** Principal still to be billed: it blocks the card limit. */
  remaining: Paise;
  next: EmiInstallment | null;
  totalInterest: Paise;
  done: boolean;
}

export function emiStatus(e: CardEmi, today: IsoDate): EmiStatus {
  const schedule = emiSchedule(e);
  const cut = e.closed_on && e.closed_on <= today ? e.closed_on : today;
  const billed = schedule.filter((x) => x.date <= cut);
  let billedAmount = billed.reduce((s, x) => s + x.amount, 0);
  if (billed.length && e.processing_fee) billedAmount += e.processing_fee;
  let remaining = billed.length ? billed[billed.length - 1].balance : e.principal;
  const closed = !!e.closed_on && e.closed_on <= today;
  if (closed) {
    // Foreclosure bills the rest of the principal (and the fee, if no instalment had been billed).
    billedAmount += remaining + (billed.length ? 0 : e.processing_fee);
    remaining = 0;
  }
  const next = closed ? null : (schedule.find((x) => x.date > today) ?? null);
  return {
    schedule,
    billedCount: closed ? schedule.length : billed.length,
    billedAmount,
    remaining,
    next,
    totalInterest: schedule.reduce((s, x) => s + x.interest, 0),
    done: closed || remaining <= 0,
  };
}

/** How one EMI changes its card's payable and available limit today. */
export interface EmiEffect {
  /** The converted spend, no longer payable in full (0 when the spend is not counted on the card). */
  removed: Paise;
  billed: Paise;
  blocked: Paise;
}

export function emiEffect(e: CardEmi, spendCounted: boolean, today: IsoDate): EmiEffect {
  const s = emiStatus(e, today);
  return { removed: spendCounted ? e.principal : 0, billed: s.billedAmount, blocked: s.remaining };
}

const REFUND = /\b(?:refund(?:ed)?|reversal|reversed|revers(?:e|ing)|cash\s*back|chargeback|charge\s*back|reward|cancel(?:led|ed)?|return(?:ed)?)\b/i;
const PAYMENT = /\b(?:payment|pymt|paid|repayment|bill\s*pay|bbps|auto\s*-?\s*(?:pay|debit)|thank\s*(?:you|s)|cred\b)/i;

/**
 * Is this credit on a card a bill payment (it reduces the payable) rather than a refund /
 * cashback (it does not)? Marked "transfer between my own accounts" always counts as payment.
 */
export function isCardPaymentCredit(t: Pick<Transaction, 'direction' | 'counterparty' | 'description' | 'is_self_transfer'>, messageText = ''): boolean {
  if (t.direction !== 'credit') return false;
  if (t.is_self_transfer) return true;
  const text = `${t.counterparty} ${t.description} ${messageText}`;
  if (REFUND.test(text)) return false;
  return !!(messageText && parseCardPayment(messageText)) || PAYMENT.test(text);
}

export function emiError(v: { title: string; principal: Paise | null; rateBps: number | null; tenure: number | null; emi: Paise | null; firstDate: string }): string | null {
  if (!v.title.trim()) return 'Add what the EMI is for.';
  if (!v.principal || v.principal <= 0) return 'Enter the amount converted to EMI.';
  if (v.rateBps === null || v.rateBps < 0 || v.rateBps > 6000) return 'Interest must be between 0 and 60%.';
  if (!v.tenure || v.tenure < 1 || v.tenure > 84) return 'Months must be between 1 and 84.';
  if (!v.emi || v.emi <= 0) return 'Enter the monthly EMI.';
  if (v.emi * v.tenure < v.principal) return 'EMI × months is less than the amount: check the EMI.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.firstDate)) return 'Pick the first EMI date.';
  return null;
}
