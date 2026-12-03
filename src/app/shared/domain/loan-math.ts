import { IsoDate, Loan, Paise } from '../models/domain';
import { addMonths, fromIsoDate, toIsoDate } from './dates';

/** Standard reducing-balance EMI: P·r·(1+r)^n / ((1+r)^n − 1), r monthly. */
export function emiFor(principal: Paise, annualRateBps: number, months: number): Paise {
  if (months <= 0) return 0;
  const r = annualRateBps / 10000 / 12;
  if (r === 0) return Math.round(principal / months);
  const f = Math.pow(1 + r, months);
  return Math.round((principal * r * f) / (f - 1));
}

/** Instalments already due on or before `today`, counted from the first EMI date. */
export function installmentsElapsed(loan: Loan, today: Date = new Date()): number {
  const first = fromIsoDate(firstEmiDate(loan));
  if (today < first) return 0;
  const months = (today.getFullYear() - first.getFullYear()) * 12 + (today.getMonth() - first.getMonth());
  const n = months + (today.getDate() >= loan.emi_day ? 1 : 0);
  return Math.min(Math.max(n, 0), loan.tenure_months);
}

export function remainingInstallments(loan: Loan, today: Date = new Date()): number {
  return loan.tenure_months - installmentsElapsed(loan, today);
}

export function firstEmiDate(loan: Loan): IsoDate {
  const start = fromIsoDate(loan.start_date);
  const first = addMonths(new Date(start.getFullYear(), start.getMonth(), 1), 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  first.setDate(Math.min(loan.emi_day, lastDay));
  return toIsoDate(first);
}

/** The next EMI date on or after `today`, or null when the loan has finished. */
export function nextEmiDate(loan: Loan, today: Date = new Date()): IsoDate | null {
  if (remainingInstallments(loan, today) <= 0) return null;
  const elapsed = installmentsElapsed(loan, today);
  return toIsoDate(addMonths(fromIsoDate(firstEmiDate(loan)), elapsed));
}

export function paidPercent(loan: Loan): number {
  if (loan.principal <= 0) return 0;
  return Math.round(((loan.principal - loan.outstanding) / loan.principal) * 100);
}

export interface LoanBreakup {
  /** EMIs counted as paid so far (by schedule). */
  paidEmis: number;
  principalPaid: Paise;
  interestPaid: Paise;
  /** Principal still owed after the paid EMIs (schedule estimate). */
  balance: Paise;
  /** Interest still to pay over the remaining EMIs. */
  interestLeft: Paise;
  totalInterest: Paise;
}

/**
 * Principal / interest split of a reducing-balance loan after `paidEmis` instalments,
 * following the standard amortisation schedule for the loan's EMI and rate.
 */
export function loanBreakup(principal: Paise, annualRateBps: number, emi: Paise, tenure: number, paidEmis: number): LoanBreakup {
  const r = annualRateBps / 10000 / 12;
  let bal = principal;
  let interestPaid = 0;
  let totalInterest = 0;
  let balanceAt = principal;
  for (let i = 1; i <= tenure && bal > 0; i++) {
    const interest = Math.round(bal * r);
    const pay = Math.min(emi, bal + interest);
    bal = Math.max(0, bal + interest - pay);
    totalInterest += interest;
    if (i <= paidEmis) interestPaid += interest;
    if (i === paidEmis) balanceAt = bal;
  }
  if (paidEmis <= 0) balanceAt = principal;
  return { paidEmis, principalPaid: principal - balanceAt, interestPaid, balance: balanceAt, interestLeft: totalInterest - interestPaid, totalInterest };
}

export interface PrepaymentResult {
  /** EMIs saved when the EMI stays the same and the tenure shrinks. */
  monthsSaved: number;
  interestSaved: Paise;
  newRemainingMonths: number;
}

/** Effect of paying `prepay` extra now on a balance `balance`, keeping the EMI unchanged. */
export function prepaymentEffect(balance: Paise, annualRateBps: number, emi: Paise, prepay: Paise): PrepaymentResult {
  const run = (start: Paise) => {
    const r = annualRateBps / 10000 / 12;
    let bal = start;
    let months = 0;
    let interest = 0;
    while (bal > 0 && months < 1200) {
      const i = Math.round(bal * r);
      if (emi <= i) return { months: Infinity, interest: Infinity };
      interest += i;
      bal = Math.max(0, bal + i - emi);
      months++;
    }
    return { months, interest };
  };
  const before = run(balance);
  const after = run(Math.max(0, balance - prepay));
  if (!Number.isFinite(before.months)) return { monthsSaved: 0, interestSaved: 0, newRemainingMonths: after.months };
  return { monthsSaved: before.months - after.months, interestSaved: Math.max(0, before.interest - after.interest), newRemainingMonths: after.months };
}
