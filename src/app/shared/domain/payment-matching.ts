import { Bill, Transaction } from '../models/domain';
import { daysBetween, fromIsoDate } from './dates';

export interface MatchCandidate {
  transaction: Transaction;
  score: number;
  reasons: string[];
}

/** Provider names reduced to comparable tokens: "BSES Rajdhani Power Ltd" → ["bses", "rajdhani", "power"]. */
export function providerTokens(name: string): string[] {
  const stop = new Set(['ltd', 'limited', 'pvt', 'private', 'the', 'india', 'co', 'company', 'services', 'and', 'bank', 'credit', 'card', 'bill', 'payment']);
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !stop.has(t));
}

/**
 * Deterministic bill ↔ transaction matching.
 *
 * A candidate must be a confirmed debit within 10 days before / 5 days after the due date
 * and within ±2% of the expected amount. Scoring then rewards exact amount, provider name
 * overlap and consumer reference. The caller decides what to do with the score; a match is
 * only treated as payment after the user confirms it unless the score is `>= AUTO_MATCH_SCORE`
 * AND the amount is exact AND the provider matches.
 */
export const AUTO_MATCH_SCORE = 90;

/**
 * `textOf`: extra text for a transaction (its original SMS / e-mail), searched for the provider and consumer number.
 * `consumerNumber`: the full consumer number kept on the phone, when known.
 */
export function findPaymentCandidates(bill: Bill, transactions: readonly Transaction[], textOf: (t: Transaction) => string = () => '', consumerNumber: string | null = null): MatchCandidate[] {
  const fullRef = consumerNumber ? consumerNumber.replace(/[^a-z0-9]/gi, '').toLowerCase() : '';
  const due = fromIsoDate(bill.due_date);
  const tokens = providerTokens(bill.provider);
  const tolerance = Math.max(100, Math.round(bill.expected_amount * 0.02));

  return transactions
    .filter((t) => t.direction === 'debit' && t.status === 'confirmed' && !t.deleted_at && !t.is_self_transfer)
    .map((t) => {
      const reasons: string[] = [];
      let score = 0;
      const dayGap = daysBetween(due, new Date(t.txn_at));
      if (dayGap < -10 || dayGap > 5) return null;
      const diff = Math.abs(t.amount - bill.expected_amount);
      if (diff > tolerance) return null;

      if (diff === 0) {
        score += 45;
        reasons.push('Exact amount');
      } else {
        score += 25;
        reasons.push('Amount within 2%');
      }

      const haystack = `${t.counterparty} ${t.description} ${t.reference ?? ''} ${textOf(t)}`.toLowerCase();
      const hits = tokens.filter((tok) => haystack.includes(tok)).length;
      if (tokens.length && hits > 0) {
        score += hits === tokens.length ? 35 : 20;
        reasons.push('Provider name matches');
      }

      if (fullRef.length >= 4 && haystack.replace(/[^a-z0-9]/g, '').includes(fullRef)) {
        score += 35;
        reasons.push('Full consumer number matches');
      } else if (bill.consumer_ref_last4 && haystack.includes(bill.consumer_ref_last4)) {
        score += 15;
        reasons.push('Consumer number matches');
      }

      score += Math.max(0, 5 - Math.abs(dayGap));
      return { transaction: t, score: Math.min(score, 100), reasons };
    })
    .filter((c): c is MatchCandidate => c !== null)
    .sort((a, b) => b.score - a.score);
}

/** True only for the strictest case: high score, exact amount and the provider (or full consumer number) matching. */
export function canAutoMatch(bill: Bill, candidate: MatchCandidate): boolean {
  const exact = candidate.transaction.amount === bill.expected_amount;
  return (exact && candidate.score >= AUTO_MATCH_SCORE && candidate.reasons.includes('Provider name matches')) || (exact && candidate.reasons.includes('Full consumer number matches'));
}
