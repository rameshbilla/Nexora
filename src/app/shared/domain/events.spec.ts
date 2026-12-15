import { CalendarEventException, CalendarEventRow } from '../models/domain';
import { currentYears, eventError, eventMatches, eventReminderDrafts, expand, lastOccurrence, nextOccurrence, occurrenceOf, originalDates, parseSearchDate } from './events';

const base = { user_id: 'u', created_at: '2020-01-01T00:00:00Z', updated_at: '2020-01-01T00:00:00Z', deleted_at: null };

function ev(p: Partial<CalendarEventRow>): CalendarEventRow {
  return {
    ...base,
    id: p.id ?? 'e1',
    category: 'personal',
    title: 'Event',
    start_date: '2026-01-10',
    end_date: null,
    all_day: true,
    start_time: null,
    end_time: null,
    description: '',
    location: '',
    contact_name: '',
    contact_phone: null,
    notes: '',
    person_name: '',
    person2_name: '',
    relationship: '',
    year_known: true,
    recurrence: 'none',
    repeat_interval: 1,
    repeat_weekdays: [],
    repeat_until: null,
    repeat_count: null,
    status: null,
    reminders_on: true,
    remind_days: [0, 1],
    remind_time: '09:00',
    series_id: null,
    ...p,
  };
}

function exc(p: Partial<CalendarEventException>): CalendarEventException {
  return { ...base, id: 'x' + Math.random(), event_id: 'e1', occurrence_date: '2026-01-10', status: null, moved_to: null, title: null, start_time: null, end_time: null, location: null, notes: null, ...p };
}

describe('events', () => {
  it('repeats a birthday every year, from the birth year, with the age', () => {
    const b = ev({ category: 'birthday', title: '', person_name: 'Asha', start_date: '1990-10-20', recurrence: 'yearly' });
    const occ = expand([b], [], '2024-01-01', '2026-12-31', '2026-12-15');
    expect(occ.map((o) => o.date)).toEqual(['2024-10-20', '2025-10-20', '2026-10-20']);
    expect(occ.map((o) => o.badge)).toEqual(['34th birthday', '35th birthday', '36th birthday']);
    expect(occ[0].title).toBe('Asha’s birthday');
    // Past occurrences stay, as completed.
    expect(occ.every((o) => o.status === 'completed')).toBe(true);
    expect(currentYears(b, '2026-12-15')).toBe(36);
    expect(currentYears(b, '2026-10-19')).toBe(35);
    expect(nextOccurrence(b, [], '2026-12-15')!.date).toBe('2027-10-20');
    expect(lastOccurrence(b, [], '2026-12-15')!.date).toBe('2026-10-20');
  });

  it('keeps a 29 Feb birthday on 28 Feb in other years and shows no age without a year', () => {
    const b = ev({ category: 'birthday', title: '', person_name: 'Leap', start_date: '2000-02-29', recurrence: 'yearly', year_known: false });
    const occ = expand([b], [], '2025-01-01', '2028-12-31', '2025-01-01');
    expect(occ.map((o) => o.date)).toEqual(['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
    expect(occ[0].badge).toBeNull();
  });

  it('counts anniversary years', () => {
    const a = ev({ category: 'anniversary', title: '', person_name: 'Ravi', person2_name: 'Sita', start_date: '2001-05-12', recurrence: 'yearly' });
    const [o] = expand([a], [], '2026-01-01', '2026-12-31', '2026-01-01');
    expect(o.title).toBe('Ravi & Sita · anniversary');
    expect(o.badge).toBe('25th anniversary');
    expect(o.status).toBe('upcoming');
  });

  it('handles daily, weekly (several days), monthly (31st clamped) and custom intervals', () => {
    expect(originalDates(ev({ recurrence: 'daily', repeat_interval: 3, start_date: '2026-01-01' }), '2026-01-01', '2026-01-10')).toEqual(['2026-01-01', '2026-01-04', '2026-01-07', '2026-01-10']);
    // Thursday 1 Jan 2026; Mon + Thu every week.
    expect(originalDates(ev({ recurrence: 'weekly', repeat_weekdays: [1, 4], start_date: '2026-01-01' }), '2026-01-01', '2026-01-12')).toEqual(['2026-01-01', '2026-01-05', '2026-01-08', '2026-01-12']);
    // Every 2 weeks on its own weekday.
    expect(originalDates(ev({ recurrence: 'weekly', repeat_interval: 2, start_date: '2026-01-01' }), '2026-01-01', '2026-02-01')).toEqual(['2026-01-01', '2026-01-15', '2026-01-29']);
    expect(originalDates(ev({ recurrence: 'monthly', start_date: '2026-01-31' }), '2026-01-01', '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    // Skipping ahead to a far range gives the same dates as walking from the start.
    const far = ev({ recurrence: 'monthly', start_date: '2020-01-31' });
    expect(originalDates(far, '2026-02-01', '2026-03-31')).toEqual(['2026-02-28', '2026-03-31']);
  });

  it('stops at the end date or after a number of times', () => {
    expect(originalDates(ev({ recurrence: 'daily', start_date: '2026-01-01', repeat_until: '2026-01-03' }), '2026-01-01', '2026-01-31')).toHaveLength(3);
    expect(originalDates(ev({ recurrence: 'weekly', start_date: '2026-01-01', repeat_count: 2 }), '2026-01-01', '2026-12-31')).toEqual(['2026-01-01', '2026-01-08']);
    // A count still applies when the range starts later.
    expect(originalDates(ev({ recurrence: 'weekly', start_date: '2026-01-01', repeat_count: 2 }), '2026-01-05', '2026-12-31')).toEqual(['2026-01-08']);
  });

  it('applies per-occurrence changes without duplicates and keeps cancelled ones visible', () => {
    const w = ev({ recurrence: 'weekly', start_date: '2026-01-01', title: 'Yoga' });
    const xs = [
      exc({ occurrence_date: '2026-01-08', status: 'cancelled' }),
      exc({ occurrence_date: '2026-01-15', moved_to: '2026-01-16', title: 'Yoga (moved)' }),
      exc({ occurrence_date: '2026-01-22', status: 'missed' }),
    ];
    const occ = expand([w], xs, '2026-01-01', '2026-01-31', '2026-02-01');
    expect(occ.map((o) => `${o.date} ${o.status} ${o.title}`)).toEqual([
      '2026-01-01 completed Yoga',
      '2026-01-08 cancelled Yoga',
      '2026-01-16 completed Yoga (moved)',
      '2026-01-22 missed Yoga',
      '2026-01-29 completed Yoga',
    ]);
    expect(new Set(occ.map((o) => o.key)).size).toBe(occ.length);
    // Moved into a range from outside it.
    const moved = expand([w], [exc({ occurrence_date: '2026-01-29', moved_to: '2026-02-02' })], '2026-02-01', '2026-02-04', '2026-01-01');
    expect(moved.map((o) => [o.original, o.date])).toEqual([['2026-01-29', '2026-02-02']]);
    expect(occurrenceOf(w, xs, '2026-01-08', '2026-02-01')!.status).toBe('cancelled');
    expect(occurrenceOf(w, xs, '2026-01-09', '2026-02-01')).toBeNull();
  });

  it('a split series keeps the old occurrences and continues with the new details', () => {
    const old = ev({ id: 'a', recurrence: 'weekly', start_date: '2026-01-01', title: 'Class', repeat_until: '2026-01-14' });
    const next = ev({ id: 'b', recurrence: 'weekly', start_date: '2026-01-15', title: 'Class (new room)', series_id: 'a' });
    const occ = expand([old, next], [], '2026-01-01', '2026-01-31', '2026-01-20');
    expect(occ.map((o) => `${o.date} ${o.title}`)).toEqual(['2026-01-01 Class', '2026-01-08 Class', '2026-01-15 Class (new room)', '2026-01-22 Class (new room)', '2026-01-29 Class (new room)']);
  });

  it('builds reminders only for future times of upcoming occurrences, with stable keys', () => {
    const now = new Date('2026-10-17T10:00:00');
    const b = ev({ category: 'birthday', title: '', person_name: 'Asha', start_date: '1990-10-20', recurrence: 'yearly', remind_days: [0, 1, 7] });
    const drafts = eventReminderDrafts([b], [], now);
    // 7 days before (13 Oct) has passed; the next year's three are included.
    const days = drafts.map((d) => d.remind_at.slice(0, 10));
    expect(drafts.filter((d) => d.due_date === '2026-10-20').map((d) => d.title)).toEqual(['Today: Asha’s birthday', 'Tomorrow: Asha’s birthday']);
    expect(drafts.filter((d) => d.due_date === '2027-10-20')).toHaveLength(3);
    expect(days.every((d) => d >= '2026-10-17')).toBe(true);
    expect(eventReminderDrafts([b], [], now).map((d) => d.dedupe_key)).toEqual(drafts.map((d) => d.dedupe_key));
    expect(drafts[0].entity_id).toBe('e1?on=2026-10-20');
    // Cancelled this year → next year's only; reminders off → none.
    expect(eventReminderDrafts([b], [exc({ occurrence_date: '2026-10-20', status: 'cancelled' })], now).every((d) => d.due_date === '2027-10-20' || d.due_date === '2028-10-20')).toBe(true);
    expect(eventReminderDrafts([{ ...b, reminders_on: false }], [], now)).toEqual([]);
    // An edit (new title) changes the key, so the old notification is replaced.
    expect(eventReminderDrafts([{ ...b, title: 'Amma birthday' }], [], now)[0].dedupe_key).not.toBe(drafts[0].dedupe_key);
  });

  it('searches text and understands typed dates', () => {
    const b = ev({ category: 'birthday', title: '', person_name: 'Asha Rao', relationship: 'Sister', location: 'Pune' });
    expect(eventMatches(b, 'asha')).toBe(true);
    expect(eventMatches(b, 'sister pune')).toBe(true);
    expect(eventMatches(b, 'birthday')).toBe(true);
    expect(eventMatches(b, 'office')).toBe(false);
    expect(parseSearchDate('20 Oct')).toEqual({ month: 10, day: 20, year: null });
    expect(parseSearchDate('October 20, 2025')).toEqual({ month: 10, day: 20, year: 2025 });
    expect(parseSearchDate('2025-10-20')).toEqual({ month: 10, day: 20, year: 2025 });
    expect(parseSearchDate('20/10/25')).toEqual({ month: 10, day: 20, year: 2025 });
    expect(parseSearchDate('asha')).toBeNull();
  });

  it('validates the form', () => {
    const d = { category: 'personal' as const, title: 'Trip', person_name: '', start_date: '2026-01-01', end_date: null, all_day: true, start_time: null, end_time: null, contact_phone: '', recurrence: 'none' as const, repeat_interval: 1, repeat_until: null, repeat_count: null };
    expect(eventError(d)).toBeNull();
    expect(eventError({ ...d, category: 'birthday', title: '' })).toBe('Enter the person’s name.');
    expect(eventError({ ...d, all_day: false })).toBe('Enter the start time, or choose All day.');
    expect(eventError({ ...d, all_day: false, start_time: '10:00', end_time: '09:00' })).toBe('The end time must be after the start time.');
    expect(eventError({ ...d, end_date: '2025-12-31' })).toBe('The end date must be on or after the start date.');
    expect(eventError({ ...d, contact_phone: 'abc' })).toBe('Enter a valid contact number (digits only).');
  });
});
