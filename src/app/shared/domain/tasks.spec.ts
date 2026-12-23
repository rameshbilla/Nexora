import { Task, TaskCompletion } from '../models/domain';
import { compareTasks, doneOn, dueLabel, filterHistory, filterTasks, groupOf, NO_TASK_FILTERS, nextDueAfter, remindAt, repeatLabel, taskError, taskReminderDrafts } from './tasks';

const task = (p: Partial<Task> = {}): Task => ({
  id: 't1',
  user_id: 'u',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
  title: 'Pay school fees',
  notes: '',
  priority: 'medium',
  category: 'personal',
  due_date: null,
  due_time: null,
  recurrence: 'none',
  repeat_interval: 1,
  repeat_weekdays: [],
  repeat_start: null,
  repeat_until: null,
  reminders_on: true,
  remind_before_min: 0,
  completed_at: null,
  ...p,
});

describe('nextDueAfter', () => {
  it('moves a daily task to tomorrow, also when ticked off late', () => {
    const t = task({ recurrence: 'daily', due_date: '2026-12-23', repeat_start: '2026-12-01' });
    expect(nextDueAfter(t, '2026-12-23')).toBe('2026-12-24');
    expect(nextDueAfter({ ...t, due_date: '2026-12-20' }, '2026-12-23')).toBe('2026-12-24');
  });

  it('ticking off early moves past the date that was done', () => {
    const t = task({ recurrence: 'weekly', due_date: '2026-12-28', repeat_start: '2026-12-07' });
    expect(nextDueAfter(t, '2026-12-23')).toBe('2027-01-04');
  });

  it('keeps chosen weekdays and every-N steps', () => {
    const t = task({ recurrence: 'weekly', repeat_weekdays: [1, 4], due_date: '2026-12-21', repeat_start: '2026-12-21' });
    expect(nextDueAfter(t, '2026-12-21')).toBe('2026-12-24');
    const every2 = task({ recurrence: 'daily', repeat_interval: 2, due_date: '2026-12-23', repeat_start: '2026-12-01' });
    expect(nextDueAfter(every2, '2026-12-23')).toBe('2026-12-25');
  });

  it('keeps the day of the month (31st → last day of short months)', () => {
    const t = task({ recurrence: 'monthly', due_date: '2027-01-31', repeat_start: '2026-10-31' });
    expect(nextDueAfter(t, '2027-01-31')).toBe('2027-02-28');
  });

  it('ends after the repeat end date, and one-time tasks have no next date', () => {
    const t = task({ recurrence: 'daily', due_date: '2026-12-23', repeat_start: '2026-12-01', repeat_until: '2026-12-23' });
    expect(nextDueAfter(t, '2026-12-23')).toBeNull();
    expect(nextDueAfter(task({ due_date: '2026-12-23' }), '2026-12-23')).toBeNull();
  });
});

describe('groups, order and search', () => {
  it('puts tasks in overdue / today / upcoming / someday', () => {
    expect(groupOf({ due_date: '2026-12-22' }, '2026-12-23')).toBe('overdue');
    expect(groupOf({ due_date: '2026-12-23' }, '2026-12-23')).toBe('today');
    expect(groupOf({ due_date: '2026-12-30' }, '2026-12-23')).toBe('upcoming');
    expect(groupOf({ due_date: null }, '2026-12-23')).toBe('someday');
  });

  it('sorts by date, then time, then priority', () => {
    const list = [
      task({ id: 'a', due_date: '2026-12-24' }),
      task({ id: 'b', due_date: '2026-12-23', priority: 'low' }),
      task({ id: 'c', due_date: '2026-12-23', priority: 'high' }),
      task({ id: 'd', due_date: '2026-12-23', due_time: '08:00', priority: 'low' }),
      task({ id: 'e', due_date: null }),
    ];
    expect([...list].sort(compareTasks).map((t) => t.id)).toEqual(['d', 'c', 'b', 'a', 'e']);
  });

  it('filters by words, category and priority', () => {
    const list = [task({ id: 'a', title: 'Buy milk', category: 'shopping' }), task({ id: 'b', title: 'Team report', category: 'work', priority: 'high', notes: 'quarterly' })];
    expect(filterTasks(list, { ...NO_TASK_FILTERS, query: 'quarterly' }).map((t) => t.id)).toEqual(['b']);
    expect(filterTasks(list, { ...NO_TASK_FILTERS, query: 'shopping' }).map((t) => t.id)).toEqual(['a']);
    expect(filterTasks(list, { ...NO_TASK_FILTERS, priority: 'high' }).map((t) => t.id)).toEqual(['b']);
  });

  it('keeps history newest first under the title it had, deleted tasks included', () => {
    const c = (id: string, at: string, title = 'Old title'): TaskCompletion => ({ id, user_id: 'u', created_at: at, updated_at: at, task_id: 'gone', occurrence_date: null, title, completed_at: at });
    const h = filterHistory([c('1', '2026-12-20T10:00:00Z'), c('2', '2026-12-22T10:00:00Z')], new Map(), NO_TASK_FILTERS);
    expect(h.map((x) => x.id)).toEqual(['2', '1']);
    expect(filterHistory([c('1', '2026-12-20T10:00:00Z')], new Map(), { ...NO_TASK_FILTERS, query: 'old' })).toHaveLength(1);
  });

  it('labels due dates', () => {
    expect(dueLabel('2026-12-23', '2026-12-23')).toBe('Today');
    expect(dueLabel('2026-12-24', '2026-12-23')).toBe('Tomorrow');
    expect(dueLabel('2026-12-20', '2026-12-23')).toBe('3 days late');
    expect(dueLabel('2027-01-05', '2026-12-23')).toBe('5 Jan 2027');
    expect(dueLabel(null, '2026-12-23')).toBe('No date');
  });

  it('describes repeats', () => {
    expect(repeatLabel(task({ recurrence: 'daily' }))).toBe('Every day');
    expect(repeatLabel(task({ recurrence: 'weekly', repeat_interval: 2, repeat_weekdays: [4, 1] }))).toBe('Every 2 weeks on Mon, Thu');
  });
});

describe('reminders', () => {
  it('reminds at the due time minus the chosen minutes, 09:00 without a time', () => {
    expect(remindAt(task({ due_date: '2026-12-24', due_time: '18:30', remind_before_min: 30 }))!.getHours()).toBe(18);
    expect(remindAt(task({ due_date: '2026-12-24', due_time: '18:30', remind_before_min: 30 }))!.getMinutes()).toBe(0);
    expect(remindAt(task({ due_date: '2026-12-24' }))!.getHours()).toBe(9);
  });

  it('skips done, undated, switched-off and past tasks', () => {
    const now = new Date(2026, 11, 23, 12, 0);
    const list = [
      task({ id: 'ok', due_date: '2026-12-24' }),
      task({ id: 'done', due_date: '2026-12-24', completed_at: '2026-12-23T00:00:00Z' }),
      task({ id: 'nodate' }),
      task({ id: 'off', due_date: '2026-12-24', reminders_on: false }),
      task({ id: 'past', due_date: '2026-12-23', due_time: '08:00' }),
    ];
    const d = taskReminderDrafts(list, now);
    expect(d.map((x) => x.entity_id)).toEqual(['ok']);
    expect(d[0].entity_type).toBe('task');
  });
});

describe('taskError and doneOn', () => {
  const base = { title: 'x', due_date: '2026-12-23', due_time: null, recurrence: 'none' as const, repeat_interval: 1, repeat_until: null };
  it('checks the form', () => {
    expect(taskError(base)).toBeNull();
    expect(taskError({ ...base, title: ' ' })).toContain('Enter');
    expect(taskError({ ...base, due_date: null, recurrence: 'daily' })).toContain('start date');
    expect(taskError({ ...base, due_date: null, due_time: '10:00' })).toContain('date');
    expect(taskError({ ...base, recurrence: 'daily', repeat_until: '2026-12-01' })).toContain('before');
  });

  it('counts what was done on a day', () => {
    const at = new Date(2026, 11, 23, 15, 0).toISOString();
    const c: TaskCompletion = { id: '1', user_id: 'u', created_at: at, updated_at: at, task_id: 't', occurrence_date: null, title: 'x', completed_at: at };
    expect(doneOn([c], '2026-12-23')).toHaveLength(1);
    expect(doneOn([c], '2026-12-22')).toHaveLength(0);
  });
});
