/**
 * Monthly budgets with alerts. Pure.
 *
 * A budget repeats every month: the newest budget row for a category whose month is on or
 * before the month being viewed applies (so a limit set in October still applies in
 * December until it is changed). Spending is the same "expenses" the Finance screens count.
 */
import { Budget, Expense, Paise, Transaction, TransactionCategory } from '../models/domain';
import { toIsoDate } from './dates';
import { formatInr } from './money';
import { categoryWise, monthSummary } from './summary';

export type BudgetLevel = 'ok' | 'warn' | 'over';

export interface BudgetStatus {
  budget: Budget;
  name: string;
  spent: Paise;
  limit: Paise;
  /** Rounded, may exceed 100. */
  pct: number;
  level: BudgetLevel;
  /** Left to spend this month (negative when over). */
  left: Paise;
  /** Spend per remaining day that keeps within the limit (0 when over). */
  perDayLeft: Paise;
}

/** Budgets in force for a month: newest row per category on or before that month. */
export function activeBudgets(budgets: readonly Budget[], month: Date): Budget[] {
  const monthIso = toIsoDate(new Date(month.getFullYear(), month.getMonth(), 1));
  const latest = new Map<string, Budget>();
  for (const b of budgets) {
    if (b.deleted_at || b.month > monthIso) continue;
    const key = b.category_id ?? 'all';
    const cur = latest.get(key);
    if (!cur || b.month > cur.month) latest.set(key, b);
  }
  return [...latest.values()];
}

export function budgetStatuses(
  input: { budgets: readonly Budget[]; transactions: readonly Transaction[]; expenses: readonly Expense[]; categories: readonly TransactionCategory[] },
  today: Date = new Date(),
): BudgetStatus[] {
  const month = new Date(today.getFullYear(), today.getMonth(), 1);
  const byCat = categoryWise(month, input.transactions, input.expenses, input.categories);
  const total = monthSummary(month, input.transactions, input.expenses).expenses;
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const daysLeft = Math.max(1, daysInMonth - today.getDate() + 1);

  return activeBudgets(input.budgets, month)
    .map((b) => {
      const spent = b.category_id ? (byCat.find((c) => c.category?.id === b.category_id)?.amount ?? 0) : total;
      const pct = b.limit_amount > 0 ? Math.round((spent / b.limit_amount) * 100) : 0;
      const level: BudgetLevel = pct >= 100 ? 'over' : pct >= b.alert_at_pct ? 'warn' : 'ok';
      const left = b.limit_amount - spent;
      const name = b.category_id ? (input.categories.find((c) => c.id === b.category_id)?.name ?? 'Category') : 'All spending';
      return { budget: b, name, spent, limit: b.limit_amount, pct, level, left, perDayLeft: left > 0 ? Math.floor(left / daysLeft) : 0 };
    })
    .sort((a, b) => b.pct - a.pct);
}

/** One alert per budget, month and level: "warn" at the alert %, "over" at 100%. */
export function budgetAlertKey(s: BudgetStatus, today: Date = new Date()): string | null {
  if (s.level === 'ok') return null;
  return `${s.budget.category_id ?? 'all'}:${today.getFullYear()}-${today.getMonth() + 1}:${s.level}`;
}

export function budgetAlertText(s: BudgetStatus): { title: string; body: string } {
  return s.level === 'over'
    ? { title: `${s.name} budget exceeded`, body: `${formatInr(s.spent)} spent of ${formatInr(s.limit)} this month (over by ${formatInr(-s.left)}).` }
    : { title: `${s.name} budget ${s.pct}% used`, body: `${formatInr(s.spent)} of ${formatInr(s.limit)} spent. ${formatInr(s.left)} left, about ${formatInr(s.perDayLeft)} a day.` };
}
