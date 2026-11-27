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
