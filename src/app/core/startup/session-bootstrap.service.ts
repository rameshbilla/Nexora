import { inject, Injectable, NgZone } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { CardBillsService } from '../../features/bills/card-bills.service';
import { UtilityBillsService } from '../../features/bills/utility-bills.service';
import { BudgetAlertService } from '../../features/finance/budget-alert.service';
import { InsightsService } from '../../features/finance/insights.service';
import { WidgetService } from '../../features/finance/widget.service';
import { BillsManagerService } from '../../features/bills/manager/bills-manager.service';
import { CalendarService } from '../../features/calendar/calendar.service';
import { FinanceService } from '../../features/finance/finance.service';
import { CustomersService } from '../../features/customers/customers.service';
import { PortalService } from '../../features/portal/portal.service';
import { SmsImportService } from '../../features/messages/sms-import.service';
import { SmsWatchService } from '../../features/messages/sms-watch.service';
import { DataGateway } from '../data/data-gateway';
import { SupabaseGateway } from '../data/supabase.gateway';
import { LocalDbService } from '../db/local-db.service';
import { isNative } from '../native/platform';
import { PushRegistrationService } from '../notifications/push-registration.service';
import { ShareIntake, SharedPayload } from '../native/share-intake';
import { sharedUrlOnly, sourceForUrl } from '../../shared/domain/smart-links';
import { AppLockService } from '../security/app-lock.service';
import { SettingsService } from '../settings/settings.service';
import { AppConfigService } from '../config/app-config.service';
import { DataStore } from '../state/data-store';

/**
 * Runs once per signed-in session: loads settings, starts Realtime, wires offline sync,
 * share intents and notification taps, purges expired OTPs and schedules reminders.
 */
@Injectable({ providedIn: 'root' })
export class SessionBootstrapService {
  private readonly settings = inject(SettingsService);
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly local = inject(LocalDbService);
  private readonly lock = inject(AppLockService);
  private readonly calendar = inject(CalendarService);
  private readonly billsManager = inject(BillsManagerService);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);
  private readonly push = inject(PushRegistrationService);
  private readonly sms = inject(SmsImportService);
  private readonly smsWatch = inject(SmsWatchService);
  private readonly finance = inject(FinanceService);
  private readonly cardBills = inject(CardBillsService);
  private readonly utilityBills = inject(UtilityBillsService);
  private readonly budgets = inject(BudgetAlertService);
  private readonly insights = inject(InsightsService);
  private readonly widget = inject(WidgetService);
  private readonly appConfig = inject(AppConfigService);
  private readonly portal = inject(PortalService);
  private readonly customers = inject(CustomersService);
  private started = false;

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    await this.settings.load().catch(() => undefined);
    await this.lock.init();
    this.store.startRealtime();
    // Admin Console: device / version statistics, feature switches and the user's Home layout.
    void this.appConfig.heartbeat();
    void this.appConfig.loadPrefs();
    // Is this a tenant / borrower, or an owner with customers?
    void this.portal.load();
    void this.customers.checkOwner();

    window.addEventListener('online', () => void this.flush());
    void this.flush();
    void this.local.purgeExpiredOtps();
    // Remove alerts that were never real money movement (IPO/mandate requests etc.) from totals.
    // Then: credit card statements in saved messages become bills; budgets are checked.
    void this.finance
      .revalidateImported()
      .catch(() => undefined)
      .then(() => this.cardBills.scanSavedOnce().catch(() => 0))
      // Electricity / water / internet bill and payment messages update the matching bills.
      .then(async (n) => n + (await this.utilityBills.scanSavedOnce().catch(() => 0)))
      .then((n) => (n ? this.calendar.scheduleNotifications().catch(() => 0) : 0))
      .then(() => this.budgets.check().catch(() => 0))
      .then(() => this.insights.runAll().catch(() => undefined))
      .then(() => this.widget.start());

    if (isNative()) {
      await ShareIntake.addListener('shared', (p) => this.zone.run(() => this.openShared(p)));
      const { payload } = await ShareIntake.consume();
      if (payload) this.openShared(payload);

      await LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
        const link = (e.notification.extra as { link?: string } | undefined)?.link;
        if (link) this.zone.run(() => void this.router.navigateByUrl(link));
      });
      await App.addListener('resume', () => {
        void this.flush();
        void this.local.purgeExpiredOtps();
        void this.sms.importNew().catch(() => undefined);
        void this.appConfig.load();
        void this.appConfig.heartbeat();
        // Also notices a suspension while the app was in the background.
        void this.portal.load();
      });
      // First import, then keep SMS (and OTPs) current while the app is open.
      void this.sms.importNew().catch(() => undefined).finally(() => void this.smsWatch.start());
      void this.push.register().catch(() => undefined);
    }

    await this.calendar.load();
    // Recurring bills and daily items that became due since the app was last open.
    await this.billsManager.run().catch(() => 0);
    await this.calendar.scheduleNotifications().catch(() => 0);
  }

  private openShared(p: SharedPayload): void {
    if (p.kind === 'text' && p.text) {
      // A bare link (shared from Chrome, Drive, Gmail…) is saved in Smart Links; message text
      // goes to the bank-alert reader, which also offers Smart Links.
      const url = sharedUrlOnly(p.text);
      if (url) void this.router.navigate(['/links/new'], { queryParams: { source: sourceForUrl(url) }, state: { url } });
      else void this.router.navigate(['/share'], { state: { text: p.text } });
    } else if (p.kind === 'file') {
      void this.router.navigate(['/documents'], { state: { sharedFile: p } });
    }
  }

  private async flush(): Promise<void> {
    if (this.gateway instanceof SupabaseGateway && navigator.onLine) {
      const n = await this.gateway.flushOutbox().catch(() => 0);
      if (n > 0) await this.store.refreshAll();
    }
  }

  reset(): void {
    this.started = false;
    this.store.reset();
    this.settings.reset();
    this.appConfig.resetUser();
  }
}
