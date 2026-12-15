import { computed, inject, Injectable } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNative } from '../../../core/native/platform';
import { notificationId } from '../../../core/notifications/reminder-scheduler.service';
import { SettingsService } from '../../../core/settings/settings.service';
import { DataStore } from '../../../core/state/data-store';
import { todayIso } from '../../../shared/domain/day-math';
import { alertPrefs, chitReminderDrafts, lendingReminderDrafts } from '../../../shared/domain/finance-alerts';
import { ReminderDraft } from '../../../shared/domain/reminders';
import { FinanceAlertPrefs } from '../../../shared/models/domain';

const DAILY_EXPENSE = 'fin:daily-expense';
const BANK_INTEREST = 'fin:bank-interest';

/**
 * Finance notifications. One-off reminders (chit instalments, collections, repayments) are
 * returned as drafts for the app's reminder scheduler, which keeps them free of duplicates.
 * The two daily reminders (log today's spending, record bank interest) repeat at the user's
 * time and are kept apart from that sync. Each category can be switched off.
 */
@Injectable({ providedIn: 'root' })
export class FinanceAlertsService {
  private readonly store = inject(DataStore);
  private readonly settings = inject(SettingsService);

  readonly prefs = computed<FinanceAlertPrefs>(() => alertPrefs(this.settings.settings()?.finance_alerts));

  async savePrefs(patch: Partial<FinanceAlertPrefs>): Promise<void> {
    if (!this.settings.settings()) await this.settings.load();
    await this.settings.update({ finance_alerts: { ...this.prefs(), ...patch } });
  }

  /** Chit and lending reminders for the scheduler (loads what it needs). */
  async drafts(): Promise<ReminderDraft[]> {
    await Promise.all([this.store.chitFunds.load(), this.store.chitInstallments.load(), this.store.lendingRecords.load(), this.store.lendingPayments.load(), this.store.lendingRates.load()]);
    const prefs = this.prefs();
    const today = todayIso();
    const leads = this.settings.settings()?.reminder_lead_days ?? [3, 0];
    return [
      ...chitReminderDrafts(this.store.chitFunds.items(), this.store.chitInstallments.items(), prefs, today),
      ...lendingReminderDrafts(
        this.store.lendingRecords.items(),
        this.store.lendingPayments.items().filter((p) => !p.deleted_at),
        this.store.lendingRates.items().filter((r) => !r.deleted_at),
        prefs,
        leads,
        today,
      ),
    ];
  }

  /** (Re)schedules the repeating daily reminders to match the switches. */
  async syncDaily(): Promise<void> {
    if (!isNative()) return;
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
    await this.store.interestAccounts.load().catch(() => undefined);
    const p = this.prefs();
    const ids = [notificationId(DAILY_EXPENSE), notificationId(BANK_INTEREST)];
    await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) }).catch(() => undefined);
    const wanted = [];
    if (p.daily_expense) {
      const [hour, minute] = p.daily_expense_time.split(':').map(Number);
      wanted.push({
        id: ids[0],
        title: 'Log today’s spending',
        body: 'Add any cash or UPI spends from today to keep your money manager up to date.',
        schedule: { on: { hour, minute }, allowWhileIdle: true },
        extra: { link: '/money/new', keep: true },
        smallIcon: 'ic_stat_nexora',
      });
    }
    const tracked = this.store.interestAccounts.items().filter((a) => !a.deleted_at && a.reminders_on);
    if (p.bank_interest && tracked.length) {
      const [hour, minute] = p.bank_interest_time.split(':').map(Number);
      wanted.push({
        id: ids[1],
        title: 'Record today’s bank interest',
        body: tracked.length === 1 ? `Add the interest credited to ${tracked[0].nickname || tracked[0].institution}.` : `Add the interest credited to your ${tracked.length} tracked accounts.`,
        schedule: { on: { hour, minute }, allowWhileIdle: true },
        extra: { link: tracked.length === 1 ? `/bank-interest/${tracked[0].id}` : '/bank-interest', keep: true },
        smallIcon: 'ic_stat_nexora',
      });
    }
    if (wanted.length) await LocalNotifications.schedule({ notifications: wanted });
  }
}
