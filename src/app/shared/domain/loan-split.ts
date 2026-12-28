import { IsoDate, Loan, LoanSplit, LoanSplitMethod, LoanSplitPerson, Paise } from '../models/domain';
import { emiDates } from './loan-math';

/**
 * Splitting a loan between people (pure). The user pays the bank; everyone else owes the user
 * their part of each EMI from the split's start date. Weights are kept rather than amounts, so
 * the shares always add up to the EMI and the outstanding, to the paisa, even if those change.
 */

/** Divides `total` by weight; paise left over go to the largest remainders. */
export function allocate(total: Paise, weights: readonly number[]): Paise[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (rest <= 0) break;
    out[i]++;
    rest--;
  }
  return out;
}

export interface PersonShare {
  person: LoanSplitPerson;
  /** Part of each EMI. */
  emi: Paise;
  /** Part of what is still owed to the bank. */
  outstanding: Paise;
  /** Share of the EMIs that have come due since the split started. */
  due: Paise;
  /** What they have paid the user. */
  paid: Paise;
  /** due − paid: positive, they owe the user; negative, they paid ahead. Always 0 for the user. */
  balance: Paise;
}

export interface SplitView {
  shares: PersonShare[];
  /** EMIs that have come due since the split started. */
  emis: number;
  /** Total still to collect (people who paid ahead do not reduce what others owe). */
  toCollect: Paise;
  mine: PersonShare | null;
}

export function splitView(loan: Loan, split: LoanSplit, today: IsoDate): SplitView {
  const weights = split.people.map((p) => p.weight);
  const emi = allocate(loan.emi_amount, weights);
  const out = allocate(loan.outstanding, weights);
  const emis = emiDates(loan).filter((d) => d >= split.from && d <= today).length;
  const shares = split.people.map((person, i): PersonShare => {
    const due = emi[i] * emis;
    const paid = split.payments.filter((p) => p.person_id === person.id).reduce((s, p) => s + p.amount, 0);
    return { person, emi: emi[i], outstanding: out[i], due, paid, balance: person.self ? 0 : due - paid };
  });
  return { shares, emis, toCollect: shares.reduce((s, x) => s + Math.max(0, x.balance), 0), mine: shares.find((s) => s.person.self) ?? null };
}

/** The whole that the typed shares must add up to: 100% in basis points, or the EMI. */
export const splitTotal = (method: LoanSplitMethod, emi: Paise): number => (method === 'percent' ? 10_000 : emi);

/** What is wrong with a split, or null. `weight` null: not a valid number. */
export function splitError(method: LoanSplitMethod, people: readonly { name: string; self: boolean; weight: number | null }[], emi: Paise): string | null {
  if (people.length < 2) return 'Add at least one person to split with.';
  if (people.length > 20) return 'A loan can be split between 20 people at most.';
  const names = people.map((p) => p.name.trim().toLowerCase());
  if (names.some((n) => !n)) return 'Enter each person’s name.';
  if (names.some((n) => n.length > 60)) return 'Names can be 60 characters at most.';
  if (new Set(names).size !== names.length) return 'Two people have the same name. Add an initial to tell them apart.';
  if (method === 'equal') return null;
  if (people.some((p) => p.weight === null)) return method === 'percent' ? 'Enter each share as a percentage.' : 'Enter each share as an amount.';
  // The user may owe nothing (a loan taken for someone else); everyone else needs a share.
  if (people.some((p) => !p.self && p.weight === 0)) return 'Everyone else needs a share above zero.';
  const sum = people.reduce((s, p) => s + p.weight!, 0);
  const total = splitTotal(method, emi);
  if (sum === total) return null;
  const fmt = (n: number) => (method === 'percent' ? `${n / 100}%` : `₹${(n / 100).toLocaleString('en-IN')}`);
  return `Shares add up to ${fmt(sum)}, not ${fmt(total)}.`;
}
