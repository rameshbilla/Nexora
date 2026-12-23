import { IsoDate, Paise, Task, TaskCompletion } from '../models/domain';
import { DueEvent } from './calendar-events';
import { addDaysIso } from './day-math';
import { formatInr } from './money';
import { MoneyEntry } from './money-manager';
import { doneOn, isOpen } from './tasks';

/**
 * Morning and evening summaries (pure). The morning one lists what a day holds (tasks, payments
 * and other due items); the evening one tells what was done and spent today and what is left.
 * Numbers come only from the user's own data: nothing is predicted.
 */

/** How many days ahead summaries are scheduled (refreshed every time the app syncs). */
export const SUMMARY_DAYS = 7;

export interface SummaryNote {
  title: string;
  body: string;
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** Open tasks for a day; today also counts what is overdue. */
export function tasksFor(tasks: readonly Task[], day: IsoDate, today: IsoDate): Task[] {
  return tasks.filter((t) => isOpen(t) && t.due_date && (t.due_date === day || (day === today && t.due_date < today)));
}

/** "Good morning ☀️" + "3 tasks · 2 payments due (₹4,500) · Ravi's birthday". */
export function morningNote(day: IsoDate, today: IsoDate, tasks: readonly Task[], dues: readonly DueEvent[], events: readonly string[] = []): SummaryNote {
  const list = tasksFor(tasks, day, today);
  const overdue = day === today ? list.filter((t) => t.due_date! < today).length : 0;
  const payments = dues.filter((d) => d.status !== 'paid' && d.amount !== null && d.date === day);
  const other = [...events, ...dues.filter((d) => d.status !== 'paid' && d.amount === null && d.date === day).map((d) => d.title)];
  const parts: string[] = [];
  if (list.length) {
    const high = list.filter((t) => t.priority === 'high').length;
    parts.push(plural(list.length, 'task') + (overdue ? ` (${overdue} overdue)` : '') + (high ? `, ${high} high priority` : ''));
  }
  if (payments.length) {
    const total = payments.reduce((s, d) => s + (d.amount ?? 0), 0);
    parts.push(`${plural(payments.length, 'payment')} due (${formatInr(total)})`);
  }
  for (const t of other.slice(0, 2)) parts.push(t);
  if (other.length > 2) parts.push(`${other.length - 2} more`);
  const first = list.slice(0, 2).map((t) => t.title);
  return {
    title: day === today ? 'Good morning ☀️ Your day' : `Good morning ☀️ ${weekdayName(day)}`,
    body: parts.length ? parts.join(' · ') + (first.length ? `\nStart with: ${first.join(', ')}` : '') : 'Nothing due today. Have a good day!',
  };
}

/**
 * Today's evening note with real numbers. Future evenings (scheduled ahead in case the app is
 * not opened) show what is still open for that day, never invented totals.
 */
export function eveningNote(day: IsoDate, today: IsoDate, tasks: readonly Task[], history: readonly TaskCompletion[], entries: readonly MoneyEntry[]): SummaryNote {
  const open = tasksFor(tasks, day, today).filter((t) => t.due_date === day || day === today);
  if (day !== today) {
    return {
      title: 'Evening check-in 🌙',
      body: open.length ? `${plural(open.length, 'task')} planned for today. Tick off what you finished and add today's spends.` : "Add today's spends and plan tomorrow's tasks.",
    };
  }
  const done = doneOn(history, day).length;
  const spent: Paise = entries.filter((e) => e.type === 'expense' && e.date === day).reduce((s, e) => s + e.amount, 0);
  const parts = [
    done || open.length ? `${done} of ${done + open.length} tasks done` : null,
    spent ? `${formatInr(spent)} spent` : 'No spends recorded',
    open.length ? `${plural(open.length, 'task')} still open` : null,
  ].filter((x): x is string => !!x);
  return { title: 'Your day so far 🌙', body: parts.join(' · ') };
}

/** Days to schedule from `today`, skipping today when its time has passed. */
export function summaryDays(today: IsoDate, time: string, now: Date): IsoDate[] {
  const [h, m] = time.split(':').map(Number);
  const passed = now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
  const out: IsoDate[] = [];
  for (let i = passed ? 1 : 0; out.length < SUMMARY_DAYS; i++) out.push(addDaysIso(today, i));
  return out;
}

function weekdayName(day: IsoDate): string {
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(`${day}T00:00:00`).getDay()];
}
