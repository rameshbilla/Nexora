import { Budget, Expense, IsoDate, Paise, Task, TaskCategory, TaskCompletion, Transaction } from '../models/domain';
import { activeBudgets } from './budget-status';
import { DueEvent } from './calendar-events';
import { addDaysIso } from './day-math';
import { formatInr } from './money';
import { MoneyEntry } from './money-manager';
import { monthSummary } from './summary';
import { TASK_CATEGORIES } from './tasks';

/**
 * Reports (pure): upcoming payments, task completion, budget history and the weekly summary.
 * Every figure comes from the user's own records; nothing is forecast.
 */

// ---------------------------------------------------------------- upcoming payments

export interface UpcomingReport {
  /** Not paid and already past due. */
  overdue: DueEvent[];
  /** Due from today to the end of the range, soonest first, by week. */
  weeks: Array<{ label: string; from: IsoDate; items: DueEvent[]; total: Paise }>;
  total: Paise;
  overdueTotal: Paise;
  count: number;
  /** Items without an amount (renewals, documents...). */
  noAmount: number;
  /** Money coming to you in the range or overdue (lending collections, policy maturities). */
  toReceive: DueEvent[];
  toReceiveTotal: Paise;
}

/** Money coming in rather than going out: collections of money lent, policy maturities. */
export function isIncoming(e: DueEvent): boolean {
  return (e.kind === 'lending' && e.title.startsWith('Collect from')) || e.id.startsWith('pm-');
}

/** Payments and renewals due in the next `days` days, plus overdue ones, grouped by week. */
export function upcomingReport(events: readonly DueEvent[], today: IsoDate, days: number): UpcomingReport {
  const end = addDaysIso(today, days - 1);
  const open = events.filter((e) => e.status !== 'paid');
  const inRange = (e: DueEvent) => e.date >= today && e.date <= end;
  const byDate = (a: DueEvent, b: DueEvent) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
  const toReceive = open.filter((e) => isIncoming(e) && (e.status === 'overdue' || inRange(e))).sort(byDate);
  const out = open.filter((e) => !isIncoming(e));
  const overdue = out.filter((e) => e.status === 'overdue').sort(byDate);
  const ahead = out.filter(inRange).sort(byDate);
  const weeks: UpcomingReport['weeks'] = [];
  for (let i = 0; i * 7 < days; i++) {
    const from = addDaysIso(today, i * 7);
    const to = addDaysIso(today, Math.min(days, (i + 1) * 7) - 1);
    const items = ahead.filter((e) => e.date >= from && e.date <= to);
    if (items.length) weeks.push({ label: i === 0 ? 'Next 7 days' : `${short(from)} – ${short(to)}`, from, items, total: sum(items) });
  }
  return { overdue, weeks, total: sum(ahead), overdueTotal: sum(overdue), count: ahead.length, noAmount: ahead.filter((e) => e.amount === null).length, toReceive, toReceiveTotal: sum(toReceive) };
}

export function upcomingCsv(r: UpcomingReport): string[][] {
  const rows = [['Date', 'Item', 'Details', 'Amount (INR)', 'Status']];
  for (const e of [...r.overdue, ...r.weeks.flatMap((w) => w.items)]) rows.push([e.date, e.title, e.subtitle, e.amount === null ? '' : (e.amount / 100).toFixed(2), e.status]);
  for (const e of r.toReceive) rows.push([e.date, e.title, e.subtitle, e.amount === null ? '' : (e.amount / 100).toFixed(2), `to receive (${e.status})`]);
  return rows;
}

export function upcomingText(r: UpcomingReport, days: number): string {
  const lines = [`Payments due in the next ${days} days: ${formatInr(r.total)} (${r.count} item${r.count === 1 ? '' : 's'})`];
  if (r.overdue.length) lines.push(`Overdue: ${formatInr(r.overdueTotal)} (${r.overdue.length})`);
  for (const w of r.weeks) {
    lines.push('', `${w.label}: ${formatInr(w.total)}`);
    for (const e of w.items) lines.push(`• ${short(e.date)} ${e.title}${e.amount !== null ? ' – ' + formatInr(e.amount) : ''}`);
  }
  if (r.toReceive.length) lines.push('', `To receive: ${formatInr(r.toReceiveTotal)} (${r.toReceive.length})`);
  return lines.join('\n');
}

// ---------------------------------------------------------------- tasks

export interface TaskReport {
  done: number;
  /** Done on or before the date it was due. */
  onTime: number;
  /** Done after the date it was due. */
  late: number;
  /** Done tasks that had no date. */
  undated: number;
  /** Per day of the range, oldest first. */
  byDay: Array<{ date: IsoDate; label: string; count: number }>;
  byCategory: Array<{ category: TaskCategory; label: string; count: number }>;
  /** Open tasks past their date today. */
  overdueNow: number;
  /** Open tasks due within the range that are not done. */
  openInRange: number;
  /** Done ÷ (done + still open in range), %; null with nothing planned. */
  completionPct: number | null;
}

export function taskReport(history: readonly TaskCompletion[], tasks: readonly Task[], from: IsoDate, to: IsoDate, today: IsoDate): TaskReport {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const inRange = history.filter((c) => !c.deleted_at && between(localDay(c.completed_at), from, to));
  let onTime = 0;
  let late = 0;
  let undated = 0;
  const cats = new Map<TaskCategory, number>();
  const perDay = new Map<IsoDate, number>();
  for (const c of inRange) {
    const day = localDay(c.completed_at);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (!c.occurrence_date) undated++;
    else if (day <= c.occurrence_date) onTime++;
    else late++;
    const cat = byId.get(c.task_id)?.category ?? 'other';
    cats.set(cat, (cats.get(cat) ?? 0) + 1);
  }
  const byDay: TaskReport['byDay'] = [];
  for (let d = from; d <= to && d <= today; d = addDaysIso(d, 1)) byDay.push({ date: d, label: dayLabel(d, from, to), count: perDay.get(d) ?? 0 });
  const open = tasks.filter((t) => !t.deleted_at && !t.completed_at && t.due_date);
  const openInRange = open.filter((t) => between(t.due_date!, from, to) && t.due_date! <= today).length;
  const planned = inRange.length + openInRange;
  return {
    done: inRange.length,
    onTime,
    late,
    undated,
    byDay,
    byCategory: [...cats.entries()].map(([category, count]) => ({ category, label: TASK_CATEGORIES[category]?.label ?? 'Other', count })).sort((a, b) => b.count - a.count),
    overdueNow: open.filter((t) => t.due_date! < today).length,
    openInRange,
    completionPct: planned ? Math.round((inRange.length / planned) * 100) : null,
  };
}

export function taskCsv(history: readonly TaskCompletion[], tasks: readonly Task[], from: IsoDate, to: IsoDate): string[][] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const rows = [['Completed on', 'Time', 'Task', 'Was due', 'Category', 'Priority', 'On time']];
  for (const c of history.filter((x) => !x.deleted_at && between(localDay(x.completed_at), from, to)).sort((a, b) => a.completed_at.localeCompare(b.completed_at))) {
    const t = byId.get(c.task_id);
    const day = localDay(c.completed_at);
    rows.push([
      day,
      new Date(c.completed_at).toTimeString().slice(0, 5),
      c.title,
      c.occurrence_date ?? '',
      t ? (TASK_CATEGORIES[t.category]?.label ?? '') : '',
      t?.priority ?? '',
      c.occurrence_date ? (day <= c.occurrence_date ? 'Yes' : 'No') : '',
    ]);
  }
  return rows;
}

// ---------------------------------------------------------------- budgets

export interface BudgetMonth {
  month: IsoDate;
  label: string;
  spent: Paise;
  income: Paise;
  /** The "All spending" budget in force that month; null when none. */
  limit: Paise | null;
}

/** Spending per month (oldest first) for the last `months` months, with the overall budget. */
export function budgetHistory(budgets: readonly Budget[], txns: readonly Transaction[], expenses: readonly Expense[], monthOf: Date, months = 6): BudgetMonth[] {
  const out: BudgetMonth[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(monthOf.getFullYear(), monthOf.getMonth() - i, 1);
    const s = monthSummary(m, txns, expenses);
    const overall = activeBudgets(budgets, m).find((b) => !b.category_id);
    out.push({
      month: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`,
      label: m.toLocaleDateString('en-IN', { month: 'short' }),
      spent: s.expenses,
      income: s.income,
      limit: overall?.limit_amount ?? null,
    });
  }
  return out;
}

/** The date budget statuses are worked out for: today in this month, else the month's last day. */
export function budgetDay(month: Date, today: Date): Date {
  if (month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth()) return today;
  return new Date(month.getFullYear(), month.getMonth() + 1, 0, 12);
}

// ---------------------------------------------------------------- weekly summary

export interface WeekNumbers {
  income: Paise;
  spent: Paise;
  topCategory: { name: string; amount: Paise } | null;
  tasksDone: number;
  nextWeekDue: Paise;
  nextWeekCount: number;
}

/** Money and tasks of the 7 days ending `day`, and what is due in the 7 days after it. */
export function weekNumbers(
  day: IsoDate,
  entries: readonly MoneyEntry[],
  categoryName: (id: string | null) => string,
  history: readonly TaskCompletion[],
  dues: readonly DueEvent[],
): WeekNumbers {
  const from = addDaysIso(day, -6);
  const week = entries.filter((e) => e.date >= from && e.date <= day);
  const spentBy = new Map<string, Paise>();
  for (const e of week.filter((x) => x.type === 'expense')) {
    const n = categoryName(e.categoryId);
    spentBy.set(n, (spentBy.get(n) ?? 0) + e.amount);
  }
  const top = [...spentBy.entries()].sort((a, b) => b[1] - a[1])[0];
  const next = dues.filter((d) => d.status !== 'paid' && d.date > day && d.date <= addDaysIso(day, 7));
  return {
    income: week.filter((e) => e.type === 'income').reduce((s, e) => s + e.amount, 0),
    spent: week.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount, 0),
    topCategory: top ? { name: top[0], amount: top[1] } : null,
    tasksDone: history.filter((c) => !c.deleted_at && between(localDay(c.completed_at), from, day)).length,
    nextWeekDue: sum(next),
    nextWeekCount: next.length,
  };
}

/**
 * The Sunday note. `asOf` is the day the numbers were worked out: when it is before the Sunday
 * (the app was not opened since), the note says so instead of passing them off as the full week.
 */
export function weeklyNote(w: WeekNumbers, day?: IsoDate, asOf?: IsoDate): { title: string; body: string } {
  const partial = day && asOf && asOf < day ? ` (up to ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${asOf}T00:00:00`).getDay()]})` : '';
  const parts = [`Spent ${formatInr(w.spent)}`, `income ${formatInr(w.income)}`];
  if (w.topCategory) parts.push(`most on ${w.topCategory.name} (${formatInr(w.topCategory.amount)})`);
  if (w.tasksDone) parts.push(`${w.tasksDone} task${w.tasksDone === 1 ? '' : 's'} done`);
  const next = w.nextWeekCount ? `\nComing week: ${w.nextWeekCount} payment${w.nextWeekCount === 1 ? '' : 's'} due${w.nextWeekDue ? ` (${formatInr(w.nextWeekDue)})` : ''}` : '';
  return { title: 'Your week 📊', body: parts.join(' · ') + partial + next };
}

// ---------------------------------------------------------------- helpers

const sum = (list: readonly DueEvent[]) => list.reduce((s, e) => s + (e.amount ?? 0), 0);
const between = (d: IsoDate, from: IsoDate, to: IsoDate) => d >= from && d <= to;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d: IsoDate) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

function dayLabel(d: IsoDate, from: IsoDate, to: IsoDate): string {
  // A week shows weekday letters; longer ranges show the day of the month.
  if (addDaysIso(from, 6) >= to) return ['S', 'M', 'T', 'W', 'T', 'F', 'S'][new Date(`${d}T00:00:00`).getDay()];
  return String(Number(d.slice(8, 10)));
}

export function localDay(iso: string): IsoDate {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
