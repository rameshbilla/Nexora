import { Budget, Task, TaskCompletion } from '../models/domain';
import { DueEvent } from './calendar-events';
import { MoneyEntry } from './money-manager';
import { budgetDay, budgetHistory, taskCsv, taskReport, upcomingCsv, upcomingReport, upcomingText, weeklyNote, weekNumbers } from './reports';

const today = '2026-12-23';
const due = (p: Partial<DueEvent>): DueEvent => ({ id: Math.random().toString(36), date: today, kind: 'bill', entityId: 'x', title: 'Bill', subtitle: '', amount: 100000, status: 'due', paidOn: null, icon: '', color: 'blue', link: '', ...p });

describe('upcomingReport', () => {
  const events = [
    due({ title: 'Old bill', date: '2026-12-20', status: 'overdue', amount: 50000 }),
    due({ title: 'Paid', date: '2026-12-24', status: 'paid' }),
    due({ title: 'Power', date: '2026-12-24', amount: 120000 }),
    due({ title: 'EMI', date: '2027-01-05', amount: 1500000 }),
    due({ title: 'Licence', date: '2027-01-02', amount: null }),
    due({ title: 'Far away', date: '2027-03-01' }),
    due({ title: 'Collect from Ravi', kind: 'lending', date: '2026-12-28', amount: 200000, status: 'upcoming' }),
    due({ title: 'Past, not sure', date: '2026-12-10', status: 'unknown' }),
  ];

  it('totals open items in range, keeps overdue apart and groups by week', () => {
    const r = upcomingReport(events, today, 30);
    expect(r.overdue.map((e) => e.title)).toEqual(['Old bill']);
    expect(r.overdueTotal).toBe(50000);
    expect(r.total).toBe(1620000);
    expect(r.count).toBe(3);
    expect(r.noAmount).toBe(1);
    expect(r.weeks[0].label).toBe('Next 7 days');
    expect(r.weeks[0].items.map((e) => e.title)).toEqual(['Power']);
    expect(r.weeks.flatMap((w) => w.items).map((e) => e.title)).toEqual(['Power', 'Licence', 'EMI']);
    expect(r.toReceive.map((e) => e.title)).toEqual(['Collect from Ravi']);
    expect(r.toReceiveTotal).toBe(200000);
  });

  it('exports CSV and share text', () => {
    const r = upcomingReport(events, today, 30);
    expect(upcomingCsv(r)[1]).toEqual(['2026-12-20', 'Old bill', '', '500.00', 'overdue']);
    expect(upcomingText(r, 30)).toContain('Payments due in the next 30 days: ₹16,200 (3 items)');
  });
});

describe('taskReport', () => {
  const at = (d: string, h = 10) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)), h).toISOString();
  const c = (id: string, doneOn: string, wasDue: string | null, task = 't1'): TaskCompletion => ({ id, user_id: 'u', created_at: at(doneOn), updated_at: at(doneOn), task_id: task, occurrence_date: wasDue, title: 'Task ' + id, completed_at: at(doneOn) });
  const task = (p: Partial<Task>): Task => ({ id: 't1', user_id: 'u', created_at: '', updated_at: '', title: 'x', notes: '', priority: 'medium', category: 'work', due_date: null, due_time: null, recurrence: 'none', repeat_interval: 1, repeat_weekdays: [], repeat_start: null, repeat_until: null, reminders_on: true, remind_before_min: 0, completed_at: null, ...p });

  it('counts on time, late and undated, by day and category, and the completion rate', () => {
    const history = [c('a', '2026-12-21', '2026-12-21'), c('b', '2026-12-22', '2026-12-20'), c('c', '2026-12-22', null), c('old', '2026-12-01', '2026-12-01')];
    const tasks = [task({ id: 't1', category: 'work' }), task({ id: 'open', due_date: '2026-12-22' }), task({ id: 'future', due_date: '2026-12-30' })];
    const r = taskReport(history, tasks, '2026-12-17', today, today);
    expect(r.done).toBe(3);
    expect(r.onTime).toBe(1);
    expect(r.late).toBe(1);
    expect(r.undated).toBe(1);
    expect(r.byDay).toHaveLength(7);
    expect(r.byDay.find((d) => d.date === '2026-12-22')!.count).toBe(2);
    expect(r.byCategory[0]).toEqual({ category: 'work', label: 'Work', count: 3 });
    expect(r.overdueNow).toBe(1);
    expect(r.openInRange).toBe(1);
    expect(r.completionPct).toBe(75);
    expect(taskCsv(history, tasks, '2026-12-17', today)).toHaveLength(4);
  });
});

describe('budgets', () => {
  const budget = (p: Partial<Budget>): Budget => ({ id: 'b', user_id: 'u', created_at: '', updated_at: '', category_id: null, month: '2026-10-01', limit_amount: 2000000, alert_at_pct: 80, ...p });

  it('shows the overall budget in force each month (a limit carries on until changed)', () => {
    const h = budgetHistory([budget({}), budget({ id: 'b2', month: '2026-12-01', limit_amount: 2500000 })], [], [], new Date(2026, 11, 1), 4);
    expect(h.map((m) => m.month)).toEqual(['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01']);
    expect(h.map((m) => m.limit)).toEqual([null, 2000000, 2000000, 2500000]);
  });

  it('uses today for this month and the last day for past months', () => {
    const now = new Date(2026, 11, 23);
    expect(budgetDay(new Date(2026, 11, 1), now)).toBe(now);
    expect(budgetDay(new Date(2026, 10, 1), now).getDate()).toBe(30);
  });
});

describe('weekly summary', () => {
  const e = (date: string, type: MoneyEntry['type'], amount: number, categoryId: string | null = null): MoneyEntry => ({ id: date + amount, source: 'txn', type, amount, at: date, date, categoryId, method: 'upi', accountId: null, title: '', note: '', suggested: false, transferGroup: null });

  it('adds up the last 7 days, the top category and the coming week', () => {
    const w = weekNumbers(
      today,
      [e('2026-12-23', 'expense', 50000, 'food'), e('2026-12-18', 'expense', 20000, 'travel'), e('2026-12-16', 'expense', 99999, 'food'), e('2026-12-20', 'income', 1000000), e('2026-12-21', 'transfer', 70000)],
      (id) => (id === 'food' ? 'Food' : id === 'travel' ? 'Travel' : 'Other'),
      [],
      [due({ date: '2026-12-26', amount: 30000 }), due({ date: '2026-12-31', amount: 10000 })],
    );
    expect(w.spent).toBe(70000);
    expect(w.income).toBe(1000000);
    expect(w.topCategory).toEqual({ name: 'Food', amount: 50000 });
    expect(w.nextWeekCount).toBe(1);
    const n = weeklyNote(w);
    expect(n.body).toContain('Spent ₹700 · income ₹10,000 · most on Food (₹500)');
    expect(n.body).toContain('Coming week: 1 payment due (₹300)');
    expect(weeklyNote(w, '2026-12-27', '2026-12-23').body).toContain('(up to Wed)');
    expect(weeklyNote(w, '2026-12-27', '2026-12-27').body).not.toContain('up to');
  });
});
