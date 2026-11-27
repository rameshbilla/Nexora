import { computed, inject, Injectable, signal } from '@angular/core';
import { ReminderSchedulerService } from '../../core/notifications/reminder-scheduler.service';
import { SettingsService } from '../../core/settings/settings.service';
import { DataStore } from '../../core/state/data-store';
import { BILL_TYPES } from '../../shared/domain/catalog';
import { addDays, startOfMonth, toIsoDate } from '../../shared/domain/dates';
import { nextEmiDate } from '../../shared/domain/loan-math';
import { buildReminderDrafts } from '../../shared/domain/reminders';
import { IsoDate, Paise, TileColor } from '../../shared/models/domain';
import { BillsService } from '../bills/bills.service';

export interface CalendarEvent {
  id: string;
  date: IsoDate;
  title: string;
  subtitle: string;
  amount: Paise | null;
  icon: string;
  color: TileColor;
  link: string;
}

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

  readonly events = computed<CalendarEvent[]>(() => {
    const out: CalendarEvent[] = [];
    for (const v of this.bills.upcoming()) {
      const meta = BILL_TYPES[v.bill.bill_type];
      out.push({ id: `b-${v.bill.id}`, date: v.bill.due_date, title: `${meta.label} Bill`, subtitle: 'Due', amount: v.bill.expected_amount - v.paidAmount, icon: meta.icon, color: v.bill.bill_type === 'electricity' ? 'red' : meta.color, link: `/finance/bills/${v.bill.id}` });
    }
    for (const l of this.store.loans.items()) {
      const d = nextEmiDate(l);
      if (d) out.push({ id: `l-${l.id}`, date: d, title: `${l.lender} EMI`, subtitle: 'Loan EMI', amount: l.emi_amount, icon: 'home-outline', color: 'amber', link: `/finance/loans/${l.id}` });
    }
    for (const p of this.store.policies.items()) {
      if (p.renewal_date) out.push({ id: `p-${p.id}`, date: p.renewal_date, title: `${p.plan_name} Renewal`, subtitle: p.insurer, amount: p.premium, icon: 'car-outline', color: 'green', link: `/finance/policies/${p.id}` });
    }
    for (const s of this.store.subscriptions.items()) {
      if (s.active) out.push({ id: `s-${s.id}`, date: s.next_renewal, title: `${s.service} renewal`, subtitle: 'Subscription', amount: s.amount, icon: 'repeat-outline', color: 'violet', link: '/finance/policies' });
    }
    for (const r of this.store.reminders.items()) {
      if (r.entity_type === 'personal' && !r.done) out.push({ id: `r-${r.id}`, date: r.due_date, title: r.title, subtitle: r.subtitle, amount: r.amount, icon: 'notifications-outline', color: 'blue', link: '/tabs/calendar' });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  });

  readonly eventDates = computed(() => new Set(this.events().map((e) => e.date)));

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

  readonly selectedEvents = computed(() => this.events().filter((e) => e.date === this.selected()));
  readonly upcomingEvents = computed(() => {
    const today = toIsoDate(new Date());
    return this.events().filter((e) => e.date >= today).slice(0, 8);
  });

  load(force = false) {
    return Promise.all([this.store.loadCore(force), this.store.reminders.load(force)]);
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
