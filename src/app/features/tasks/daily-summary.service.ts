import { inject, Injectable } from '@angular/core';
import { LocalNotifications, LocalNotificationSchema } from '@capacitor/local-notifications';
import { isNative } from '../../core/native/platform';
import { notificationId } from '../../core/notifications/reminder-scheduler.service';
import { SettingsService } from '../../core/settings/settings.service';
import { DataStore } from '../../core/state/data-store';
import { DueEvent } from '../../shared/domain/calendar-events';
import { eveningNote, morningNote, SUMMARY_DAYS, summaryDays } from '../../shared/domain/daily-summary';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { alertPrefs } from '../../shared/domain/finance-alerts';
import { expand } from '../../shared/domain/events';
import { toEntries } from '../../shared/domain/money-manager';
import { IsoDate } from '../../shared/models/domain';

/** Ids of the summary notifications: one per kind and day ahead, so a re-sync replaces them. */
const ids = (kind: 'morning' | 'evening') => Array.from({ length: SUMMARY_DAYS + 1 }, (_, i) => notificationId(`summary:${kind}:${i}`));

/**
 * Optional morning and evening summaries. Each sync replaces the next week's notifications with
 * fresh text from the user's own data, so they stay right while the app is used and still
 * arrive (with that day's plan) if it is not opened for a few days. Marked `keep` so the
 * reminder sync leaves them alone; the user's chosen time is used as is.
 */
@Injectable({ providedIn: 'root' })
export class DailySummaryService {
  private readonly store = inject(DataStore);
  private readonly settings = inject(SettingsService);

  async sync(duesOn: (from: Date, to: Date) => DueEvent[]): Promise<void> {
    if (!isNative()) return;
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
    const p = alertPrefs(this.settings.settings()?.finance_alerts);
    const old = [...ids('morning'), ...ids('evening')];
    await LocalNotifications.cancel({ notifications: old.map((id) => ({ id })) }).catch(() => undefined);
    if (!p.morning_summary && !p.evening_summary) return;

    await Promise.all([this.store.tasks.load(), this.store.taskCompletions.load(), this.store.transactions.load(), this.store.expenses.load(), this.store.calendarEvents.load(), this.store.eventExceptions.load()]).catch(() => undefined);
    const now = new Date();
    const today = todayIso(now);
    const tasks = this.store.tasks.items();
    const wanted: LocalNotificationSchema[] = [];
    if (p.morning_summary) {
      const days = summaryDays(today, p.morning_time, now);
      const all = duesOn(toDate(days[0]), toDate(days[days.length - 1]));
      // Birthdays, anniversaries and other events (not cancelled).
      const occ = expand(this.store.calendarEvents.items().filter((e) => !e.deleted_at), this.store.eventExceptions.items(), days[0], days[days.length - 1], today).filter((o) => o.status !== 'cancelled');
      const mIds = ids('morning');
      days.forEach((day, i) => {
        const events = occ.filter((o) => o.date === day).map((o) => (o.badge ? `${o.title} (${o.badge})` : o.title));
        const note = morningNote(day, today, tasks, all.filter((d) => d.date === day), events);
        wanted.push({ id: mIds[i], ...note, schedule: { at: at(day, p.morning_time), allowWhileIdle: true }, extra: { link: '/tasks', keep: true }, smallIcon: 'ic_stat_nexora' });
      });
    }
    if (p.evening_summary) {
      const history = this.store.taskCompletions.items();
      const entries = toEntries(this.store.transactions.items(), this.store.expenses.items()).filter((e) => e.date >= addDaysIso(today, -1));
      const eIds = ids('evening');
      summaryDays(today, p.evening_time, now).forEach((day, i) => {
        const note = eveningNote(day, today, tasks, history, entries);
        wanted.push({ id: eIds[i], ...note, schedule: { at: at(day, p.evening_time), allowWhileIdle: true }, extra: { link: '/tasks', keep: true }, smallIcon: 'ic_stat_nexora' });
      });
    }
    if (wanted.length) await LocalNotifications.schedule({ notifications: wanted });
  }
}

function toDate(day: IsoDate): Date {
  return new Date(`${day}T00:00:00`);
}

function at(day: IsoDate, time: string): Date {
  const [h, m] = time.split(':').map(Number);
  const d = toDate(day);
  d.setHours(h, m, 0, 0);
  return d;
}
