/**
 * Trip balance engine. Deterministic integer arithmetic over stored records:
 *
 *   paid(m)    = Σ base amounts m paid, on live expenses whose payments are all marked paid
 *   share(m)   = Σ base split shares of m on those same expenses
 *   settled(m) = Σ completed settlements m paid − Σ completed settlements m received
 *   net(m)     = paid(m) − share(m) + settled(m)
 *
 * Positive net: m should receive money. Negative: m owes. Zero: settled.
 * Σ net(m) is exactly 0 for every trip, because every counted expense has payers and splits
 * that each sum to its base amount, and every settlement moves the same amount out and in.
 * Expenses whose records do not balance are excluded and reported in `issues`.
 */
import { SettlementStatus } from '../../models/trips';

export interface BalanceExpense {
  id: string;
  title?: string;
  amount_base: number;
  deleted_at?: string | null;
  payers: ReadonlyArray<{ member_id: string; amount_base: number; status: 'paid' | 'pending' }>;
  splits: ReadonlyArray<{ member_id: string; share_base: number }>;
}

export interface BalanceSettlement {
  id: string;
  from_member_id: string;
  to_member_id: string;
  amount_base: number;
  status: SettlementStatus;
}

export interface MemberBalance {
  memberId: string;
  /** Money this member paid towards counted expenses. */
  paid: number;
  /** This member's share of counted expenses. */
  share: number;
  /** Completed reimbursements this member paid to others. */
  settledOut: number;
  /** Completed reimbursements this member received. */
  settledIn: number;
  /** Positive: should receive. Negative: owes. */
  net: number;
  /** Recorded but not yet confirmed settlements (not counted in net). */
  pendingOut: number;
  pendingIn: number;
  /** This member's share of expenses that are recorded but not yet fully paid (not counted). */
  unpaidShare: number;
}

export interface BalanceSheet {
  members: MemberBalance[];
  /** Σ base amounts of counted (fully paid) expenses. */
  totalCounted: number;
  /** Σ base amounts of live expenses that still have a pending payer. */
  totalUnpaid: number;
  countedExpenseIds: string[];
  unpaidExpenseIds: string[];
  issues: { expenseId: string; problem: string }[];
}

export function isExpenseFullyPaid(e: BalanceExpense): boolean {
  return e.payers.length > 0 && e.payers.every((p) => p.status === 'paid');
}

/** Checks that an expense's payers and splits each add up exactly to its base amount. */
export function expenseIntegrity(e: BalanceExpense): string | null {
  if (!e.payers.length) return 'no payer';
  if (!e.splits.length) return 'no participants';
  const paid = e.payers.reduce((s, p) => s + p.amount_base, 0);
  const shared = e.splits.reduce((s, p) => s + p.share_base, 0);
  if (paid !== e.amount_base) return `payers total ${paid}, expected ${e.amount_base}`;
  if (shared !== e.amount_base) return `shares total ${shared}, expected ${e.amount_base}`;
  return null;
}

export function computeBalances(memberIds: readonly string[], expenses: readonly BalanceExpense[], settlements: readonly BalanceSettlement[]): BalanceSheet {
  const map = new Map<string, MemberBalance>();
  const row = (id: string) => {
    let b = map.get(id);
    if (!b) {
      b = { memberId: id, paid: 0, share: 0, settledOut: 0, settledIn: 0, net: 0, pendingOut: 0, pendingIn: 0, unpaidShare: 0 };
      map.set(id, b);
    }
    return b;
  };
  memberIds.forEach(row);

  const sheet: BalanceSheet = { members: [], totalCounted: 0, totalUnpaid: 0, countedExpenseIds: [], unpaidExpenseIds: [], issues: [] };
  const seen = new Set<string>();

  for (const e of expenses) {
    if (e.deleted_at || seen.has(e.id)) continue; // never count the same expense twice
    seen.add(e.id);
    const problem = expenseIntegrity(e);
    if (problem) {
      sheet.issues.push({ expenseId: e.id, problem });
      continue;
    }
    if (!isExpenseFullyPaid(e)) {
      sheet.totalUnpaid += e.amount_base;
      sheet.unpaidExpenseIds.push(e.id);
      for (const s of e.splits) row(s.member_id).unpaidShare += s.share_base;
      continue;
    }
    sheet.totalCounted += e.amount_base;
    sheet.countedExpenseIds.push(e.id);
    for (const p of e.payers) row(p.member_id).paid += p.amount_base;
    for (const s of e.splits) row(s.member_id).share += s.share_base;
  }

  const seenSettlements = new Set<string>();
  for (const s of settlements) {
    if (seenSettlements.has(s.id) || s.from_member_id === s.to_member_id || s.amount_base <= 0) continue;
    seenSettlements.add(s.id);
    if (s.status === 'completed') {
      row(s.from_member_id).settledOut += s.amount_base;
      row(s.to_member_id).settledIn += s.amount_base;
    } else if (s.status === 'pending') {
      row(s.from_member_id).pendingOut += s.amount_base;
      row(s.to_member_id).pendingIn += s.amount_base;
    }
  }

  for (const b of map.values()) b.net = b.paid - b.share + b.settledOut - b.settledIn;
  const order = new Map(memberIds.map((id, i) => [id, i]));
  sheet.members = [...map.values()].sort((a, b) => (order.get(a.memberId) ?? 1e9) - (order.get(b.memberId) ?? 1e9) || a.memberId.localeCompare(b.memberId));
  return sheet;
}

export interface SuggestedTransfer {
  from: string;
  to: string;
  amount: number;
}

/**
 * Who should pay whom so every balance reaches zero. Exact debtor/creditor matches are paired
 * first, then the largest debtor pays the largest creditor until everyone is settled. This
 * produces at most n−1 transfers (finding the guaranteed minimum is NP-hard). Ties are broken
 * by member order, so the result is stable. These are suggestions only, never payments.
 */
export function suggestSettlements(balances: ReadonlyArray<Pick<MemberBalance, 'memberId' | 'net'>>, order: readonly string[] = []): SuggestedTransfer[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  const byRank = (a: { id: string }, b: { id: string }) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.id.localeCompare(b.id);
  const debtors = balances.filter((b) => b.net < 0).map((b) => ({ id: b.memberId, amt: -b.net })).sort(byRank);
  const creditors = balances.filter((b) => b.net > 0).map((b) => ({ id: b.memberId, amt: b.net })).sort(byRank);
  const out: SuggestedTransfer[] = [];

  // 1. Exact matches settle two people with one payment.
  for (const d of debtors) {
    const c = creditors.find((x) => x.amt > 0 && x.amt === d.amt);
    if (c && d.amt > 0) {
      out.push({ from: d.id, to: c.id, amount: d.amt });
      c.amt = 0;
      d.amt = 0;
    }
  }

  // 2. Largest debtor pays largest creditor.
  const pick = (list: { id: string; amt: number }[]) => list.filter((x) => x.amt > 0).sort((a, b) => b.amt - a.amt || byRank(a, b))[0];
  for (;;) {
    const d = pick(debtors);
    const c = pick(creditors);
    if (!d || !c) break;
    const amount = Math.min(d.amt, c.amt);
    out.push({ from: d.id, to: c.id, amount });
    d.amt -= amount;
    c.amt -= amount;
  }
  // Stable display order: by payer, then receiver, in member order.
  return out.sort((a, b) => byRank({ id: a.from }, { id: b.from }) || byRank({ id: a.to }, { id: b.to }));
}

/** What `memberId` still owes `otherId` (positive) or is owed by them (negative), per the suggestions. */
export function pairOutstanding(transfers: readonly SuggestedTransfer[], memberId: string, otherId: string): number {
  return transfers.reduce((s, t) => s + (t.from === memberId && t.to === otherId ? t.amount : t.from === otherId && t.to === memberId ? -t.amount : 0), 0);
}
