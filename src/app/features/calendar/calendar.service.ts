import { computed, inject, Injectable, Injector, signal } from '@angular/core';
import { ReminderSchedulerService } from '../../core/notifications/reminder-scheduler.service';
import { SettingsService } from '../../core/settings/settings.service';
import { DataStore } from '../../core/state/data-store';
import { addDays, startOfMonth, toIsoDate } from '../../shared/domain/dates';
import { buildReminderDrafts } from '../../shared/domain/reminders';
import { deadlines } from '../../shared/domain/personal-vault';
import { noteReminderDrafts } from '../../shared/domain/notes';
import { linkDueEvents, linkReminderDrafts } from '../../shared/domain/smart-links';
import { taskReminderDrafts } from '../../shared/domain/tasks';
import { eventReminderDrafts } from '../../shared/domain/events';
import { lendingDueEvents } from '../../shared/domain/lending-calendar';
import { maskMedicineEvents, medicineDueEvents, medicineReminderDrafts } from '../../shared/domain/medicines';
import { chitDueEvents } from '../../shared/domain/chit-calendar';
import { emiDates } from '../../shared/domain/loan-math';
import { buildDueEvents, DueEvent } from '../../shared/domain/calendar-events';
import { IsoDate, Paise } from '../../shared/models/domain';
import { SecureStore } from '../../core/native/secure-storage';
import { BillsService } from '../bills/bills.service';
import { FinanceAlertsService } from '../money/shared/finance-alerts.service';
import { DailySummaryService } from '../tasks/daily-summary.service';

const HIDDEN_KEY = 'calendar.hidden';
const HIDE_PAID_KEY = 'calendar.hidePaid';
/** EMIs, premiums, renewals and subscriptions the user marked paid by hand: event id → date. */
const MARKED_KEY = 'calendar.markedPaid';

/** A due date shown on the calendar (see shared/domain/calendar-events.ts). */
export type CalendarEvent = DueEvent;

/** How far ahead the reminder lists look (later dates are on the grid). */
export const UPCOMING_DAYS = 20;

export interface CalendarDay {
  date: IsoDate;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  hasEvents: boolean;
}

/** Coming dates first: open items by due date (earliest on top), paid items after them, latest paid first. */
export function soonestFirst(list: readonly CalendarEvent[]): CalendarEvent[] {
  return [...list].sort((a, b) => {
    const ap = a.status === 'paid' ? 1 : 0;
    const bp = b.status === 'paid' ? 1 : 0;
    if (ap !== bp) return ap - bp;
    if (ap) return (b.paidOn ?? b.date).localeCompare(a.paidOn ?? a.date);
    return a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
  });
}

@Injectable({ providedIn: 'root' })
export class CalendarService {
  private readonly store = inject(DataStore);
  private readonly bills = inject(BillsService);
  private readonly settings = inject(SettingsService);
  private readonly scheduler = inject(ReminderSchedulerService);
  private readonly financeAlerts = inject(FinanceAlertsService);
  private readonly summaries = inject(DailySummaryService);
  private readonly injector = inject(Injector);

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
    return this.dueEventsBetween(r.from, r.to);
  });

  /** Every due date (bills, EMIs, premiums, renewals, subscriptions, reminders) between two dates, with paid status. */
  dueEventsBetween(from: Date, to: Date): CalendarEvent[] {
    const marked = this.marked();
    return buildDueEvents(
      {
        bills: this.store.bills.items(),
        billPayments: this.store.billPayments.items(),
        billCategories: this.store.billCategories.items(),
        billTemplates: this.store.billTemplates.items(),
        loans: this.store.loans.items(),
        policies: this.store.policies.items(),
        subscriptions: this.store.subscriptions.items(),
        reminders: this.store.reminders.items(),
        emiPayments: this.store.emiPayments.items(),
        transactions: this.store.transactions.items(),
        warranties: this.store.warranties.items(),
        warrantyCoverages: this.store.warrantyCoverages.items(),
        vaultDeadlines: this.vaultDeadlines(),
      },
      from,
      to,
      new Date(),
    )
      .map((e) => (e.status !== 'paid' && marked[e.id] ? { ...e, status: 'paid' as const, paidOn: marked[e.id], subtitle: 'Marked paid' } : e))
      .concat(this.lendingEvents(from, to), this.chitEvents(from, to), linkDueEvents(this.store.smartLinks.items(), toIsoDate(from), toIsoDate(to), toIsoDate(new Date())), medicineDueEvents(this.store.medicineStock.items(), this.store.medicines.items(), toIsoDate(from), toIsoDate(to), toIsoDate(new Date())));
  }

  /** Chit instalments: every month on its due date until the chit is complete. */
  private chitEvents(from: Date, to: Date): CalendarEvent[] {
    return chitDueEvents(this.store.chitFunds.items(), this.store.chitInstallments.items(), toIsoDate(from), toIsoDate(to), toIsoDate(new Date()));
  }

  /** Money lent and borrowed: amounts given, payments, overdue and coming dues (worked out from the lending records). */
  private lendingEvents(from: Date, to: Date): CalendarEvent[] {
    return lendingDueEvents(this.store.lendingRecords.items(), this.store.lendingPayments.items(), this.store.lendingRates.items(), toIsoDate(from), toIsoDate(to), toIsoDate(new Date()));
  }

  /** Manual "paid" marks (kept on this phone). */
  /** Personal Vault expiry dates (documents and vehicle dates). */
  private readonly vaultDeadlines = computed(() => deadlines(this.store.vaultDocuments.items(), this.store.vaultEntities.items()));

  readonly marked = signal<Readonly<Record<string, IsoDate>>>({});

  /** Paid items the user removed from the calendar, and the "hide paid" switch (kept on this phone). */
  readonly hidden = signal<ReadonlySet<string>>(new Set());
  /** On by default: an item marked paid leaves the list (the switch shows paid ones again). */
  readonly hidePaid = signal(true);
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
      this.hidePaid.set((await SecureStore.get({ key: HIDE_PAID_KEY })).value !== '0');
      this.marked.set(JSON.parse((await SecureStore.get({ key: MARKED_KEY })).value ?? '{}') as Record<string, IsoDate>);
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

  /**
   * Marks a due item paid. A bill's current due records a real payment (so the next cycle is
   * created); a personal reminder is marked done; other items are marked on this phone.
   */
  async markPaid(e: CalendarEvent): Promise<void> {
    const today = toIsoDate(new Date());
    if (e.kind === 'bill') {
      const bill = this.store.bills.items().find((b) => b.id === e.entityId);
      if (bill && bill.due_date === e.date) {
        if (bill.bill_type !== 'credit_card') {
          // Bills Manager also records the expense (loaded here: it uses this service itself).
          const { BillsManagerService } = await import('../bills/manager/bills-manager.service');
          const manager = this.injector.get(BillsManagerService);
          await manager.load();
          await manager.payInFull(bill.id);
          return;
        }
        await this.bills.recordPayment(bill, { amount: e.amount ?? bill.expected_amount, paidAt: new Date().toISOString(), reference: null, transactionId: null });
        return;
      }
    }
    if (e.kind === 'reminder') {
      await this.store.reminders.patch(e.entityId, { done: true });
      return;
    }
    if (e.kind === 'emi' && (await this.markEmi(e, true))) return;
    await this.saveMarked({ ...this.marked(), [e.id]: today });
  }

  /** Undoes a manual mark. Recorded bill payments are undone from the bill screen. */
  async markUnpaid(e: CalendarEvent): Promise<boolean> {
    if (e.kind === 'reminder') {
      await this.store.reminders.patch(e.entityId, { done: false });
      return true;
    }
    if (e.kind === 'emi' && (await this.markEmi(e, false))) return true;
    if (!this.marked()[e.id]) return false;
    const { [e.id]: _, ...rest } = this.marked();
    await this.saveMarked(rest);
    return true;
  }

  /** Whether "Not recurring" applies: a repeating bill or an active subscription. */
  canStopRepeating(e: CalendarEvent): boolean {
    if (e.kind === 'lending' || e.kind === 'chit' || e.kind === 'medicine') return false;
    if (e.kind === 'bill') return (this.store.bills.items().find((b) => b.id === e.entityId)?.recurrence ?? 'none') !== 'none';
    return e.kind === 'subscription';
  }

  /**
   * "Not recurring": a bill stops repeating (only its current due date stays); a subscription is
   * switched off, so none of its future renewals are listed.
   */
  async stopRepeating(e: CalendarEvent): Promise<void> {
    if (e.kind === 'bill') await this.store.bills.patch(e.entityId, { recurrence: 'none' });
    else if (e.kind === 'subscription') await this.store.subscriptions.patch(e.entityId, { active: false });
    await this.scheduleNotifications().catch(() => 0);
  }

  /** EMI paid / not paid, saved to the account (same mark as on the Loan screen). False if the loan is gone. */
  private async markEmi(e: CalendarEvent, paid: boolean): Promise<boolean> {
    const loan = this.store.loans.items().find((l) => l.id === e.entityId);
    if (!loan) return false;
    const no = emiDates(loan).indexOf(e.date) + 1;
    if (no <= 0) return false;
    const existing = this.store.emiPayments.items().find((p) => p.loan_id === loan.id && p.installment_no === no && !p.deleted_at);
    if (existing) await this.store.emiPayments.patch(existing.id, { paid });
    else await this.store.emiPayments.add({ loan_id: loan.id, installment_no: no, due_date: e.date, amount: Math.max(1, loan.emi_amount), transaction_id: null, paid });
    // An old phone-only mark for this EMI would otherwise keep it paid.
    if (this.marked()[e.id]) {
      const { [e.id]: _, ...rest } = this.marked();
      await this.saveMarked(rest);
    }
    return true;
  }

  /** Hides any item (paid or not) from the calendar on this phone. */
  async hide(e: CalendarEvent): Promise<void> {
    const next = new Set(this.hidden());
    next.add(e.id);
    this.hidden.set(next);
    await SecureStore.set({ key: HIDDEN_KEY, value: JSON.stringify([...next].slice(-500)) }).catch(() => undefined);
  }

  /**
   * Removes an item from the calendar. A personal reminder is deleted; a bill, EMI, premium or
   * renewal date is removed from this list only (the bill / loan / policy itself is kept, and
   * "Show hidden" brings it back).
   */
  async remove(e: CalendarEvent): Promise<void> {
    if (e.kind === 'reminder') await this.store.reminders.remove(e.entityId);
    await this.hide(e);
  }

  /** Shows every hidden item again. */
  async unhideAll(): Promise<void> {
    this.hidden.set(new Set());
    await SecureStore.remove({ key: HIDDEN_KEY }).catch(() => undefined);
  }

  private async saveMarked(m: Record<string, IsoDate>): Promise<void> {
    this.marked.set(m);
    // Keep the most recent 500 marks.
    const trimmed = Object.fromEntries(Object.entries(m).slice(-500));
    await SecureStore.set({ key: MARKED_KEY, value: JSON.stringify(trimmed) }).catch(() => undefined);
  }

  /**
   * Everything except items the user removed, paid ones included. The month grid and past
   * dates use this, so what was paid on an earlier day stays visible there ("Hide paid" only
   * tidies today's and the upcoming lists).
   */
  readonly visible = computed(() => {
    const h = this.hidden();
    return this.events().filter((e) => !h.has(e.id));
  });

  readonly eventDates = computed(() => new Set(this.visible().map((e) => e.date)));
  /** Most urgent status per day (for coloured dots): overdue > due > upcoming > unknown > paid. */
  readonly dayStatus = computed(() => {
    const rank = { overdue: 0, due: 1, upcoming: 2, unknown: 3, paid: 4 } as const;
    const m = new Map<IsoDate, DueEvent['status']>();
    for (const e of this.visible()) {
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

  /**
   * The reminders list: from the start of this month up to 20 days ahead (plus anything
   * still overdue). Later dates stay on the grid and show when their day is tapped.
   */
  readonly listWindow = computed(() => {
    this.tick();
    const now = new Date();
    return { from: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: toIsoDate(addDays(now, UPCOMING_DAYS)) };
  });
  readonly listed = computed(() => {
    const w = this.listWindow();
    return this.shown().filter((e) => (e.date >= w.from && e.date <= w.to) || e.status === 'overdue');
  });

  /** A past day lists everything that was due then, paid or not; today and later follow "Hide paid". */
  readonly selectedEvents = computed(() => {
    const sel = this.selected();
    const past = sel < toIsoDate(new Date());
    return (past ? this.visible() : this.shown()).filter((e) => e.date === sel);
  });
  /** Open items, soonest first: overdue, then due today, then the next coming dates. Paid ones are left out. */
  readonly upcomingEvents = computed(() => {
    const today = toIsoDate(new Date());
    return soonestFirst(this.listed().filter((e) => e.status !== 'paid' && (e.date >= today || e.status === 'overdue')));
  });

  load(force = false) {
    return Promise.all([this.store.loadCore(force), this.store.billCategories.load(force), this.store.billTemplates.load(force), this.store.reminders.load(force), this.store.emiPayments.load(force), this.store.messages.load(), this.store.warranties.load(force), this.store.warrantyCoverages.load(force), this.store.vaultDocuments.load(force), this.store.vaultEntities.load(force), this.store.lendingRecords.load(force), this.store.lendingPayments.load(force), this.store.lendingRates.load(force), this.store.chitFunds.load(force), this.store.chitInstallments.load(force), this.store.smartLinks.load(force), this.store.medicines.load(), this.store.medicineStock.load(), this.loadPrefs()]);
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
    // Bills paid by bank transfer / UPI: mark them paid from the matching transaction.
    await this.bills.autoMatchAll().catch(() => 0);
    this.tick.update((t) => t + 1);
    await this.scheduleNotifications().catch(() => 0);
  }

  /** After new SMS / transactions: mark matching bills paid and refresh reminders. */
  async afterNewTransactions(): Promise<void> {
    if ((await this.bills.autoMatchAll().catch(() => 0)) > 0) await this.scheduleNotifications().catch(() => 0);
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
    // Unlisted reminders are cancelled on sync, so warranties must be loaded first.
    await Promise.all([this.store.warranties.load(), this.store.warrantyCoverages.load(), this.store.vaultDocuments.load(), this.store.vaultEntities.load(), this.store.notes.load(), this.store.calendarEvents.load(), this.store.eventExceptions.load(), this.store.smartLinks.load(), this.store.tasks.load(), this.store.medicines.load(), this.store.medicineStock.load(), this.store.medicineReminders.load()]).catch(() => undefined);
    const s = this.settings.settings();
    const drafts = buildReminderDrafts(
      {
        bills: this.bills.upcoming(),
        loans: this.store.loans.items(),
        policies: this.store.policies.items(),
        subscriptions: this.store.subscriptions.items(),
        warranties: this.store.warranties.items(),
        warrantyCoverages: this.store.warrantyCoverages.items(),
        vaultDeadlines: this.vaultDeadlines(),
      },
      s?.reminder_lead_days ?? [3, 0],
    );
    // Note reminders fire at the exact time the user picked (no lead days).
    drafts.push(...noteReminderDrafts(this.store.notes.items()));
    // Smart Links expiry dates, at the lead days chosen on each link.
    drafts.push(...linkReminderDrafts(this.store.smartLinks.items()));
    // Medicine Cabinet expiry and stock reminders (never name the medicine).
    drafts.push(...medicineReminderDrafts(this.store.medicineReminders.items(), this.store.medicineStock.items(), this.store.medicines.items()));
    // Open tasks: the current date of each, at its time (or 09:00) minus the chosen minutes.
    drafts.push(...taskReminderDrafts(this.store.tasks.items()));
    // Birthdays, anniversaries and other events: the next occurrences only, at the chosen time.
    drafts.push(...eventReminderDrafts(this.store.calendarEvents.items(), this.store.eventExceptions.items()));
    // Chit instalments, lending collections and repayments (each category can be turned off).
    drafts.push(...(await this.financeAlerts.drafts().catch(() => [])));
    void this.financeAlerts.syncDaily().catch(() => undefined);
    void this.summaries.sync((from, to) => maskMedicineEvents(this.dueEventsBetween(from, to))).catch(() => undefined);
    return this.scheduler.sync(drafts, { start: s?.quiet_hours_start ?? null, end: s?.quiet_hours_end ?? null });
  }
}
