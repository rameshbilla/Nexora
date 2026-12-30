import { ChitFund, ChitInstallment, FinanceAlertPrefs, IsoDate, LendingRecord } from '../models/domain';
import { chitSchedule } from './chit';
import { addDaysIso } from './day-math';
import { LedgerPayment, LedgerRate } from './lending';
import { summariseByMonth } from './lending-interest';
import { ReminderDraft } from './reminders';

/**
 * Finance reminders (pure): which phone notifications to schedule for chit instalments and
 * lending collections / repayments. Each has a stable dedupe key, so re-running never
 * duplicates a reminder, and only future times are returned (a past time would fire at once).
 */

export const DEFAULT_FINANCE_ALERTS: FinanceAlertPrefs = {
  daily_expense: false,
  daily_expense_time: '21:00',
  chit_due: true,
  lending_collection: true,
  repayment_due: true,
  bank_interest: false,
  bank_interest_time: '10:00',
  monthly_summary: true,
  morning_summary: false,
  morning_time: '07:30',
  evening_summary: false,
  evening_time: '20:30',
  weekly_summary: false,
  weekly_time: '19:00',
};

export function alertPrefs(stored: Partial<FinanceAlertPrefs> | null | undefined): FinanceAlertPrefs {
  const p = { ...DEFAULT_FINANCE_ALERTS, ...(stored ?? {}) };
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!time.test(p.daily_expense_time)) p.daily_expense_time = DEFAULT_FINANCE_ALERTS.daily_expense_time;
  if (!time.test(p.bank_interest_time)) p.bank_interest_time = DEFAULT_FINANCE_ALERTS.bank_interest_time;
  if (!time.test(p.morning_time)) p.morning_time = DEFAULT_FINANCE_ALERTS.morning_time;
  if (!time.test(p.evening_time)) p.evening_time = DEFAULT_FINANCE_ALERTS.evening_time;
  if (!time.test(p.weekly_time)) p.weekly_time = DEFAULT_FINANCE_ALERTS.weekly_time;
  return p;
}

/** Local 09:00 (or `hour`) on a date, as an ISO timestamp. */
function at(date: IsoDate, hour = 9): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0).toISOString();
}

const leadText = (lead: number) => (lead === 0 ? 'due today' : lead === 1 ? 'due tomorrow' : `due in ${lead} days`);

export function chitReminderDrafts(chits: readonly ChitFund[], rows: readonly ChitInstallment[], prefs: FinanceAlertPrefs, today: IsoDate, now: Date = new Date()): ReminderDraft[] {
  if (!prefs.chit_due) return [];
  const nowIso = now.toISOString();
  const out: ReminderDraft[] = [];
  for (const c of chits) {
    if (c.deleted_at || c.closed || !c.reminders_on) continue;
    const sched = chitSchedule(c, rows, today);
    const next = sched.find((r) => r.status === 'due_soon' || r.status === 'upcoming' || (r.status === 'partial' && r.due >= today));
    if (next) {
      const left = Math.max(0, next.amountDue - next.paid);
      for (const lead of c.remind_days.length ? c.remind_days : [0]) {
        const when = at(addDaysIso(next.due, -lead));
        if (when <= nowIso) continue;
        out.push({
          entity_type: 'chit',
          entity_id: c.id,
          title: `${c.name} instalment ${leadText(lead)}`,
          subtitle: `Month ${next.month} of ${c.months}${c.organizer ? ` · ${c.organizer}` : ''}`,
          amount: left,
          remind_at: when,
          due_date: next.due,
          done: false,
          dedupe_key: `chit:${c.id}:m${next.month}:${next.due}:${lead}`,
        });
      }
    }
    // Overdue: one nudge the day after and one a week after the due date.
    for (const r of sched.filter((x) => x.status === 'overdue')) {
      for (const after of [1, 7]) {
        const when = at(addDaysIso(r.due, after));
        if (when <= nowIso) continue;
        out.push({
          entity_type: 'chit',
          entity_id: c.id,
          title: `${c.name} instalment is overdue`,
          subtitle: `Month ${r.month} was due ${r.due.split('-').reverse().join('-')}`,
          amount: Math.max(0, r.amountDue - r.paid),
          remind_at: when,
          due_date: r.due,
          done: false,
          dedupe_key: `chit:${c.id}:m${r.month}:overdue:${after}`,
        });
      }
    }
  }
  return out;
}

export function lendingReminderDrafts(
  records: readonly LendingRecord[],
  payments: readonly (LedgerPayment & { record_id: string })[],
  rates: readonly (LedgerRate & { record_id: string })[],
  prefs: FinanceAlertPrefs,
  leadDays: readonly number[],
  today: IsoDate,
  now: Date = new Date(),
): ReminderDraft[] {
  const nowIso = now.toISOString();
  const out: ReminderDraft[] = [];
  for (const r of records) {
    if (r.deleted_at || r.closed_on || !r.reminders_on) continue;
    const lent = r.kind === 'lent';
    if (lent ? !prefs.lending_collection : !prefs.repayment_due) continue;
    const { sum } = summariseByMonth(
      r,
      payments.filter((p) => p.record_id === r.id),
      rates.filter((x) => x.record_id === r.id),
      today,
    );
    if (sum.status === 'settled') continue;
    if (sum.nextDue) {
      for (const lead of leadDays.length ? leadDays : [0]) {
        const when = at(addDaysIso(sum.nextDue, -lead));
        if (when <= nowIso) continue;
        out.push({
          entity_type: 'lending',
          entity_id: r.id,
          title: lent ? `Collect from ${r.person_name} · ${leadText(lead)}` : `Repay ${r.person_name} · ${leadText(lead)}`,
          subtitle: lent ? 'Lending collection' : 'Loan repayment',
          amount: sum.nextAmount || null,
          remind_at: when,
          due_date: sum.nextDue,
          done: false,
          dedupe_key: `lending:${r.id}:${sum.nextDue}:${lead}`,
        });
      }
    }
    if (sum.status === 'overdue') {
      // Remind once tomorrow and once a week later while it stays overdue.
      for (const after of [1, 7]) {
        const day = addDaysIso(today, after);
        out.push({
          entity_type: 'lending',
          entity_id: r.id,
          title: lent ? `${r.person_name}'s payment is overdue` : `Your repayment to ${r.person_name} is overdue`,
          subtitle: lent ? 'Pending collection' : 'Overdue repayment',
          amount: sum.overdueAmount,
          remind_at: at(day),
          due_date: day,
          done: false,
          dedupe_key: `lending:${r.id}:overdue:${weekOf(day)}:${after}`,
        });
      }
    }
  }
  return out;
}

/** Monday of the week (keeps an overdue nudge's key stable for a week). */
function weekOf(d: IsoDate): string {
  const dow = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDaysIso(d, -dow);
}
