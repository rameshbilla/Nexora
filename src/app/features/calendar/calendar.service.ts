import { computed, inject, Injectable, signal } from '@angular/core';
import { ReminderSchedulerService } from '../../core/notifications/reminder-scheduler.service';
import { SettingsService } from '../../core/settings/settings.service';
import { DataStore } from '../../core/state/data-store';
import { addDays, startOfMonth, toIsoDate } from '../../shared/domain/dates';
import { buildReminderDrafts } from '../../shared/domain/reminders';
import { buildDueEvents, DueEvent } from '../../shared/domain/calendar-events';
import { IsoDate, Paise } from '../../shared/models/domain';
import { SecureStore } from '../../core/native/secure-storage';
import { BillsService } from '../bills/bills.service';

const HIDDEN_KEY = 'calendar.hidden';
const HIDE_PAID_KEY = 'calendar.hidePaid';

/** A due date shown on the calendar (see shared/domain/calendar-events.ts). */
export type CalendarEvent = DueEvent;

export interface CalendarDay {
  date: IsoDate;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  hasEvents: boolean;
}

@Injectable({ providedIn: 'root' })
export class CalendarService {
  private readonly store = inject(DataStore);
  private readonly bills = inject(BillsService);
  private readonly settings = inject(SettingsService);
  private readonly scheduler = inject(ReminderSchedulerService);

  readonly month = signal(startOfMonth(new Date()));
  readonly selected = signal<IsoDate>(toIsoDate(new Date()));
  /** Bumps once a minute while the calendar is open so "today", due and overdue stay correct. */
  private readonly tick = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  /** Date range covered: the visible month grid plus the next 60 days (for "upcoming"). */
  private readonly range = computed(() => {
    this.tick(); // re-evaluate as time passes
    const today = new Date();
    const first = startOfMonth(this.month());
    const gridStart = addDays(first, -first.getDay());
    const gridEnd = addDays(gridStart, 41);
    // Include the last month too, so overdue items still show in "upcoming".
    const back = addDays(today, -31);
    const ahead = addDays(today, 60);
    return { from: gridStart < back ? gridStart : back, to: gridEnd > ahead ? gridEnd : ahead };
  });

  /** Every due date in range, with paid / due / overdue status from linked payments. */
  readonly events = computed<CalendarEvent[]>(() => {
    const r = this.range();
    return buildDueEvents(
      {
        bills: this.store.bills.items(),
        billPayments: this.store.billPayments.items(),
        loans: this.store.loans.items(),
        policies: this.store.policies.items(),
        subscriptions: this.store.subscriptions.items(),
        reminders: this.store.reminders.items(),
        transactions: this.store.transactions.items(),
      },
      r.from,
      r.to,
      new Date(),
    );
  });

  /** Paid items the user removed from the calendar, and the "hide paid" switch (kept on this phone). */
  readonly hidden = signal<ReadonlySet<string>>(new Set());
  readonly hidePaid = signal(false);
  private prefsLoaded = false;

  /** Events shown on the calendar: without removed items, and without paid ones when hidden. */
  readonly shown = computed(() => {
    const h = this.hidden();
    const hidePaid = this.hidePaid();
    return this.events().filter((e) => !h.has(e.id) && !(hidePaid && e.status === 'paid'));
  });

  async loadPrefs(): Promise<void> {
    if (this.prefsLoaded) return;
    this.prefsLoaded = true;
    try {
      this.hidden.set(new Set(JSON.parse((await SecureStore.get({ key: HIDDEN_KEY })).value ?? '[]') as string[]));
      this.hidePaid.set((await SecureStore.get({ key: HIDE_PAID_KEY })).value === '1');
    } catch {
      /* first run */
    }
  }

  async setHidePaid(on: boolean): Promise<void> {
    this.hidePaid.set(on);
    await SecureStore.set({ key: HIDE_PAID_KEY, value: on ? '1' : '0' }).catch(() => undefined);
  }

  /** Removes paid items from the calendar. Done personal reminders are deleted; bills, EMIs and renewals are only hidden here. */
  async removePaid(events: readonly CalendarEvent[]): Promise<number> {
    const paid = events.filter((e) => e.status === 'paid');
    if (!paid.length) return 0;
    const next = new Set(this.hidden());
    for (const e of paid) {
      if (e.kind === 'reminder') await this.store.reminders.remove(e.entityId).catch(() => undefined);
      next.add(e.id);
    }
    this.hidden.set(next);
    await SecureStore.set({ key: HIDDEN_KEY, value: JSON.stringify([...next].slice(-500)) }).catch(() => undefined);
    return paid.length;
  }

  readonly eventDates = computed(() => new Set(this.shown().map((e) => e.date)));
  /** Most urgent status per day (for coloured dots): overdue > due > upcoming > unknown > paid. */
  readonly dayStatus = computed(() => {
    const rank = { overdue: 0, due: 1, upcoming: 2, unknown: 3, paid: 4 } as const;
    const m = new Map<IsoDate, DueEvent['status']>();
    for (const e of this.shown()) {
      const cur = m.get(e.date);
      if (!cur || rank[e.status] < rank[cur]) m.set(e.date, e.status);
    }
    return m;
  });

  /** 6-week grid starting on Sunday, matching the mockup. */
  readonly grid = computed<CalendarDay[]>(() => {
    const m = this.month();
    const first = startOfMonth(m);
    const start = addDays(first, -first.getDay());
    const today = toIsoDate(new Date());
    const dates = this.eventDates();
    const weeks = Math.ceil((first.getDay() + new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => {
      const d = addDays(start, i);
      const iso = toIsoDate(d);
      return { date: iso, day: d.getDate(), inMonth: d.getMonth() === m.getMonth(), isToday: iso === today, hasEvents: dates.has(iso) };
    });
  });

  readonly selectedEvents = computed(() => this.shown().filter((e) => e.date === this.selected()));
  readonly upcomingEvents = computed(() => {
    const today = toIsoDate(new Date());
    return this.shown().filter((e) => (e.date >= today && e.status !== 'paid') || (e.status === 'overdue')).slice(0, 8);
  });

  load(force = false) {
    return Promise.all([this.store.loadCore(force), this.store.reminders.load(force)]);
  }


  /**
   * Keeps the calendar current while it is on screen: reloads bills, loans, policies,
   * subscriptions, reminders and payments now and every minute (Realtime also pushes changes),
   * then re-schedules the phone's reminder notifications.
   */
  startAuto(): void {
    void this.loadPrefs();
    void this.refresh();
    if (this.timer) return;
    this.timer = setInterval(() => void this.refresh(), 60_000);
  }

  stopAuto(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async refresh(): Promise<void> {
    await this.load(true).catch(() => undefined);
    this.tick.update((t) => t + 1);
    await this.scheduleNotifications().catch(() => 0);
  }

  shiftMonth(delta: number) {
    const m = this.month();
    this.month.set(new Date(m.getFullYear(), m.getMonth() + delta, 1));
  }

  addPersonalReminder(title: string, date: IsoDate, amount: Paise | null) {
    return this.store.reminders.add({
      entity_type: 'personal',
      entity_id: null,
      title,
      subtitle: 'Personal reminder',
      amount,
      remind_at: new Date(`${date}T09:00:00`).toISOString(),
      due_date: date,
      done: false,
      dedupe_key: `personal:${crypto.randomUUID()}`,
    });
  }

  /** Rebuilds on-device notifications for every open commitment (idempotent). */
  async scheduleNotifications(): Promise<number> {
    const s = this.settings.settings();
    const drafts = buildReminderDrafts(
      { bills: this.bills.upcoming(), loans: this.store.loans.items(), policies: this.store.policies.items(), subscriptions: this.store.subscriptions.items() },
      s?.reminder_lead_days ?? [3, 0],
    );
    return this.scheduler.sync(drafts, { start: s?.quiet_hours_start ?? null, end: s?.quiet_hours_end ?? null });
  }
}
