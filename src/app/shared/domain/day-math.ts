import { IsoDate } from '../models/domain';

/**
 * Calendar-day arithmetic on ISO dates (`YYYY-MM-DD`) in UTC, so time zones and daylight saving
 * never shift a day. Used by the interest, chit and bank-interest calculations.
 */
const MS_DAY = 86_400_000;

/** Days since 1970-01-01 for an ISO date. */
export function dayNo(iso: IsoDate): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / MS_DAY);
}

export function fromDayNo(n: number): IsoDate {
  return new Date(n * MS_DAY).toISOString().slice(0, 10);
}

export function addDaysIso(iso: IsoDate, days: number): IsoDate {
  return fromDayNo(dayNo(iso) + days);
}

/** Whole days from `a` to `b` (negative when b is earlier). */
export function diffDays(a: IsoDate, b: IsoDate): number {
  return dayNo(b) - dayNo(a);
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** `iso` plus `n` months; the day is kept, or clamped to the month's last day (31 Jan + 1 = 28/29 Feb). */
export function addMonthsIso(iso: IsoDate, n: number, keepDay?: number): IsoDate {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const day = Math.min(keepDay ?? d, daysInMonth(t.getUTCFullYear(), t.getUTCMonth()));
  return fromDayNo(Math.round(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), day) / MS_DAY));
}

/** Date in a given month (`YYYY-MM`) on `day`, clamped to the month's length. */
export function dateInMonth(ym: string, day: number): IsoDate {
  const [y, m] = ym.split('-').map(Number);
  const dd = Math.min(day, daysInMonth(y, m - 1));
  return `${ym}-${String(dd).padStart(2, '0')}`;
}

/**
 * Whole and fractional months from `anchor` to `d`: whole months by calendar (anchor day kept),
 * plus the remaining days over that month's length. 15 Jan → 15 Mar = 2; 15 Jan → 30 Jan = 15/31.
 */
export function monthsBetween(anchor: IsoDate, d: IsoDate): number {
  if (dayNo(d) <= dayNo(anchor)) return 0;
  const aDay = Number(anchor.slice(8, 10));
  const [ay, am] = anchor.split('-').map(Number);
  const [dy, dm] = d.split('-').map(Number);
  let whole = (dy - ay) * 12 + (dm - am);
  if (dayNo(addMonthsIso(anchor, whole, aDay)) > dayNo(d)) whole--;
  const from = addMonthsIso(anchor, whole, aDay);
  const to = addMonthsIso(anchor, whole + 1, aDay);
  return whole + diffDays(from, d) / diffDays(from, to);
}

export function todayIso(now: Date = new Date()): IsoDate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function minIso(a: IsoDate, b: IsoDate): IsoDate {
  return a <= b ? a : b;
}

export function maxIso(a: IsoDate, b: IsoDate): IsoDate {
  return a >= b ? a : b;
}
