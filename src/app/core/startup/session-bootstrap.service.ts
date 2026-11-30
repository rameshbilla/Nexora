import { inject, Injectable, NgZone } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { CalendarService } from '../../features/calendar/calendar.service';
import { FinanceService } from '../../features/finance/finance.service';
import { SmsImportService } from '../../features/messages/sms-import.service';
import { DataGateway } from '../data/data-gateway';
import { SupabaseGateway } from '../data/supabase.gateway';
import { LocalDbService } from '../db/local-db.service';
import { isNative } from '../native/platform';
import { PushRegistrationService } from '../notifications/push-registration.service';
import { ShareIntake, SharedPayload } from '../native/share-intake';
import { AppLockService } from '../security/app-lock.service';
import { SettingsService } from '../settings/settings.service';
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
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);
  private readonly push = inject(PushRegistrationService);
  private readonly sms = inject(SmsImportService);
  private readonly finance = inject(FinanceService);
  private started = false;

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    await this.settings.load().catch(() => undefined);
    await this.lock.init();
    this.store.startRealtime();

    window.addEventListener('online', () => void this.flush());
    void this.flush();
    void this.local.purgeExpiredOtps();
    // Remove alerts that were never real money movement (IPO/mandate requests etc.) from totals.
    void this.finance.revalidateImported().catch(() => undefined);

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
      });
      void this.sms.importNew().catch(() => undefined);
      void this.push.register().catch(() => undefined);
    }

    await this.calendar.load();
    await this.calendar.scheduleNotifications().catch(() => 0);
  }

  private openShared(p: SharedPayload): void {
    if (p.kind === 'text' && p.text) {
      void this.router.navigate(['/share'], { state: { text: p.text } });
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
  }
}
