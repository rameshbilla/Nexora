import { EventRecurrence, IsoDate, Task, TaskCategory, TaskCompletion, TaskPriority, TileColor } from '../models/domain';
import { addDaysIso } from './day-math';
import { reminderDedupeKey } from './dedupe';
import { ruleDates, WEEKDAY_SHORT } from './events';
import { ReminderDraft } from './reminders';

/**
 * Daily Tasks (pure): categories, priorities, what "next due" means for a repeating task,
 * the Today / Upcoming / Someday groups, search, and the phone reminders for open tasks.
 */

export const TASK_CATEGORIES: Record<TaskCategory, { label: string; icon: string; color: TileColor }> = {
  personal: { label: 'Personal', icon: 'person-outline', color: 'violet' },
  work: { label: 'Work', icon: 'briefcase-outline', color: 'blue' },
  home: { label: 'Home', icon: 'home-outline', color: 'teal' },
  shopping: { label: 'Shopping', icon: 'cart-outline', color: 'orange' },
  health: { label: 'Health', icon: 'fitness-outline', color: 'red' },
  finance: { label: 'Money', icon: 'wallet-outline', color: 'green' },
  study: { label: 'Study', icon: 'school-outline', color: 'amber' },
  family: { label: 'Family', icon: 'people-outline', color: 'violet' },
  other: { label: 'Other', icon: 'ellipsis-horizontal-circle-outline', color: 'blue' },
};
export const TASK_CATEGORY_KEYS = Object.keys(TASK_CATEGORIES) as TaskCategory[];

export const TASK_PRIORITIES: Record<TaskPriority, { label: string; rank: number }> = {
  high: { label: 'High', rank: 3 },
  medium: { label: 'Medium', rank: 2 },
  low: { label: 'Low', rank: 1 },
};
export const TASK_PRIORITY_KEYS: TaskPriority[] = ['high', 'medium', 'low'];

export const REMIND_BEFORE: ReadonlyArray<{ min: number; label: string }> = [
  { min: 0, label: 'At the due time' },
  { min: 10, label: '10 minutes before' },
  { min: 30, label: '30 minutes before' },
  { min: 60, label: '1 hour before' },
  { min: 1440, label: '1 day before' },
];

/** Hour used for reminders of tasks that have a date but no time. */
export const DEFAULT_TASK_HOUR = 9;

export type TaskRule = Pick<Task, 'due_date' | 'recurrence' | 'repeat_interval' | 'repeat_weekdays' | 'repeat_start' | 'repeat_until'>;

/** "Every day", "Every 2 weeks on Mon, Thu", "Every month"... */
export function repeatLabel(t: Pick<Task, 'recurrence' | 'repeat_interval' | 'repeat_weekdays'>): string {
  if (t.recurrence === 'none') return 'Does not repeat';
  const n = Math.max(1, t.repeat_interval || 1);
  const unit: Record<Exclude<EventRecurrence, 'none'>, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
  let s = n === 1 ? `Every ${unit[t.recurrence]}` : `Every ${n} ${unit[t.recurrence]}s`;
  if (t.recurrence === 'weekly' && t.repeat_weekdays?.length) s += ' on ' + [...t.repeat_weekdays].sort().map((d) => WEEKDAY_SHORT[d]).join(', ');
  return s;
}

/**
 * The next date of a repeating task after it is ticked off: the first rule date after both the
 * date that was done and today (a late tick does not leave a trail of past dates). Null when the
 * repeat has ended.
 */
export function nextDueAfter(t: TaskRule, today: IsoDate): IsoDate | null {
  if (t.recurrence === 'none' || !t.due_date) return null;
  const after = t.due_date > today ? t.due_date : today;
  const rule = {
    start_date: t.repeat_start ?? t.due_date,
    recurrence: t.recurrence,
    repeat_interval: t.repeat_interval,
    repeat_weekdays: t.repeat_weekdays,
    repeat_until: t.repeat_until,
    repeat_count: null,
  };
  for (const d of ruleDates(rule, after)) {
    if (t.repeat_until && d > t.repeat_until) return null;
    if (d > after) return d;
  }
  return null;
}

export const isOpen = (t: Task) => !t.deleted_at && !t.completed_at;

export type TaskGroup = 'overdue' | 'today' | 'upcoming' | 'someday';

export function groupOf(t: Pick<Task, 'due_date'>, today: IsoDate): TaskGroup {
  if (!t.due_date) return 'someday';
  if (t.due_date < today) return 'overdue';
  if (t.due_date === today) return 'today';
  return 'upcoming';
}

/** Soonest first; then timed before untimed, higher priority first, then title. */
export function compareTasks(a: Task, b: Task): number {
  const da = a.due_date ?? '9999-12-31';
  const db = b.due_date ?? '9999-12-31';
  if (da !== db) return da < db ? -1 : 1;
  const ta = a.due_time ?? '99:99';
  const tb = b.due_time ?? '99:99';
  if (ta !== tb) return ta < tb ? -1 : 1;
  const p = TASK_PRIORITIES[b.priority].rank - TASK_PRIORITIES[a.priority].rank;
  return p || a.title.localeCompare(b.title);
}

export interface TaskFilters {
  query: string;
  category: 'all' | TaskCategory;
  priority: 'all' | TaskPriority;
}
export const NO_TASK_FILTERS: TaskFilters = { query: '', category: 'all', priority: 'all' };

export function taskMatches(t: Pick<Task, 'title' | 'notes' | 'category'>, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${t.title} ${t.notes} ${TASK_CATEGORIES[t.category]?.label ?? ''}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function filterTasks<T extends Task>(list: readonly T[], f: TaskFilters): T[] {
  return list.filter(
    (t) => (f.category === 'all' || t.category === f.category) && (f.priority === 'all' || t.priority === f.priority) && taskMatches(t, f.query),
  );
}

/** Completed history, newest first, searchable by the title it had when done. */
export function filterHistory(list: readonly TaskCompletion[], tasks: ReadonlyMap<string, Task>, f: TaskFilters): TaskCompletion[] {
  return list
    .filter((c) => !c.deleted_at)
    .filter((c) => {
      const t = tasks.get(c.task_id);
      if (f.category !== 'all' && t?.category !== f.category) return false;
      if (f.priority !== 'all' && t?.priority !== f.priority) return false;
      return taskMatches({ title: c.title, notes: t?.notes ?? '', category: t?.category ?? 'other' }, f.query);
    })
    .sort((a, b) => b.completed_at.localeCompare(a.completed_at));
}

/** When the reminder of a task's current date fires, or null (no date, off, done). */
export function remindAt(t: Task): Date | null {
  if (!isOpen(t) || !t.due_date || !t.reminders_on) return null;
  const [y, m, d] = t.due_date.split('-').map(Number);
  const [hh, mm] = (t.due_time ?? `${String(DEFAULT_TASK_HOUR).padStart(2, '0')}:00`).split(':').map(Number);
  return new Date(new Date(y, m - 1, d, hh, mm, 0, 0).getTime() - (t.remind_before_min || 0) * 60_000);
}

/** Phone reminders for open tasks' current dates (future times only). */
export function taskReminderDrafts(tasks: readonly Task[], now: Date = new Date()): ReminderDraft[] {
  const out: ReminderDraft[] = [];
  for (const t of tasks) {
    const at = remindAt(t);
    if (!at || at.getTime() <= now.getTime()) continue;
    out.push({
      entity_type: 'task',
      entity_id: t.id,
      title: t.title,
      subtitle: `Task${t.due_time ? ' · due ' + t.due_time : ''}${t.priority === 'high' ? ' · High priority' : ''}`,
      amount: null,
      remind_at: at.toISOString(),
      due_date: t.due_date!,
      done: false,
      dedupe_key: reminderDedupeKey('task', t.id, `${t.due_date}T${t.due_time ?? ''}`, t.remind_before_min),
    });
  }
  return out;
}

export interface TaskDraft {
  title: string;
  due_date: IsoDate | null;
  due_time: string | null;
  recurrence: EventRecurrence;
  repeat_interval: number;
  repeat_until: IsoDate | null;
}

/** First problem with a task form, or null. */
export function taskError(d: TaskDraft): string | null {
  if (!d.title.trim()) return 'Enter what needs to be done.';
  if (d.title.trim().length > 200) return 'Keep the title under 200 characters.';
  if (d.due_time && !d.due_date) return 'Pick a date for the time.';
  if (d.recurrence !== 'none' && !d.due_date) return 'Pick a start date for a repeating task.';
  if (d.repeat_interval < 1 || d.repeat_interval > 365) return 'Repeat every 1 to 365.';
  if (d.repeat_until && d.due_date && d.repeat_until < d.due_date) return 'The repeat end date is before the start date.';
  return null;
}

/** "Today", "Tomorrow", "Yesterday", "3 days late", or the date. */
export function dueLabel(due: IsoDate | null, today: IsoDate): string {
  if (!due) return 'No date';
  if (due === today) return 'Today';
  if (due === addDaysIso(today, 1)) return 'Tomorrow';
  if (due === addDaysIso(today, -1)) return 'Yesterday';
  const [y, m, d] = due.split('-').map(Number);
  const late = Math.round((Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10))) - Date.UTC(y, m - 1, d)) / 86_400_000);
  if (late > 1 && late <= 30) return `${late} days late`;
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return `${d} ${month}${String(y) === today.slice(0, 4) ? '' : ' ' + y}`;
}

/** Tasks done on a day (for the evening summary and reports). */
export function doneOn(history: readonly TaskCompletion[], day: IsoDate): TaskCompletion[] {
  return history.filter((c) => !c.deleted_at && localDay(c.completed_at) === day);
}

function localDay(iso: string): IsoDate {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
