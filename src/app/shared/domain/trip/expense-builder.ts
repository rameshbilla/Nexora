/**
 * Turns what the user entered on the Add Expense screens into the exact rows that are
 * stored: base-currency amount, per-payer amounts and per-participant shares. All rounding
 * happens here, once; balances later only add stored integers.
 */
import { PayerStatus, PaymentMethod, SplitMethod } from '../../models/trips';
import { convert, convertParts } from './money';
import { computeSplit, SplitParticipant, validatePayers } from './split';

export interface ExpenseDraftPayer {
  memberId: string;
  /** Original-currency minor units. */
  amount: number;
  status: PayerStatus;
  paidAt: string | null;
  method: PaymentMethod;
  reference: string | null;
}

export interface ExpenseDraft {
  amount: number;
  currency: string;
  baseCurrency: string;
  /** Units of base currency per 1 unit of `currency`. Must be "1" for the same currency. */
  fxRate: string;
  payers: ExpenseDraftPayer[];
  splitMethod: SplitMethod;
  /** In trip member order. For `exact`, values are original-currency minor units. */
  participants: SplitParticipant[];
}

export interface BuiltExpense {
  amount: number;
  amount_base: number;
  fx_rate: string;
  payers: Array<{ member_id: string; amount: number; amount_base: number; status: PayerStatus; paid_at: string | null; method: PaymentMethod; reference: string | null }>;
  splits: Array<{ member_id: string; input: number | null; share_base: number }>;
}

export type BuildResult = { ok: true; expense: BuiltExpense } | { ok: false; error: string };

export function buildExpense(d: ExpenseDraft): BuildResult {
  const same = d.currency.toUpperCase() === d.baseCurrency.toUpperCase();
  const rate = same ? '1' : d.fxRate;
  if (!Number.isSafeInteger(d.amount) || d.amount <= 0) return { ok: false, error: 'Enter an amount greater than zero.' };

  const payerError = validatePayers(d.amount, d.payers.map((p) => ({ memberId: p.memberId, amount: p.amount })), d.currency);
  if (payerError) return { ok: false, error: payerError };
  for (const p of d.payers) {
    if (p.status === 'paid' && !p.paidAt) return { ok: false, error: 'Enter when each payment was made, or mark it as not yet paid.' };
  }

  let amountBase: number;
  let payerBase: number[];
  try {
    amountBase = convert(d.amount, rate, d.currency, d.baseCurrency);
    payerBase = convertParts(d.payers.map((p) => p.amount), rate, d.currency, d.baseCurrency).parts;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? `Exchange rate: ${e.message}.` : 'Check the exchange rate.' };
  }
  if (amountBase <= 0) return { ok: false, error: 'The converted amount is zero. Check the exchange rate.' };

  let participants = d.participants;
  if (d.splitMethod === 'exact') {
    const originalSum = participants.reduce((s, p) => s + (p.value ?? 0), 0);
    if (originalSum !== d.amount) {
      const check = computeSplit(d.amount, 'exact', participants, d.currency);
      return { ok: false, error: check.ok ? 'Amounts do not add up to the total.' : check.error };
    }
    // Convert exact amounts as parts of the whole so they still add up after conversion.
    const parts = convertParts(participants.map((p) => p.value ?? 0), rate, d.currency, d.baseCurrency).parts;
    participants = participants.map((p, i) => ({ memberId: p.memberId, value: parts[i] }));
  }
  const split = computeSplit(amountBase, d.splitMethod, participants, d.baseCurrency);
  if (!split.ok) return split;

  return {
    ok: true,
    expense: {
      amount: d.amount,
      amount_base: amountBase,
      fx_rate: rate,
      payers: d.payers.map((p, i) => ({
        member_id: p.memberId,
        amount: p.amount,
        amount_base: payerBase[i],
        status: p.status,
        paid_at: p.status === 'paid' ? p.paidAt : null,
        method: p.method,
        reference: p.reference?.trim() || null,
      })),
      // Keep the user's original input (not the converted value) for exact splits.
      splits: split.lines.map((l, i) => ({ member_id: l.memberId, input: d.splitMethod === 'exact' ? (d.participants[i].value ?? 0) : l.input, share_base: l.share })),
    },
  };
}
