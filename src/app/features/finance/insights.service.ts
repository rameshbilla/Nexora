import { computed, inject, Injectable, signal } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNative } from '../../core/native/platform';
import { SecureStore } from '../../core/native/secure-storage';
import { notificationId } from '../../core/notifications/reminder-scheduler.service';
import { SettingsService } from '../../core/settings/settings.service';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { Anomaly, findAnomalies } from '../../shared/domain/anomalies';
import { monthLabel } from '../../shared/domain/dates';
import { detectSubscriptions } from '../../shared/domain/recurring';
import { MoneyCareService } from './money-care.service';

const SEEN_KEY = 'insights.anomalies.seen';
const DISMISSED_KEY = 'insights.anomalies.dismissed';

/**
 * Smart checks on the user's own data, on the phone:
 *  - recurring payments become suggested subscriptions (confirmed in Review or Subscriptions);
 *  - unusual spending (double charges, very large payments, weekly category spikes) is shown on
 *    Home and announced once as a notification;
 *  - a notification on the 1st of each month opens last month's report.
 */
@Injectable({ providedIn: 'root' })
export class InsightsService {
  private readonly store = inject(DataStore);
  private readonly toast = inject(ToastService);
  private readonly moneyCare = inject(MoneyCareService);
  private readonly settings = inject(SettingsService);
  private readonly dismissed = signal<ReadonlySet<string>>(new Set());
  private dismissedLoaded = false;
  private running = false;

  /** Current unusual-spend findings (last 14 days) the user has not dismissed. */
  readonly anomalies = computed<Anomaly[]>(() => {
    const d = this.dismissed();
    return findAnomalies(this.store.transactions.items(), this.store.categories.items()).filter((a) => !d.has(a.key));
  });

  async loadDismissed(): Promise<void> {
    if (this.dismissedLoaded) return;
    this.dismissedLoaded = true;
    this.dismissed.set(new Set(await this.readKeys(DISMISSED_KEY)));
  }

  async dismiss(key: string): Promise<void> {
    const next = new Set(this.dismissed());
    next.add(key);
    this.dismissed.set(next);
    await SecureStore.set({ key: DISMISSED_KEY, value: JSON.stringify([...next].slice(-300)) }).catch(() => undefined);
  }

  /** Runs every check. Safe to call often. */
  async runAll(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await Promise.all([this.store.transactions.load(), this.store.categories.load(), this.store.subscriptions.load(), this.loadDismissed()]);
      await this.suggestSubscriptions().catch(() => 0);
      await this.announceAnomalies().catch(() => 0);
      await this.scheduleMonthlyReport().catch(() => undefined);
      // Late refunds and AutoPay debits announced by the bank.
      await this.moneyCare.announce().catch(() => undefined);
    } finally {
      this.running = false;
    }
  }

  /** Adds detected recurring payments as suggested subscriptions. Returns how many were added. */
  async suggestSubscriptions(): Promise<number> {
    const found = detectSubscriptions(this.store.transactions.items(), this.store.subscriptions.items());
    let added = 0;
    for (const f of found) {
      try {
        await this.store.subscriptions.add({ service: f.service.slice(0, 80), amount: f.amount, cycle: f.cycle, next_renewal: f.nextRenewal, active: true, status: 'suggested' });
        added++;
      } catch {
        /* offline: tried again next time */
      }
    }
    if (added) await this.toast.show(`Found ${added} subscription${added === 1 ? '' : 's'} in your payments. Confirm ${added === 1 ? 'it' : 'them'} in Review.`, 'info');
    return added;
  }

  private async readKeys(key: string): Promise<string[]> {
    try {
      return JSON.parse((await SecureStore.get({ key })).value ?? '[]') as string[];
    } catch {
      return [];
    }
  }

  private async announceAnomalies(): Promise<number> {
    const seen = new Set(await this.readKeys(SEEN_KEY));
    const fresh = this.anomalies().filter((a) => !seen.has(a.key));
    if (!fresh.length) return 0;
    const canNotify = isNative() && (await LocalNotifications.checkPermissions().catch(() => ({ display: 'denied' }))).display === 'granted';
    for (const a of fresh.slice(0, 3)) {
      if (canNotify) {
        await LocalNotifications.schedule({
          notifications: [
            {
              id: notificationId(`anomaly:${a.key}`),
              title: a.title,
              body: a.detail,
              schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true },
              extra: { link: a.transactionId ? `/finance/transactions/${a.transactionId}` : '/tabs/home' },
              smallIcon: 'ic_stat_nexora',
            },
          ],
        }).catch(() => undefined);
      }
    }
    await this.toast.show(fresh[0].title, 'info');
    for (const a of fresh) seen.add(a.key);
    await SecureStore.set({ key: SEEN_KEY, value: JSON.stringify([...seen].slice(-300)) }).catch(() => undefined);
    return fresh.length;
  }

  /** "Your November report is ready" at 9 AM on the 1st of next month. Kept when reminders are rescheduled. */
  async scheduleMonthlyReport(): Promise<void> {
    if (!isNative() || (await LocalNotifications.checkPermissions()).display !== 'granted') return;
    const now = new Date();
    const at = new Date(now.getFullYear(), now.getMonth() + 1, 1, 9, 0, 0);
    const month = new Date(now.getFullYear(), now.getMonth(), 1);
    const ym = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    const id = notificationId(`report:${ym}`);
    const pending = await LocalNotifications.getPending();
    // Notifications → "Monthly money summary" off: cancel this month's and schedule nothing.
    if (this.settings.settings()?.finance_alerts?.monthly_summary === false) {
      if (pending.notifications.some((n) => n.id === id)) await LocalNotifications.cancel({ notifications: [{ id }] });
      return;
    }
    if (pending.notifications.some((n) => n.id === id)) return;
    await LocalNotifications.schedule({
      notifications: [
        {
          id,
          title: `Your ${monthLabel(month)} money report is ready`,
          body: 'See where your money went, what you saved and how your budgets did.',
          schedule: { at, allowWhileIdle: true },
          extra: { link: `/finance/report?month=${ym}`, keep: true },
          smallIcon: 'ic_stat_nexora',
        },
      ],
    });
  }
}
