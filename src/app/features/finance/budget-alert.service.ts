import { inject, Injectable } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNative } from '../../core/native/platform';
import { SecureStore } from '../../core/native/secure-storage';
import { notificationId } from '../../core/notifications/reminder-scheduler.service';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { budgetAlertKey, budgetAlertText, budgetStatuses, BudgetStatus } from '../../shared/domain/budget-status';

const SENT_KEY = 'budget.alerts.sent';

/**
 * Warns once when a budget reaches its alert % (default 80%) and once more when it is
 * exceeded, each month. Runs after new SMS are imported and when the app starts.
 * Notifications carry the category and amounts only.
 */
@Injectable({ providedIn: 'root' })
export class BudgetAlertService {
  private readonly store = inject(DataStore);
  private readonly toast = inject(ToastService);
  private checking = false;

  statuses(today: Date = new Date()): BudgetStatus[] {
    return budgetStatuses(
      { budgets: this.store.budgets.items(), transactions: this.store.transactions.items(), expenses: this.store.expenses.items(), categories: this.store.categories.items() },
      today,
    );
  }

  /** Sends alerts not sent yet. Returns how many were sent. */
  async check(): Promise<number> {
    if (this.checking) return 0;
    this.checking = true;
    try {
      const s = this.store;
      await Promise.all([s.budgets.load(), s.transactions.load(), s.expenses.load(), s.categories.load()]);
      if (!s.budgets.items().length) return 0;
      const sent = new Set<string>(JSON.parse((await SecureStore.get({ key: SENT_KEY }).catch(() => ({ value: null }))).value ?? '[]') as string[]);
      const due = this.statuses()
        .map((st) => ({ st, key: budgetAlertKey(st) }))
        .filter((x): x is { st: BudgetStatus; key: string } => !!x.key && !sent.has(x.key));
      if (!due.length) return 0;

      for (const { st, key } of due) {
        const { title, body } = budgetAlertText(st);
        if (isNative() && (await LocalNotifications.checkPermissions().catch(() => ({ display: 'denied' }))).display === 'granted') {
          await LocalNotifications.schedule({
            notifications: [{ id: notificationId(`budget:${key}`), title, body, schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true }, extra: { link: '/finance/budgets' }, smallIcon: 'ic_stat_nexora' }],
          }).catch(() => undefined);
        }
        await this.toast.show(`${title}. ${body}`, st.level === 'over' ? 'error' : 'info');
        sent.add(key);
      }
      // Keep the list small: only this year's keys matter.
      const year = String(new Date().getFullYear());
      await SecureStore.set({ key: SENT_KEY, value: JSON.stringify([...sent].filter((k) => k.includes(`:${year}-`)).slice(-200)) }).catch(() => undefined);
      return due.length;
    } finally {
      this.checking = false;
    }
  }
}
