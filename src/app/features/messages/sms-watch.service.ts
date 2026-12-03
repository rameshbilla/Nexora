import { inject, Injectable, NgZone } from '@angular/core';
import { App } from '@capacitor/app';
import { PluginListenerHandle } from '@capacitor/core';
import { SMS_SOURCE } from '../../core/native/sms-inbox';
import { ToastService } from '../../core/ui/toast.service';
import { BudgetAlertService } from '../finance/budget-alert.service';
import { InsightsService } from '../finance/insights.service';
import { CalendarService } from '../calendar/calendar.service';
import { SmsImportService } from './sms-import.service';

/** Check for new SMS this often while the app is open (backup for the native observer). */
export const SMS_POLL_MS = 10_000;

/**
 * Keeps imported SMS current while Nexora is open:
 *  - the native observer (SmsInboxPlugin) fires `smsChanged` within a second of a new SMS;
 *  - a 10-second check runs as a backup while the app is in the foreground;
 *  - both pause in the background (Android does not let apps poll SMS while closed; the next
 *    open or resume imports anything that arrived meanwhile).
 * Each import reads only new messages, so frequent checks are cheap. New OTPs are announced.
 */
@Injectable({ providedIn: 'root' })
export class SmsWatchService {
  private readonly sms = inject(SmsImportService);
  private readonly source = inject(SMS_SOURCE);
  private readonly toast = inject(ToastService);
  private readonly zone = inject(NgZone);
  private readonly budgets = inject(BudgetAlertService);
  private readonly insights = inject(InsightsService);
  private readonly calendar = inject(CalendarService);
  private timer: ReturnType<typeof setInterval> | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private handles: PluginListenerHandle[] = [];
  private started = false;

  async start(): Promise<void> {
    if (this.started || !this.source.available()) return;
    if ((await this.sms.permission().catch(() => 'unavailable')) !== 'granted') return;
    this.started = true;
    await this.source.plugin.startWatching().catch(() => undefined);
    this.handles.push(await this.source.plugin.addListener('smsChanged', () => this.zone.run(() => this.soon())));
    this.handles.push(
      await App.addListener('appStateChange', ({ isActive }) =>
        this.zone.run(() => {
          if (isActive) {
            this.resume();
            this.soon();
          } else this.pause();
        }),
      ),
    );
    this.resume();
    this.soon();
  }

  async stop(): Promise<void> {
    this.pause();
    for (const h of this.handles) await h.remove();
    this.handles = [];
    this.started = false;
  }

  private resume() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), SMS_POLL_MS);
  }

  private pause() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Import shortly after a change event (several events can arrive for one SMS). */
  private soon() {
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.tick(), 600);
  }

  private async tick(): Promise<void> {
    if (this.sms.running()) return;
    try {
      const r = await this.sms.importNew();
      const otp = r.newOtps.at(-1);
      if (otp) await this.toast.show(`New OTP from ${otp.sender}: ${otp.code}`, 'info');
      // New spends can cross a budget; new card statements need reminders.
      if (r.transactions) await this.budgets.check().catch(() => 0);
      // A new payment may settle a bill: the calendar shows it paid right away.
      if (r.transactions) await this.calendar.afterNewTransactions().catch(() => undefined);
      // New spends, refunds or AutoPay notices: re-run the smart checks.
      if (r.messages) await this.insights.runAll().catch(() => undefined);
      if (r.cardBills) await this.calendar.scheduleNotifications().catch(() => 0);
    } catch {
      /* offline or permission revoked: the next tick retries */
    }
  }
}
