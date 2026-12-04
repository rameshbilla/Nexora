import { computed, inject, Injectable } from '@angular/core';
import { DataStore } from '../../core/state/data-store';
import { daysBetween, fromIsoDate, startOfMonth } from '../../shared/domain/dates';
import { Paise, TileColor } from '../../shared/models/domain';
import { FinanceService } from '../finance/finance.service';
import { MoneyCareService } from '../finance/money-care.service';
import { CalendarService } from '../calendar/calendar.service';

export interface Alert {
  id: string;
  title: string;
  subtitle: string;
  amount: Paise | null;
  icon: string;
  color: TileColor;
  daysToDue: number;
  link: string;
}

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly store = inject(DataStore);
  private readonly finance = inject(FinanceService);
  private readonly moneyCare = inject(MoneyCareService);
  private readonly calendar = inject(CalendarService);

  readonly loading = computed(() => this.store.transactions.loading() || this.store.bills.loading());
  readonly error = computed(() => this.store.transactions.error() ?? this.store.bills.error());
  readonly balance = this.finance.balance;
  readonly sheet = this.finance.sheet;
  readonly trend = this.finance.trend;
  /** Always the current month (the Finance screen's month picker must not change the home figures). */
  readonly summary = computed(() => {
    this.finance.transactions();
    return this.finance.summaryFor(startOfMonth(new Date()));
  });
  readonly unreadNotifications = computed(() => this.store.notifications.items().filter((n) => !n.read_at).length);

  /** Bills, EMIs, policy renewals and subscriptions due in the next 30 days, soonest first. */
  readonly alerts = computed<Alert[]>(() => {
    const today = new Date();
    const due = (iso: string) => daysBetween(today, fromIsoDate(iso));
    const label = (d: number) => (d < 0 ? `Overdue by ${-d} day${d === -1 ? '' : 's'}` : d === 0 ? 'Due today' : `Due in ${d} days`);
    const out: Alert[] = [];

    // Bills, EMIs, premiums, renewals, subscriptions and personal reminders come from the calendar,
    // so "Mark paid" / "Hide" there is reflected here too.
    for (const e of this.calendar.shown()) {
      if (e.status === 'paid' || e.status === 'unknown') continue;
      const d = due(e.date);
      if (d > 30 || (e.kind === 'subscription' && d > 14)) continue;
      out.push({ id: e.id, title: e.title, subtitle: label(d), amount: e.amount, icon: e.icon, color: e.color, daysToDue: d, link: e.link });
    }
    for (const m of this.moneyCare.upcomingAutopay()) {
      const d = due(m.nextDebitOn!);
      out.push({ id: `ap-${m.key}`, title: `${m.merchant} AutoPay`, subtitle: d <= 0 ? 'Debits today' : `Debits in ${d} day${d === 1 ? '' : 's'}`, amount: m.nextDebitAmount, icon: 'repeat-outline', color: 'teal', daysToDue: d, link: '/finance/money-care?tab=autopay' });
    }
    for (const r of this.moneyCare.overdueRefunds()) {
      const d = due(r.expectedBy);
      out.push({ id: `rf-${r.key}`, title: `${r.merchant} refund late`, subtitle: `Was due ${-d} day${d === -1 ? '' : 's'} ago`, amount: r.amount, icon: 'return-down-back-outline', color: 'red', daysToDue: d, link: '/finance/money-care?tab=refunds' });
    }
    return out.sort((a, b) => a.daysToDue - b.daysToDue);
  });

  readonly reserveNeeded = computed(() => this.alerts().reduce((s, a) => s + (a.amount ?? 0), 0));

  load(force = false) {
    return this.calendar.load(force);
  }
}
