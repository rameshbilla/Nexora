import { computed, inject, Injectable } from '@angular/core';
import { DataStore } from '../../core/state/data-store';
import { BILL_TYPES, LOAN_TYPES, POLICY_TYPES } from '../../shared/domain/catalog';
import { daysBetween, fromIsoDate, startOfMonth } from '../../shared/domain/dates';
import { nextEmiDate } from '../../shared/domain/loan-math';
import { Paise, TileColor } from '../../shared/models/domain';
import { BillsService } from '../bills/bills.service';
import { FinanceService } from '../finance/finance.service';
import { MoneyCareService } from '../finance/money-care.service';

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
  private readonly bills = inject(BillsService);
  private readonly moneyCare = inject(MoneyCareService);

  readonly loading = computed(() => this.store.transactions.loading() || this.store.bills.loading());
  readonly error = computed(() => this.store.transactions.error() ?? this.store.bills.error());
  readonly balance = this.finance.balance;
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

    for (const v of this.bills.upcoming()) {
      if (v.daysToDue > 30) continue;
      const meta = BILL_TYPES[v.bill.bill_type];
      out.push({
        id: `bill-${v.bill.id}`,
        title: `${meta.label} Bill`,
        subtitle: label(v.daysToDue),
        amount: v.bill.expected_amount - v.paidAmount,
        icon: v.bill.bill_type === 'electricity' ? 'calendar' : meta.icon,
        color: v.bill.bill_type === 'electricity' ? 'red' : meta.color,
        daysToDue: v.daysToDue,
        link: `/finance/bills/${v.bill.id}`,
      });
    }
    for (const p of this.store.policies.items()) {
      const d = p.renewal_date ? due(p.renewal_date) : null;
      if (d === null || d < 0 || d > 30 || p.status !== 'confirmed') continue;
      out.push({ id: `pol-${p.id}`, title: p.plan_name, subtitle: `Renewal in ${d} days`, amount: null, icon: POLICY_TYPES[p.policy_type].icon, color: 'blue', daysToDue: d, link: `/finance/policies/${p.id}` });
    }
    for (const l of this.store.loans.items()) {
      const next = nextEmiDate(l);
      if (!next || l.status !== 'confirmed') continue;
      const d = due(next);
      if (d > 30) continue;
      out.push({ id: `emi-${l.id}`, title: `${LOAN_TYPES[l.loan_type].label} EMI`, subtitle: label(d), amount: l.emi_amount, icon: LOAN_TYPES[l.loan_type].icon, color: 'amber', daysToDue: d, link: `/finance/loans/${l.id}` });
    }
    for (const s of this.store.subscriptions.items()) {
      const d = due(s.next_renewal);
      if (!s.active || s.status !== 'confirmed' || d < 0 || d > 14) continue;
      out.push({ id: `sub-${s.id}`, title: s.service, subtitle: `Renews in ${d} days`, amount: s.amount, icon: 'repeat-outline', color: 'violet', daysToDue: d, link: '/finance/policies' });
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
    return this.store.loadCore(force);
  }
}
