import { Task, TaskCompletion } from '../models/domain';
import { DueEvent } from './calendar-events';
import { eveningNote, morningNote, summaryDays } from './daily-summary';
import { MoneyEntry } from './money-manager';

const task = (p: Partial<Task>): Task => ({
  id: Math.random().toString(36),
  user_id: 'u',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  title: 'Task',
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
const due = (p: Partial<DueEvent>): DueEvent => ({ id: 'd', date: '2026-12-23', kind: 'bill', entityId: 'x', title: 'Electricity', subtitle: '', amount: 120000, status: 'due', paidOn: null, icon: '', color: 'blue', link: '', ...p });
const today = '2026-12-23';

describe('morningNote', () => {
  it('lists tasks (with overdue and high priority), payments with their total, and events', () => {
    const tasks = [task({ title: 'Call bank', due_date: today, priority: 'high' }), task({ title: 'Old one', due_date: '2026-12-20' }), task({ title: 'Later', due_date: '2026-12-30' })];
    const n = morningNote(today, today, tasks, [due({}), due({ amount: 30000 }), due({ amount: 5000, status: 'paid' })], ["Ravi's birthday"]);
    expect(n.body).toContain('2 tasks (1 overdue), 1 high priority');
    expect(n.body).toContain('2 payments due (₹1,500)');
    expect(n.body).toContain("Ravi's birthday");
    expect(n.body).toContain('Start with:');
  });

  it('says so when nothing is due, and later days do not count overdue tasks', () => {
    expect(morningNote(today, today, [], []).body).toBe('Nothing due today. Have a good day!');
    const n = morningNote('2026-12-24', today, [task({ due_date: '2026-12-20' })], []);
    expect(n.body).toBe('Nothing due today. Have a good day!');
    expect(n.title).toContain('Thursday');
  });
});

describe('eveningNote', () => {
  const at = new Date(2026, 11, 23, 15).toISOString();
  const done: TaskCompletion = { id: 'c', user_id: 'u', created_at: at, updated_at: at, task_id: 't', occurrence_date: today, title: 'x', completed_at: at };
  const spend = (amount: number, date = today): MoneyEntry => ({ id: 'e' + amount, source: 'expense', type: 'expense', amount, at: `${date}T12:00:00`, date, categoryId: null, method: 'cash', accountId: null, title: '', note: '', suggested: false, transferGroup: null });

  it("gives today's real numbers", () => {
    const n = eveningNote(today, today, [task({ due_date: today })], [done], [spend(25000), spend(10000, '2026-12-22')]);
    expect(n.body).toBe('1 of 2 tasks done · ₹250 spent · 1 task still open');
  });

  it('never makes up numbers for days that have not happened yet', () => {
    const n = eveningNote('2026-12-25', today, [task({ due_date: '2026-12-25' })], [done], [spend(25000)]);
    expect(n.body).toContain('1 task planned');
    expect(n.body).not.toContain('₹');
  });
});

describe('summaryDays', () => {
  it('starts tomorrow once the time has passed', () => {
    expect(summaryDays(today, '07:30', new Date(2026, 11, 23, 6, 0))[0]).toBe(today);
    expect(summaryDays(today, '07:30', new Date(2026, 11, 23, 8, 0))[0]).toBe('2026-12-24');
    expect(summaryDays(today, '07:30', new Date(2026, 11, 23, 8, 0))).toHaveLength(7);
  });
});
