import { IsoDate } from '../models/domain';

const DAY_MS = 86_400_000;

/** Local calendar date as `YYYY-MM-DD`. */
export function toIsoDate(d: Date): IsoDate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parses `YYYY-MM-DD` as a local date at midnight. */
export function fromIsoDate(iso: IsoDate): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / DAY_MS);
}

export function addDays(d: Date, days: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + days);
  return r;
}

/** Adds months, clamping to the last day of the target month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: Date, months: number): Date {
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  return target;
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
}

export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

/** "Due today", "Due in 3 days", "Overdue by 2 days". */
export function relativeDue(due: IsoDate, today: Date = new Date()): string {
  const diff = daysBetween(today, fromIsoDate(due));
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff > 1) return `Due in ${diff} days`;
  if (diff === -1) return 'Overdue by 1 day';
  return `Overdue by ${-diff} days`;
}

const shortFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const longFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const monthFmt = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });

/** "25 Apr" */
export function shortDate(iso: string): string {
  return shortFmt.format(iso.length <= 10 ? fromIsoDate(iso) : new Date(iso));
}

/** "15 Oct 2025" */
export function longDate(iso: string): string {
  return longFmt.format(iso.length <= 10 ? fromIsoDate(iso) : new Date(iso));
}

/** "April 2025" */
export function monthLabel(d: Date): string {
  return monthFmt.format(d);
}

/** Milliseconds for an ISO date/time; missing or invalid values sort as oldest. */
function timeOf(v: string | null | undefined): number {
  const t = v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? -Infinity : t;
}

/** Copy of `list` ordered latest date/time first (stable for equal times). */
export function newestFirst<T>(list: readonly T[], at: (x: T) => string | null | undefined): T[] {
  return [...list].sort((a, b) => {
    const ta = timeOf(at(a));
    const tb = timeOf(at(b));
    return ta === tb ? 0 : tb > ta ? 1 : -1;
  });
}

/** A record's timestamp for a picked day: that day at the current local time (when it is being saved). */
export function atNowOn(date: IsoDate, now: Date = new Date()): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds()).toISOString();
}
