/**
 * Savings goals progress and net worth. Pure.
 */
import { BankAccount, Loan, NetWorthCategory, NetWorthItem, Paise, SavingsGoal } from '../models/domain';
import { fromIsoDate } from './dates';

// ---------------------------------------------------------------- savings goals

export type GoalState = 'done' | 'on_track' | 'behind' | 'overdue' | 'no_date';

export interface GoalProgress {
  goal: SavingsGoal;
  pct: number;
  left: Paise;
  /** Whole months until the target date (at least 1 while it is in the future). */
  monthsLeft: number | null;
  /** Save this much a month to reach the target on time. */
  perMonth: Paise | null;
  state: GoalState;
}

export function goalProgress(goal: SavingsGoal, today: Date = new Date()): GoalProgress {
  const left = Math.max(0, goal.target_amount - goal.saved_amount);
  const pct = goal.target_amount > 0 ? Math.min(100, Math.round((goal.saved_amount / goal.target_amount) * 100)) : 0;
  if (left === 0) return { goal, pct: 100, left: 0, monthsLeft: null, perMonth: null, state: 'done' };
  if (!goal.target_date) return { goal, pct, left, monthsLeft: null, perMonth: null, state: 'no_date' };

  const target = fromIsoDate(goal.target_date);
  if (target < new Date(today.getFullYear(), today.getMonth(), today.getDate())) return { goal, pct, left, monthsLeft: 0, perMonth: left, state: 'overdue' };
  const months = Math.max(1, (target.getFullYear() - today.getFullYear()) * 12 + (target.getMonth() - today.getMonth()) + (target.getDate() >= today.getDate() ? 0 : -1) + 1);
  // On track: saved at least the straight-line share of the target for the time passed.
  const start = new Date(goal.created_at || today.toISOString());
  const total = Math.max(1, target.getTime() - start.getTime());
  const expected = goal.target_amount * Math.min(1, Math.max(0, (today.getTime() - start.getTime()) / total));
  return { goal, pct, left, monthsLeft: months, perMonth: Math.ceil(left / months), state: goal.saved_amount + 1 >= expected * 0.9 ? 'on_track' : 'behind' };
}

// ---------------------------------------------------------------- net worth

export interface NetWorthLine {
  id: string;
  label: string;
  detail: string;
  value: Paise;
  /** 'auto' lines come from SMS / cards / loans / goals; 'manual' ones the user entered. */
  source: 'auto' | 'manual';
  category: string;
  link: string | null;
}

export interface NetWorth {
  assets: NetWorthLine[];
  liabilities: NetWorthLine[];
  totalAssets: Paise;
  totalLiabilities: Paise;
  netWorth: Paise;
}

export const NET_WORTH_CATEGORIES: Record<NetWorthCategory, { label: string; kind: 'asset' | 'liability'; icon: string }> = {
  fd: { label: 'Fixed deposit', kind: 'asset', icon: 'lock-closed-outline' },
  mutual_fund: { label: 'Mutual funds', kind: 'asset', icon: 'trending-up-outline' },
  stocks: { label: 'Stocks', kind: 'asset', icon: 'stats-chart-outline' },
  gold: { label: 'Gold', kind: 'asset', icon: 'diamond-outline' },
  property: { label: 'Property', kind: 'asset', icon: 'home-outline' },
  pf: { label: 'PF / PPF / NPS', kind: 'asset', icon: 'shield-outline' },
  cash: { label: 'Cash', kind: 'asset', icon: 'cash-outline' },
  lent: { label: 'Money lent', kind: 'asset', icon: 'arrow-redo-outline' },
  vehicle: { label: 'Vehicle', kind: 'asset', icon: 'car-outline' },
  borrowed: { label: 'Money borrowed', kind: 'liability', icon: 'arrow-undo-outline' },
  other: { label: 'Other', kind: 'asset', icon: 'ellipsis-horizontal-outline' },
};

export function netWorth(input: {
  accounts: readonly BankAccount[];
  /** Latest balance quoted by the bank in SMS, per account id. */
  balances: ReadonlyMap<string, Paise>;
  /** Estimated amount due per credit card id. */
  cardDues: ReadonlyMap<string, Paise>;
  loans: readonly Loan[];
  goals: readonly SavingsGoal[];
  items: readonly NetWorthItem[];
}): NetWorth {
  const assets: NetWorthLine[] = [];
  const liabilities: NetWorthLine[] = [];
  const live = input.accounts.filter((a) => !a.deleted_at && a.is_own);

  // Bank balances. A debit card and its savings account report the same balance: count it once.
  const counted = new Set<string>();
  for (const a of [...live].sort((x, y) => (x.account_type === 'debit_card' ? 1 : 0) - (y.account_type === 'debit_card' ? 1 : 0))) {
    if (a.account_type === 'credit_card' || a.account_type === 'cash') continue;
    const bal = input.balances.get(a.id);
    if (bal === undefined) continue;
    const acct = (a.account_type === 'debit_card' ? a.account_last4 : a.last4)?.toUpperCase() ?? `id:${a.id}`;
    const key = `${a.bank_name.toLowerCase()}:${acct}`;
    if (counted.has(key)) continue;
    counted.add(key);
    assets.push({ id: `acct:${a.id}`, label: a.bank_name, detail: `A/c ••${acct.startsWith('id:') ? a.last4 : acct} · balance from bank SMS`, value: Math.max(0, bal), source: 'auto', category: 'bank', link: a.account_type === 'debit_card' ? `/finance/cards/${a.id}` : '/finance/accounts' });
  }
  for (const g of input.goals) {
    if (g.deleted_at || g.saved_amount <= 0) continue;
    assets.push({ id: `goal:${g.id}`, label: g.name, detail: 'Savings goal', value: g.saved_amount, source: 'auto', category: 'goal', link: '/finance/budgets' });
  }
  for (const c of live.filter((a) => a.account_type === 'credit_card')) {
    const due = input.cardDues.get(c.id) ?? 0;
    if (due > 0) liabilities.push({ id: `card:${c.id}`, label: `${c.bank_name} card ••${c.last4}`, detail: 'Credit card due (estimated)', value: due, source: 'auto', category: 'card', link: `/finance/cards/${c.id}` });
  }
  for (const l of input.loans) {
    if (l.deleted_at || l.status === 'rejected' || l.outstanding <= 0) continue;
    liabilities.push({ id: `loan:${l.id}`, label: l.lender, detail: `Loan${l.account_last4 ? ' ••' + l.account_last4 : ''} outstanding`, value: l.outstanding, source: 'auto', category: 'loan', link: `/finance/loans/${l.id}` });
  }
  for (const i of input.items) {
    if (i.deleted_at) continue;
    const line: NetWorthLine = { id: i.id, label: i.name, detail: NET_WORTH_CATEGORIES[i.category]?.label ?? 'Other', value: i.value, source: 'manual', category: i.category, link: null };
    (i.kind === 'asset' ? assets : liabilities).push(line);
  }
  const totalAssets = assets.reduce((s, x) => s + x.value, 0);
  const totalLiabilities = liabilities.reduce((s, x) => s + x.value, 0);
  return { assets: assets.sort((a, b) => b.value - a.value), liabilities: liabilities.sort((a, b) => b.value - a.value), totalAssets, totalLiabilities, netWorth: totalAssets - totalLiabilities };
}
