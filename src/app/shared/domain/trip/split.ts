/**
 * Expense splitting. Pure and deterministic: the same inputs always give the same paise.
 * Rounding differences are assigned by the largest-remainder method, ties going to the
 * participant listed first (callers pass participants in trip member order).
 */
import { SplitMethod } from '../../models/trips';
import { distribute, formatMoney } from './money';

export interface SplitParticipant {
  memberId: string;
  /**
   * Method input. exact: minor units owed; percent: basis points (12.5% = 1250);
   * shares: shares × 100 (1.5 shares = 150). Ignored for equal.
   */
  value?: number | null;
}

export interface SplitLine {
  memberId: string;
  input: number | null;
  share: number;
}

export type SplitResult = { ok: true; lines: SplitLine[] } | { ok: false; error: string };

export const PERCENT_TOTAL = 10_000; // 100.00%

export function computeSplit(total: number, method: SplitMethod, participants: readonly SplitParticipant[], currency = 'INR'): SplitResult {
  if (!Number.isSafeInteger(total) || total <= 0) return { ok: false, error: 'Enter an amount greater than zero.' };
  if (!participants.length) return { ok: false, error: 'Choose at least one person to share this expense.' };
  const ids = new Set(participants.map((p) => p.memberId));
  if (ids.size !== participants.length) return { ok: false, error: 'A person is listed twice in the split.' };

  switch (method) {
    case 'equal': {
      const shares = distribute(total, participants.map(() => 1));
      return { ok: true, lines: participants.map((p, i) => ({ memberId: p.memberId, input: null, share: shares[i] })) };
    }
    case 'exact': {
      const vals = participants.map((p) => p.value ?? 0);
      if (vals.some((v) => !Number.isSafeInteger(v) || v < 0)) return { ok: false, error: 'Amounts must be zero or more.' };
      const sum = vals.reduce((s, v) => s + v, 0);
      if (sum !== total) {
        const diff = total - sum;
        return { ok: false, error: diff > 0 ? `${formatMoney(diff, currency)} is still unassigned.` : `Amounts are ${formatMoney(-diff, currency)} more than the total.` };
      }
      return { ok: true, lines: participants.map((p, i) => ({ memberId: p.memberId, input: vals[i], share: vals[i] })) };
    }
    case 'percent': {
      const vals = participants.map((p) => p.value ?? 0);
      if (vals.some((v) => !Number.isSafeInteger(v) || v < 0)) return { ok: false, error: 'Percentages must be zero or more, with up to 2 decimals.' };
      const sum = vals.reduce((s, v) => s + v, 0);
      if (sum !== PERCENT_TOTAL) return { ok: false, error: `Percentages add up to ${(sum / 100).toFixed(2)}%. They must total 100%.` };
      const shares = distribute(total, vals);
      return { ok: true, lines: participants.map((p, i) => ({ memberId: p.memberId, input: vals[i], share: shares[i] })) };
    }
    case 'shares': {
      const vals = participants.map((p) => p.value ?? 0);
      if (vals.some((v) => !Number.isSafeInteger(v) || v <= 0)) return { ok: false, error: 'Every person needs a share greater than zero (up to 2 decimals).' };
      const shares = distribute(total, vals);
      return { ok: true, lines: participants.map((p, i) => ({ memberId: p.memberId, input: vals[i], share: shares[i] })) };
    }
  }
}

export interface PayerLine {
  memberId: string;
  amount: number;
}

/** Validates the people who paid: at least one, no duplicates, positive amounts summing to the total. */
export function validatePayers(total: number, payers: readonly PayerLine[], currency = 'INR'): string | null {
  if (!payers.length) return 'Choose who paid.';
  if (new Set(payers.map((p) => p.memberId)).size !== payers.length) return 'A person is listed twice as a payer.';
  if (payers.some((p) => !Number.isSafeInteger(p.amount) || p.amount <= 0)) return 'Each payer needs an amount greater than zero.';
  const sum = payers.reduce((s, p) => s + p.amount, 0);
  if (sum !== total) {
    const diff = total - sum;
    return diff > 0 ? `Payments are ${formatMoney(diff, currency)} short of the total.` : `Payments are ${formatMoney(-diff, currency)} more than the total.`;
  }
  return null;
}

/** "12.5" → 1250 basis points; null when invalid. */
export function percentToBps(input: string): number | null {
  const s = input.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  const v = Number(i) * 100 + Number(f.padEnd(2, '0'));
  return v <= PERCENT_TOTAL ? v : null;
}

/** "1.5" → 150 (shares ×100); null when invalid. */
export function sharesToUnits(input: string): number | null {
  const s = input.trim();
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  return Number(i) * 100 + Number(f.padEnd(2, '0'));
}
