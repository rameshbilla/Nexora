/**
 * Category learning. Pure.
 *
 * When the user sets a category on a transaction ("Swiggy → Food & Dining"), a rule keyed by
 * the payee is saved. New alerts from the same payee get that category automatically, and
 * earlier uncategorised ones from that payee are updated too.
 */
import { AutomationRule, Transaction } from '../models/domain';

/** Words that are not part of a payee's identity. */
const NOISE = /\b(?:upi|imps|neft|rtgs|pos|ecom|txn|payment|paid|to|from|via|ref|refno|pvt|ltd|private|limited|india|in|the|www|com|co)\b/g;

/**
 * Stable key for a payee: "Swiggy Bangalore", "SWIGGY*ORDER 1234" and "swiggy.in@icici" all
 * become "swiggy...". UPI ids keep the part before "@". Null for generic labels.
 */
export function payeeKey(counterparty: string | null | undefined): string | null {
  if (!counterparty) return null;
  let s = counterparty.toLowerCase().trim();
  if (s.includes('@')) s = s.split('@')[0];
  s = s
    .replace(/[^a-z ]+/g, ' ')
    .replace(NOISE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s || /^(?:credit|debit|cr|dr|shared bank alert|bank alert|alert|transfer|unknown|others?)$/.test(s)) return null;
  // First two words are enough to identify a merchant and tolerate branch / city suffixes.
  const key = s.split(' ').slice(0, 2).join(' ');
  return key.length >= 3 ? key : null;
}

/** Same payee: equal keys, or one is the other plus a branch / city word ("swiggy" vs "swiggy bangalore"). */
export function samePayee(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a === b || a.startsWith(b + ' ') || b.startsWith(a + ' ');
}

export interface CategoryRuleMatch {
  kind: 'category';
  payee: string;
}

export interface CategoryRuleAction {
  category_id: string;
}

export function isCategoryRule(r: AutomationRule): r is AutomationRule & { match: CategoryRuleMatch; action: CategoryRuleAction } {
  const m = r.match as Partial<CategoryRuleMatch> | null;
  const a = r.action as Partial<CategoryRuleAction> | null;
  return !!m && m.kind === 'category' && typeof m.payee === 'string' && !!a && typeof a.category_id === 'string';
}

/** Category learned for a payee, or null. The newest enabled rule wins. */
export function learnedCategory(rules: readonly AutomationRule[], counterparty: string | null | undefined): string | null {
  const key = payeeKey(counterparty);
  if (!key) return null;
  let best: (AutomationRule & { action: CategoryRuleAction }) | null = null;
  for (const r of rules) {
    if (r.deleted_at || !r.enabled || !isCategoryRule(r) || !samePayee(r.match.payee, key)) continue;
    // An exact payee beats a prefix match; then the newest rule wins.
    const exact = r.match.payee === key;
    const bestExact = !!best && (best.match as unknown as CategoryRuleMatch).payee === key;
    if (!best || (exact && !bestExact) || (exact === bestExact && r.updated_at > best.updated_at)) best = r;
  }
  return best?.action.category_id ?? null;
}

/** Other transactions from the same payee that have no category yet. */
export function sameUncategorisedPayee(txns: readonly Transaction[], source: Transaction): Transaction[] {
  const key = payeeKey(source.counterparty);
  if (!key) return [];
  return txns.filter((t) => t.id !== source.id && !t.deleted_at && !t.category_id && t.status !== 'rejected' && samePayee(payeeKey(t.counterparty), key));
}
