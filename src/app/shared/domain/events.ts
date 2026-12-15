import { CalendarEventException, CalendarEventRow, EventCategory, EventRecurrence, EventStatus, IsoDate, TileColor } from '../models/domain';
import { addDaysIso, addMonthsIso, dayNo, diffDays, fromDayNo } from './day-math';
import { ReminderDraft } from './reminders';

/**
 * Calendar events (pure). An event row is a rule; its occurrences are worked out for any date
 * range, so past occurrences (last year's birthday, an old family function) never disappear.
 * What happened to one occurrence is kept in an exception row keyed by its original date.
 */

export type EventGroup = 'birthday' | 'anniversary' | 'family' | 'personal' | 'office' | 'other';

export interface EventCategoryInfo {
  key: EventCategory;
  label: string;
  icon: string;
  color: TileColor;
  group: EventGroup;
}

export const EVENT_CATEGORIES: readonly EventCategoryInfo[] = [
  { key: 'birthday', label: 'Birthday', icon: 'gift-outline', color: 'red', group: 'birthday' },
  { key: 'anniversary', label: 'Marriage anniversary', icon: 'heart-outline', color: 'red', group: 'anniversary' },
  { key: 'wedding', label: 'Wedding', icon: 'heart-circle-outline', color: 'violet', group: 'family' },
  { key: 'engagement', label: 'Engagement', icon: 'diamond-outline', color: 'violet', group: 'family' },
  { key: 'family', label: 'Family function', icon: 'people-outline', color: 'orange', group: 'family' },
  { key: 'personal', label: 'Personal event', icon: 'person-outline', color: 'blue', group: 'personal' },
  { key: 'office', label: 'Office event', icon: 'briefcase-outline', color: 'teal', group: 'office' },
  { key: 'festival', label: 'Festival', icon: 'sparkles-outline', color: 'amber', group: 'other' },
  { key: 'holiday', label: 'Holiday', icon: 'sunny-outline', color: 'amber', group: 'other' },
  { key: 'travel', label: 'Travel', icon: 'airplane-outline', color: 'blue', group: 'personal' },
  { key: 'medical', label: 'Medical appointment', icon: 'medkit-outline', color: 'green', group: 'personal' },
  { key: 'school', label: 'School event', icon: 'school-outline', color: 'green', group: 'other' },
  { key: 'other', label: 'Other', icon: 'calendar-outline', color: 'violet', group: 'other' },
];
export const CATEGORY_INFO = Object.fromEntries(EVENT_CATEGORIES.map((c) => [c.key, c])) as Record<EventCategory, EventCategoryInfo>;

export type EventFilter = 'all' | 'financial' | EventGroup;
export const EVENT_FILTERS: readonly { key: EventFilter; label: string }[] = [
  { key: 'all', label: 'All events' },
  { key: 'financial', label: 'Financial reminders' },
  { key: 'birthday', label: 'Birthdays' },
  { key: 'anniversary', label: 'Anniversaries' },
  { key: 'family', label: 'Family events' },
  { key: 'personal', label: 'Personal events' },
  { key: 'office', label: 'Office events' },
  { key: 'other', label: 'Other events' },
];

export const RECURRENCE_LABEL: Record<EventRecurrence, string> = { none: 'Does not repeat', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
export const STATUS_LABEL: Record<OccurrenceStatus, string> = { upcoming: 'Upcoming', completed: 'Completed', missed: 'Missed', cancelled: 'Cancelled' };
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const REMIND_DAY_OPTIONS = [0, 1, 2, 7];

/** Categories that repeat every year by nature (new events of these default to yearly). */
export const YEARLY_BY_DEFAULT: readonly EventCategory[] = ['birthday', 'anniversary', 'festival'];

export type OccurrenceStatus = 'upcoming' | EventStatus;

export type EventRule = Pick<CalendarEventRow, 'start_date' | 'recurrence' | 'repeat_interval' | 'repeat_weekdays' | 'repeat_until' | 'repeat_count'>;

export interface Occurrence {
  /** `<event id>:<original date>`: unique per occurrence. */
  key: string;
  event: CalendarEventRow;
  info: EventCategoryInfo;
  /** The date the rule gives (the exception's key). */
  original: IsoDate;
  /** Where it is shown (the original date, or where it was moved). */
  date: IsoDate;
  title: string;
  /** "30th birthday", "25th anniversary" (null when not known). */
  badge: string | null;
  /** Age turning / years married on this occurrence. */
  years: number | null;
  startTime: string | null;
  endTime: string | null;
  location: string;
  notes: string;
  status: OccurrenceStatus;
  /** Status chosen by the user (not worked out from the date). */
  statusSet: boolean;
  exception: CalendarEventException | null;
}

const MAX_STEPS = 50_000;

/**
 * Original dates of a rule from its start, in order (generator; the caller stops). Monthly and
 * yearly keep the start day, clamped to short months (29 Feb → 28 Feb in other years).
 */
export function* ruleDates(rule: EventRule, from?: IsoDate): Generator<IsoDate> {
  const start = rule.start_date;
  const n = Math.max(1, rule.repeat_interval || 1);
  const day = Number(start.slice(8, 10));
  // Without a count limit, skip straight to near `from`.
  const skip = !rule.repeat_count && from && from > start;
  switch (rule.recurrence) {
    case 'none':
      yield start;
      return;
    case 'daily': {
      let k = skip ? Math.floor(diffDays(start, from!) / n) : 0;
      for (let i = 0; i < MAX_STEPS; i++, k++) yield addDaysIso(start, k * n);
      return;
    }
    case 'weekly': {
      const days = (rule.repeat_weekdays?.length ? [...new Set(rule.repeat_weekdays)] : [weekday(start)]).sort();
      const week0 = dayNo(start) - weekday(start); // Sunday of the start week
      let w = skip ? Math.max(0, Math.floor((dayNo(from!) - week0) / 7 / n) - 1) : 0;
      for (let i = 0; i < MAX_STEPS; i++, w++) {
        for (const wd of days) {
          const d = week0 + w * 7 * n + wd;
          if (d >= dayNo(start)) yield fromDayNo(d);
        }
      }
      return;
    }
    case 'monthly':
    case 'yearly': {
      const step = rule.recurrence === 'monthly' ? n : 12 * n;
      let k = 0;
      if (skip) {
        const months = (Number(from!.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(from!.slice(5, 7)) - Number(start.slice(5, 7));
        k = Math.max(0, Math.floor(months / step) - 1);
      }
      for (let i = 0; i < MAX_STEPS; i++, k++) yield addMonthsIso(start, k * step, day);
      return;
    }
  }
}

/** Original dates of a rule between `from` and `to` (inclusive), respecting until / count. */
export function originalDates(rule: EventRule, from: IsoDate, to: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  const end = rule.repeat_until && rule.repeat_until < to ? rule.repeat_until : to;
  let count = 0;
  for (const d of ruleDates(rule, from)) {
    if (d > end) break;
    count++;
    if (rule.repeat_count && count > rule.repeat_count) break;
    if (d >= from) out.push(d);
  }
  return out;
}

/** Whether `d` is one of the rule's dates (used to check a moved occurrence still belongs). */
export function isRuleDate(rule: EventRule, d: IsoDate): boolean {
  return originalDates(rule, d, d).length === 1;
}

const weekday = (iso: IsoDate) => new Date(`${iso}T00:00:00Z`).getUTCDay();

export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s}`;
}

/** Years between the event's start and this occurrence (age / years married). */
export function yearsOn(ev: Pick<CalendarEventRow, 'category' | 'start_date' | 'year_known'>, date: IsoDate): number | null {
  if (ev.category !== 'birthday' && ev.category !== 'anniversary') return null;
  if (!ev.year_known) return null;
  return Number(date.slice(0, 4)) - Number(ev.start_date.slice(0, 4));
}

/** Title shown for an event: the user's title, or one made from the names. */
export function eventTitle(ev: Pick<CalendarEventRow, 'category' | 'title' | 'person_name' | 'person2_name'>): string {
  if (ev.title.trim()) return ev.title.trim();
  if (ev.category === 'birthday') return `${ev.person_name.trim()}’s birthday`;
  if (ev.category === 'anniversary') return [ev.person_name, ev.person2_name].map((s) => s.trim()).filter(Boolean).join(' & ') + ' · anniversary';
  return ev.person_name.trim() || CATEGORY_INFO[ev.category].label;
}

function badgeFor(ev: CalendarEventRow, years: number | null): string | null {
  if (years === null) return null;
  if (ev.category === 'birthday') return years === 0 ? 'Born' : `${ordinal(years)} birthday`;
  return years === 0 ? 'Wedding day' : `${ordinal(years)} anniversary`;
}

const keyOf = (eventId: string, d: IsoDate) => `${eventId}:${d}`;

function build(ev: CalendarEventRow, original: IsoDate, x: CalendarEventException | null, today: IsoDate): Occurrence {
  const date = x?.moved_to ?? original;
  const years = yearsOn(ev, original);
  const set = x?.status ?? (ev.recurrence === 'none' ? ev.status : null);
  return {
    key: keyOf(ev.id, original),
    event: ev,
    info: CATEGORY_INFO[ev.category] ?? CATEGORY_INFO.other,
    original,
    date,
    title: x?.title?.trim() || eventTitle(ev),
    badge: badgeFor(ev, years),
    years,
    startTime: ev.all_day ? null : (x?.start_time ?? ev.start_time),
    endTime: ev.all_day ? null : (x?.end_time ?? ev.end_time),
    location: x?.location ?? ev.location,
    notes: x?.notes ?? ev.notes,
    status: set ?? (date >= today ? 'upcoming' : 'completed'),
    statusSet: !!set,
    exception: x,
  };
}

/**
 * Every occurrence shown between `from` and `to` (inclusive), soonest first. Cancelled ones are
 * kept (shown as cancelled), and nothing is dropped because it is in the past.
 */
export function expand(events: readonly CalendarEventRow[], exceptions: readonly CalendarEventException[], from: IsoDate, to: IsoDate, today: IsoDate): Occurrence[] {
  const live = events.filter((e) => !e.deleted_at);
  const byId = new Map(live.map((e) => [e.id, e]));
  const xs = new Map<string, CalendarEventException>();
  for (const x of exceptions) if (!x.deleted_at && byId.has(x.event_id)) xs.set(keyOf(x.event_id, x.occurrence_date), x);
  const out: Occurrence[] = [];
  const seen = new Set<string>();
  for (const ev of live) {
    for (const d of originalDates(ev, from, to)) {
      const x = xs.get(keyOf(ev.id, d)) ?? null;
      const o = build(ev, d, x, today);
      if (o.date < from || o.date > to) continue; // moved out of the range
      seen.add(o.key);
      out.push(o);
    }
  }
  // Occurrences moved into the range from a date outside it.
  for (const x of xs.values()) {
    if (!x.moved_to || x.moved_to < from || x.moved_to > to) continue;
    const ev = byId.get(x.event_id)!;
    if (seen.has(keyOf(ev.id, x.occurrence_date)) || !isRuleDate(ev, x.occurrence_date)) continue;
    out.push(build(ev, x.occurrence_date, x, today));
  }
  return out.sort(byDate);
}

export function byDate(a: Occurrence, b: Occurrence): number {
  return a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.title.localeCompare(b.title);
}

/** One occurrence by event and original date (also outside any range already expanded). */
export function occurrenceOf(ev: CalendarEventRow, exceptions: readonly CalendarEventException[], original: IsoDate, today: IsoDate): Occurrence | null {
  if (!isRuleDate(ev, original)) return null;
  const x = exceptions.find((e) => !e.deleted_at && e.event_id === ev.id && e.occurrence_date === original) ?? null;
  return build(ev, original, x, today);
}

/** The next occurrence on or after `today` that is not cancelled (looks up to `years` ahead). */
export function nextOccurrence(ev: CalendarEventRow, exceptions: readonly CalendarEventException[], today: IsoDate, years = 3): Occurrence | null {
  const horizon = addMonthsIso(today, 12 * Math.max(years, ev.recurrence === 'yearly' ? ev.repeat_interval + 1 : 1));
  return expand([ev], exceptions, today, horizon, today).find((o) => o.status !== 'cancelled') ?? null;
}

/** The latest occurrence before `today`. */
export function lastOccurrence(ev: CalendarEventRow, exceptions: readonly CalendarEventException[], today: IsoDate): Occurrence | null {
  if (ev.start_date >= today) return null;
  const from = ev.recurrence === 'none' ? ev.start_date : addMonthsIso(today, -12 * Math.max(2, ev.recurrence === 'yearly' ? ev.repeat_interval + 1 : 1));
  const list = expand([ev], exceptions, from < ev.start_date ? ev.start_date : from, addDaysIso(today, -1), today);
  return list.at(-1) ?? null;
}

/** "Today", "Tomorrow", "In 5 days", "3 days ago". */
export function daysAway(date: IsoDate, today: IsoDate): string {
  const d = diffDays(today, date);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  return d > 0 ? `In ${d} days` : `${-d} days ago`;
}

/** Current age (birthday) or years married (anniversary) as of today. */
export function currentYears(ev: CalendarEventRow, today: IsoDate): number | null {
  const y = yearsOn(ev, today);
  if (y === null) return null;
  return today.slice(5) >= ev.start_date.slice(5) ? y : y - 1;
}

// ---------------------------------------------------------------- reminders

function hash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * Notifications for the next occurrences (at most two per event) of every event with
 * reminders on: one for each chosen lead (same day, 1, 2 or 7 days before) at the chosen time.
 * Only future times; completed, missed and cancelled occurrences get none. The key includes
 * what the notification says, so an edit replaces it.
 */
export function eventReminderDrafts(events: readonly CalendarEventRow[], exceptions: readonly CalendarEventException[], now: Date = new Date()): ReminderDraft[] {
  const today = isoLocal(now);
  const horizon = addDaysIso(today, 400);
  const out: ReminderDraft[] = [];
  for (const ev of events) {
    if (ev.deleted_at || !ev.reminders_on || !ev.remind_days.length) continue;
    const maxLead = Math.max(...ev.remind_days);
    const occs = expand([ev], exceptions, today, addDaysIso(horizon, maxLead), today)
      .filter((o) => o.status === 'upcoming')
      .slice(0, 2);
    for (const o of occs) {
      for (const lead of [...new Set(ev.remind_days)]) {
        const day = addDaysIso(o.date, -lead);
        const at = new Date(`${day}T${ev.remind_time}:00`);
        if (at.getTime() <= now.getTime()) continue;
        const when = lead === 0 ? 'Today' : lead === 1 ? 'Tomorrow' : `In ${lead} days`;
        const detail = [o.badge, o.startTime ? `at ${o.startTime}` : null, o.location || null].filter(Boolean).join(' · ');
        const title = `${when}: ${o.title}`;
        out.push({
          entity_type: 'event',
          entity_id: `${ev.id}?on=${o.original}`,
          title,
          subtitle: detail || o.info.label,
          amount: null,
          remind_at: at.toISOString(),
          due_date: o.date,
          done: false,
          dedupe_key: `event:${ev.id}:${o.original}:${lead}:${hash(`${title}|${detail}|${day}|${ev.remind_time}`)}`,
        });
      }
    }
  }
  return out;
}

function isoLocal(d: Date): IsoDate {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- search & validation

/** Matches title, people, category, location, notes and contact (every word must match). */
export function eventMatches(ev: CalendarEventRow, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(
    [eventTitle(ev), ev.person_name, ev.person2_name, ev.relationship, CATEGORY_INFO[ev.category]?.label, ev.location, ev.description, ev.notes, ev.contact_name].join(' '),
  );
  return words.every((w) => hay.includes(w));
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A date typed in search: "2025-10-20", "20/10/2025", "20-10", "20 Oct", "Oct 20 2025".
 * The year is null when not given (matches that day in every year).
 */
export function parseSearchDate(q: string): { month: number; day: number; year: number | null } | null {
  const t = q.trim().toLowerCase();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return valid(+m[2], +m[3], +m[1]);
  m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(t);
  if (m) return valid(+m[2], +m[1], m[3] ? yr(+m[3]) : null);
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,})\.?,?(?:\s+(\d{4}))?$/.exec(t);
  if (m) return valid(monthNo(m[2]), +m[1], m[3] ? +m[3] : null);
  m = /^([a-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?$/.exec(t);
  if (m) return valid(monthNo(m[1]), +m[2], m[3] ? +m[3] : null);
  return null;
}

const yr = (y: number) => (y < 100 ? 2000 + y : y);
const monthNo = (s: string) => MONTHS.indexOf(s.slice(0, 3)) + 1;
function valid(month: number, day: number, year: number | null) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { month, day, year };
}

export interface EventDraft {
  category: EventCategory;
  title: string;
  person_name: string;
  start_date: IsoDate;
  end_date: IsoDate | null;
  all_day: boolean;
  start_time: string | null;
  end_time: string | null;
  contact_phone: string;
  recurrence: EventRecurrence;
  repeat_interval: number;
  repeat_until: IsoDate | null;
  repeat_count: number | null;
}

export function eventError(d: EventDraft): string | null {
  if (d.category === 'birthday' && !d.person_name.trim()) return 'Enter the person’s name.';
  if (d.category === 'anniversary' && !d.person_name.trim()) return 'Enter at least one name.';
  if (d.category !== 'birthday' && d.category !== 'anniversary' && !d.title.trim()) return 'Enter a title for the event.';
  if (d.title.trim().length > 120) return 'The title is too long (120 characters at most).';
  if (!d.start_date) return d.category === 'birthday' ? 'Enter the date of birth.' : d.category === 'anniversary' ? 'Enter the marriage date.' : 'Enter the date.';
  if (d.end_date && d.end_date < d.start_date) return 'The end date must be on or after the start date.';
  if (!d.all_day) {
    if (!d.start_time) return 'Enter the start time, or choose All day.';
    if (d.end_time && (!d.end_date || d.end_date === d.start_date) && d.end_time < d.start_time) return 'The end time must be after the start time.';
  }
  if (d.contact_phone.trim() && !/^\+?[0-9]{6,15}$/.test(d.contact_phone.replace(/[\s-]/g, ''))) return 'Enter a valid contact number (digits only).';
  if (d.recurrence !== 'none') {
    if (!d.repeat_interval || d.repeat_interval < 1 || d.repeat_interval > 365) return 'Repeat every 1 to 365.';
    if (d.repeat_until && d.repeat_until < d.start_date) return 'The repeat end date must be after the start date.';
    if (d.repeat_count !== null && (d.repeat_count < 1 || d.repeat_count > 5000)) return 'Enter how many times it repeats (1–5000).';
  }
  return null;
}
