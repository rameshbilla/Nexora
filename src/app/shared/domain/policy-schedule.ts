/**
 * Premium schedule for insurance / savings policies, and payment matching for policies and
 * loans. Pure functions: everything shown on the policy screens is derived here.
 */
import { InsurancePolicy, IsoDate, Loan, Message, Paise, PremiumFrequency, Transaction } from '../models/domain';
import { addMonths, fromIsoDate, toIsoDate } from './dates';
import { providerTokens } from './payment-matching';

const STEP_MONTHS: Record<PremiumFrequency, number> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12, single: 0 };
const PER_YEAR: Record<PremiumFrequency, number> = { monthly: 12, quarterly: 4, half_yearly: 2, yearly: 1, single: 0 };

/** "•••• 8756" — only the last 4 characters are ever shown. */
export function maskNumber(last4: string | null | undefined): string {
  return last4 ? `•••• ${last4}` : '—';
}

export type PolicyStatus = 'active' | 'premiums_complete' | 'matured' | 'expired' | 'overdue' | 'renewal_due';

export interface PremiumSchedule {
  /** Premium due dates from the start date up to the premium end (exclusive). */
  dueDates: IsoDate[];
  total: number;
  /** Instalments whose due date has passed (today included). */
  dueSoFar: number;
  /** Instalments not yet due. */
  remaining: number;
  /** Instalments that have a linked payment (counted by amount). */
  paid: number;
  /** Due instalments without a payment recorded (0 when no payments are linked at all). */
  missed: number;
  nextDue: IsoDate | null;
  premiumEnd: IsoDate | null;
  maturity: IsoDate | null;
  monthsToPremiumEnd: number | null;
  monthsToMaturity: number | null;
  totalPayable: Paise;
  paidAmount: Paise;
  pendingAmount: Paise;
  /** 0–100: share of instalments already due. */
  progressPct: number;
  status: PolicyStatus;
}

function monthsBetween(a: Date, b: Date): number {
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) - (b.getDate() < a.getDate() ? 1 : 0);
}

/**
 * Builds the premium schedule. Needs a start date; premiums run until `premium_end_date`,
 * else `maturity_date`, else `expiry_date`. Renewable cover (health / vehicle, no end date)
 * returns null: those are tracked by renewal date instead.
 */
export function premiumSchedule(p: InsurancePolicy, payments: readonly Transaction[], today: Date = new Date()): PremiumSchedule | null {
  const endIso = p.premium_end_date ?? p.maturity_date ?? p.expiry_date;
  if (!p.start_date || !endIso) return null;
  const start = fromIsoDate(p.start_date);
  const end = fromIsoDate(endIso);
  const step = STEP_MONTHS[p.premium_frequency];
  const dueDates: IsoDate[] = [];
  if (step === 0) dueDates.push(p.start_date);
  else for (let d = start, i = 0; d < end && i < 1200; i++, d = addMonths(start, i * step)) dueDates.push(toIsoDate(d));

  const todayIso = toIsoDate(today);
  const dueSoFar = dueDates.filter((d) => d <= todayIso).length;
  const paidAmount = payments.reduce((s, t) => s + t.amount, 0);
  const paid = p.premium > 0 ? Math.min(dueDates.length, Math.round(paidAmount / p.premium)) : 0;
  const missed = payments.length ? Math.max(0, dueSoFar - paid) : 0;
  const nextDue = dueDates.find((d) => d > todayIso) ?? null;
  const maturity = p.maturity_date ?? null;
  const totalPayable = p.premium * dueDates.length;

  let status: PolicyStatus = 'active';
  if (maturity && maturity <= todayIso) status = 'matured';
  else if (!maturity && p.expiry_date && p.expiry_date < todayIso) status = 'expired';
  else if (dueSoFar === dueDates.length) status = 'premiums_complete';
  else if (missed > 0) status = 'overdue';

  return {
    dueDates,
    total: dueDates.length,
    dueSoFar,
    remaining: dueDates.length - dueSoFar,
    paid,
    missed,
    nextDue,
    premiumEnd: endIso,
    maturity,
    monthsToPremiumEnd: end > today ? monthsBetween(today, end) : 0,
    monthsToMaturity: maturity ? Math.max(0, monthsBetween(today, fromIsoDate(maturity))) : null,
    totalPayable,
    paidAmount,
    // Premiums still to pay: those not yet due, plus any due ones with no payment recorded.
    pendingAmount: p.premium * (dueDates.length - dueSoFar + missed),
    progressPct: dueDates.length ? Math.round((dueSoFar / dueDates.length) * 100) : 0,
    status,
  };
}

/** Yearly cost of a policy's premium (single premium: the one payment). */
export function yearlyPremium(p: InsurancePolicy): Paise {
  return p.premium_frequency === 'single' ? p.premium : p.premium * PER_YEAR[p.premium_frequency];
}

export interface PaymentCandidate {
  transaction: Transaction;
  score: number;
  reasons: string[];
}

interface Target {
  amount: Paise;
  name: string;
  last4: string | null;
  number: string | null;
  kind: 'policy' | 'loan';
}

/**
 * Debit transactions that look like payments for a policy / loan, best first. Only
 * expenses are considered (never credits), and never transactions already linked elsewhere.
 * Signals: exact premium/EMI amount, insurer/lender name, policy/loan number, and the words
 * "premium"/"policy" or "emi"/"loan" in the payee, note or original message.
 */
export function findPaymentCandidates(target: Target, transactions: readonly Transaction[], messages: ReadonlyMap<string, Message> = new Map(), minScore = 60): PaymentCandidate[] {
  const tokens = providerTokens(target.name);
  const digits = (target.number ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return transactions
    .filter((t) => t.direction === 'debit' && t.status !== 'rejected' && !t.deleted_at && !t.linked_policy_id && !t.linked_loan_id)
    .map((t) => {
      const m = t.source_message_id ? messages.get(t.source_message_id) : undefined;
      const text = `${t.counterparty} ${t.description} ${t.reference ?? ''} ${m ? `${m.sender} ${m.subject} ${m.snippet}` : ''}`;
      const lower = text.toLowerCase();
      const compact = text.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const reasons: string[] = [];
      let score = 0;
      if (target.amount > 0 && t.amount === target.amount) {
        score += 45;
        reasons.push('same amount');
      } else if (target.amount > 0 && Math.abs(t.amount - target.amount) <= Math.max(100, Math.round(target.amount * 0.01))) {
        score += 25;
        reasons.push('similar amount');
      }
      if (tokens.some((tok) => lower.includes(tok))) {
        score += 35;
        reasons.push(target.kind === 'policy' ? 'insurer name' : 'lender name');
      }
      if (digits.length >= 6 && compact.includes(digits)) {
        score += 50;
        reasons.push('policy/account number');
      } else if (target.last4 && new RegExp(`(?:^|[^A-Z0-9])${target.last4}(?:[^A-Z0-9]|$)`, 'i').test(text)) {
        score += 25;
        reasons.push('last 4 digits');
      }
      const words = target.kind === 'policy' ? /\b(premium|policy|insurance|lic|renewal)\b/ : /\b(emi|loan|instal(?:l)?ment)\b/;
      if (words.test(lower)) {
        score += 15;
        reasons.push(target.kind === 'policy' ? 'premium payment' : 'EMI payment');
      }
      return { transaction: t, score, reasons };
    })
    .filter((c) => c.score >= minScore && c.reasons.some((r) => r !== 'same amount' && r !== 'similar amount'))
    .sort((a, b) => b.score - a.score || b.transaction.txn_at.localeCompare(a.transaction.txn_at));
}

export function policyTarget(p: InsurancePolicy): Target {
  return { amount: p.premium, name: p.insurer, last4: p.policy_no_last4, number: p.policy_number ?? null, kind: 'policy' };
}

export function loanTarget(l: Loan): Target {
  return { amount: l.emi_amount, name: l.lender, last4: l.account_last4, number: l.account_number ?? null, kind: 'loan' };
}

/**
 * Whether a debit is this loan's EMI by lender and amount: the lender's name appears in the
 * payee / note / SMS (also squeezed, as in "ACH D- TATACAPITALHSG") and the amount is the EMI
 * (within 1%, at least ₹1). Used when the bank's auto-debit SMS does not quote the loan account.
 */
export function matchesLoanEmi(l: Pick<Loan, 'lender' | 'emi_amount'>, t: Transaction, message: Message | undefined): boolean {
  if (t.direction !== 'debit' || l.emi_amount <= 0) return false;
  if (Math.abs(t.amount - l.emi_amount) > Math.max(100, Math.round(l.emi_amount * 0.01))) return false;
  const tokens = providerTokens(l.lender).filter((tok) => !/^(?:finance|financial|fin|housing|home|loans?|ltd)$/.test(tok));
  const words = tokens.length ? tokens : providerTokens(l.lender);
  if (!words.length) return false;
  const text = `${t.counterparty} ${t.description} ${t.reference ?? ''} ${message ? `${message.sender} ${message.subject} ${message.snippet}` : ''}`.toLowerCase().replace(/[^a-z0-9]/g, '');
  return words.every((w) => text.includes(w));
}

/**
 * Whether a transaction (or its original SMS / e-mail) is about this loan's account: the full
 * loan account number appears, or its last 4 digits appear together with a loan word ("loan",
 * "EMI", "instalment"). Last 4 digits equal to the user's own bank account (`ownLast4`) are
 * ignored, so "debited from A/c XX1234" never matches a loan ending 1234 by accident.
 */
export function matchesLoanAccount(l: Pick<Loan, 'account_last4' | 'account_number'>, t: Transaction, message: Message | undefined, ownLast4: string | null = null): boolean {
  const text = `${t.counterparty} ${t.description} ${t.reference ?? ''} ${message ? `${message.subject} ${message.snippet}` : ''}`;
  const full = (l.account_number ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (full.length >= 6 && text.replace(/[^A-Za-z0-9]/g, '').toUpperCase().includes(full)) return true;
  const last4 = l.account_last4 ?? (full.length >= 4 ? full.slice(-4) : null);
  if (!last4 || last4 === ownLast4) return false;
  if (!/\b(loan|emi|instal(?:l)?ments?|home ?loan|housing)\b/i.test(text)) return false;
  return new RegExp(`(?:^|[^A-Z0-9])[X*•.]*${last4}(?:[^A-Z0-9]|$)`, 'i').test(text);
}
