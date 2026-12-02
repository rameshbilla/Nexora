/**
 * Monthly money report. Pure.
 *
 * Income, spending and savings for a month, compared with the month before, with the
 * category split, top payees, biggest spends and plain-language highlights.
 */
import { Budget, Expense, Paise, Transaction, TransactionCategory } from '../models/domain';
import { BudgetStatus, budgetStatuses } from './budget-status';
import { payeeKey } from './category-rules';
import { formatInr } from './money';
import { categoryWise, countable, monthSummary } from './summary';
import { isSameMonth } from './dates';

export interface ReportCategory {
  id: string | null;
  name: string;
  amount: Paise;
  previous: Paise;
  /** Change vs the month before, %; null when there was nothing before. */
  changePct: number | null;
  sharePct: number;
}

export interface ReportPayee {
  name: string;
  amount: Paise;
  count: number;
}

export interface MonthReport {
  month: Date;
  income: Paise;
  expenses: Paise;
  saved: Paise;
  /** Share of income kept; null without income. */
  savingsRate: number | null;
  previous: { income: Paise; expenses: Paise };
  expenseChangePct: number | null;
  incomeChangePct: number | null;
  dailyAverage: Paise;
  categories: ReportCategory[];
  payees: ReportPayee[];
  biggest: Transaction[];
  budgets: BudgetStatus[];
  transactionCount: number;
  highlights: string[];
}

function pctChange(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null;
}

export function buildMonthReport(
  month: Date,
  data: { transactions: readonly Transaction[]; expenses: readonly Expense[]; categories: readonly TransactionCategory[]; budgets?: readonly Budget[] },
  today: Date = new Date(),
): MonthReport {
  const m = new Date(month.getFullYear(), month.getMonth(), 1);
  const prev = new Date(m.getFullYear(), m.getMonth() - 1, 1);
  const cur = monthSummary(m, data.transactions, data.expenses);
  const before = monthSummary(prev, data.transactions, data.expenses);
  const income = cur.income;
  const expenses = cur.expenses;

  const now = categoryWise(m, data.transactions, data.expenses, data.categories);
  const was = categoryWise(prev, data.transactions, data.expenses, data.categories);
  const categories = now.map((c) => {
    const previous = was.find((w) => (w.category?.id ?? null) === (c.category?.id ?? null))?.amount ?? 0;
    return {
      id: c.category?.id ?? null,
      name: c.category?.name ?? 'Uncategorised',
      amount: c.amount,
      previous,
      changePct: pctChange(c.amount, previous),
      sharePct: expenses > 0 ? Math.round((c.amount / expenses) * 100) : 0,
    };
  });

  const inMonth = data.transactions.filter((t) => countable(t) && isSameMonth(new Date(t.txn_at), m));
  const debits = inMonth.filter((t) => t.direction === 'debit');
  const byPayee = new Map<string, ReportPayee>();
  for (const t of debits) {
    const key = payeeKey(t.counterparty) ?? 'other';
    const p = byPayee.get(key) ?? { name: key === 'other' ? 'Others' : (t.counterparty ?? 'Others'), amount: 0, count: 0 };
    p.amount += t.amount;
    p.count++;
    byPayee.set(key, p);
  }
  const payees = [...byPayee.values()].sort((a, b) => b.amount - a.amount).slice(0, 5);
  const biggest = [...debits].sort((a, b) => b.amount - a.amount).slice(0, 5);

  const isCurrent = m.getFullYear() === today.getFullYear() && m.getMonth() === today.getMonth();
  const days = isCurrent ? today.getDate() : new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const refDay = isCurrent ? today : new Date(m.getFullYear(), m.getMonth() + 1, 0, 12);
  const budgets = data.budgets ? budgetStatuses({ budgets: data.budgets, transactions: data.transactions, expenses: data.expenses, categories: data.categories }, refDay) : [];

  const saved = income - expenses;
  const savingsRate = income > 0 ? Math.round((saved / income) * 100) : null;
  const expenseChangePct = pctChange(expenses, before.expenses);

  const highlights: string[] = [];
  if (savingsRate !== null) highlights.push(saved >= 0 ? `You kept ${savingsRate}% of your income (${formatInr(saved)}).` : `You spent ${formatInr(-saved)} more than you earned.`);
  if (expenseChangePct !== null && Math.abs(expenseChangePct) >= 5)
    highlights.push(`Spending ${expenseChangePct > 0 ? 'rose' : 'fell'} ${Math.abs(expenseChangePct)}% compared with last month.`);
  const jump = categories.filter((c) => c.changePct !== null && c.changePct >= 30 && c.amount - c.previous >= 500_00).sort((a, b) => b.amount - b.previous - (a.amount - a.previous))[0];
  if (jump) highlights.push(`${jump.name} went up ${jump.changePct}% (${formatInr(jump.amount - jump.previous)} more).`);
  if (categories[0]) highlights.push(`Most spent on ${categories[0].name}: ${formatInr(categories[0].amount)} (${categories[0].sharePct}% of spending).`);
  const over = budgets.filter((b) => b.level === 'over');
  if (over.length) highlights.push(`Over budget in ${over.map((b) => b.name).join(', ')}.`);
  else if (budgets.length) highlights.push('Every budget stayed within its limit.');

  return {
    month: m,
    income,
    expenses,
    saved,
    savingsRate,
    previous: { income: before.income, expenses: before.expenses },
    expenseChangePct,
    incomeChangePct: pctChange(income, before.income),
    dailyAverage: days > 0 ? Math.round(expenses / days) : 0,
    categories,
    payees,
    biggest,
    budgets,
    transactionCount: inMonth.length,
    highlights,
  };
}
