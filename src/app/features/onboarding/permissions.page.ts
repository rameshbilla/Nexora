import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { LocalNotifications } from '@capacitor/local-notifications';
import { IonContent, IonIcon } from '@ionic/angular';
import { PERMISSIONS_DONE_KEY } from '../../core/auth/guards';
import { ConsentService } from '../../core/consent/consent.service';
import { BiometricAvailability } from '../../core/native/biometric';
import { isNative } from '../../core/native/platform';
import { SecureStore } from '../../core/native/secure-storage';
import { AppLockService } from '../../core/security/app-lock.service';
import { ToastService } from '../../core/ui/toast.service';
import { LogoComponent } from '../../shared/ui/logo.component';
import { CalendarService } from '../calendar/calendar.service';
import { SmsImportResult, SmsImportService, SmsPermission } from '../messages/sms-import.service';
import { SmsWatchService } from '../messages/sms-watch.service';
import { AccountService } from '../settings/account.service';

type Status = 'idle' | 'on' | 'off' | 'unavailable';

/**
 * Shown once per device after the first sign-in. Each permission is explained before Android
 * asks for it (Google Play "prominent disclosure"), and every step can be skipped; the app
 * stays fully usable with manual entry and "Share to Nexora".
 */
@Component({
  selector: 'nx-permissions',
  imports: [IonContent, IonIcon, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <main class="nx-page wrap">
        <nx-logo [size]="28" />
        <div>
          <h1 class="nx-title">Set up Nexora</h1>
          <p class="nx-muted intro">Choose what Nexora can read. You can change any of these later in Profile → Privacy &amp; Security.</p>
        </div>

        <!-- SMS -->
        <section class="nx-card perm">
          <div class="top">
            <span class="nx-tile green"><ion-icon name="chatbubble-ellipses-outline"></ion-icon></span>
            <span class="body"><b>Bank SMS</b>
              <span class="nx-muted">Reads SMS from banks and card companies (like VM-HDFCBK) to add transactions and OTPs. SMS from people are shown in a separate Personal group and are never turned into transactions.</span></span>
          </div>
          @switch (sms()) {
            @case ('granted') { <span class="nx-pill ok"><ion-icon name="checkmark-circle"></ion-icon> Allowed</span> }
            @case ('unavailable') { <span class="nx-muted small">This version of the app can't read SMS. Share any bank SMS to Nexora from your messages app instead.</span> }
            @case ('denied') { <span class="nx-muted small">Blocked. Open Android Settings → Apps → Nexora. If SMS shows "Restricted setting", tap ⋮ (top right) → Allow restricted settings first, then Permissions → SMS → Allow.</span> }
            @default { <button class="nx-btn sm" type="button" (click)="allowSms()">Allow SMS</button> }
          }
        </section>

        <!-- Email -->
        <section class="nx-card perm">
          <div class="top">
            <span class="nx-tile blue"><ion-icon name="mail-outline"></ion-icon></span>
            <span class="body"><b>Email</b>
              <span class="nx-muted">Read-only access to bank alerts, bills, policy and loan emails. Nexora never sees your password and never sends or deletes email.</span></span>
          </div>
          @if (emailNote()) { <span class="nx-muted small">{{ emailNote() }}</span> }
          <div class="nx-grid-2">
            <button class="nx-btn sm outline" type="button" (click)="connect('gmail')"><ion-icon name="logo-google"></ion-icon> Gmail</button>
            <button class="nx-btn sm outline" type="button" (click)="connect('outlook')"><ion-icon name="logo-microsoft"></ion-icon> Outlook</button>
          </div>
        </section>

        <!-- Notifications -->
        <section class="nx-card perm">
          <div class="top">
            <span class="nx-tile orange"><ion-icon name="notifications-outline"></ion-icon></span>
            <span class="body"><b>Reminders</b><span class="nx-muted">Notifications before bills, EMIs and renewals are due.</span></span>
          </div>
          @switch (notif()) {
            @case ('on') { <span class="nx-pill ok"><ion-icon name="checkmark-circle"></ion-icon> Allowed</span> }
            @case ('off') { <span class="nx-muted small">Turned off. You can allow it later in Android Settings.</span> }
            @case ('unavailable') { <span class="nx-muted small">Available in the Android app.</span> }
            @default { <button class="nx-btn sm" type="button" (click)="allowNotifications()">Allow notifications</button> }
          }
        </section>

        <!-- Fingerprint -->
        <section class="nx-card perm">
          <div class="top">
            <span class="nx-tile violet"><ion-icon name="finger-print"></ion-icon></span>
            <span class="body"><b>Fingerprint login</b><span class="nx-muted">Open Nexora with your fingerprint instead of your password.</span></span>
          </div>
          @if (lock.enabled()) {
            <span class="nx-pill ok"><ion-icon name="checkmark-circle"></ion-icon> On</span>
          } @else if (bio()?.available) {
            <button class="nx-btn sm" type="button" (click)="enableFingerprint()">Use fingerprint</button>
          } @else {
            <span class="nx-muted small">{{ bio()?.reason ?? 'Checking…' }}</span>
          }
        </section>

        @if (imported(); as r) {
          <div class="nx-banner ok" role="status"><ion-icon name="checkmark-circle"></ion-icon>
            <span>Read {{ r.scanned }} bank SMS: added {{ r.transactions }} transaction{{ r.transactions === 1 ? '' : 's' }} and {{ r.otps }} OTP{{ r.otps === 1 ? '' : 's' }}.</span></div>
        }

        <button class="nx-btn" type="button" (click)="finish()" [disabled]="busy()">{{ busy() ? 'Loading your messages…' : 'Continue' }}</button>
        <button class="nx-btn ghost" type="button" (click)="finish(true)" [disabled]="busy()">Skip for now</button>
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { max-width: 480px; margin: 0 auto; padding-top: calc(24px + env(safe-area-inset-top, 0px)); }
    .intro { margin: 4px 0 0; font-size: 14px; }
    .perm { display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
    .perm .nx-grid-2 { width: 100%; }
    .top { display: flex; gap: 12px; align-items: flex-start; }
    .top .body { display: flex; flex-direction: column; gap: 4px; font-size: 15px; }
    .top .nx-muted { font-size: 12.5px; line-height: 1.45; }
    .small { font-size: 12.5px; }
  `,
})
export class PermissionsPage implements OnInit {
  private readonly smsSvc = inject(SmsImportService);
  private readonly smsWatch = inject(SmsWatchService);
  private readonly accounts = inject(AccountService);
  private readonly consent = inject(ConsentService);
  private readonly calendar = inject(CalendarService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly lock = inject(AppLockService);

  readonly sms = signal<SmsPermission>('prompt');
  readonly notif = signal<Status>('idle');
  readonly bio = signal<BiometricAvailability | null>(null);
  readonly emailNote = signal<string | null>(null);
  readonly busy = signal(false);
  readonly imported = signal<SmsImportResult | null>(null);

  async ngOnInit(): Promise<void> {
    this.sms.set(await this.smsSvc.permission().catch(() => 'unavailable' as const));
    this.bio.set(await this.lock.isAvailable());
    if (!isNative()) this.notif.set('unavailable');
    else if ((await LocalNotifications.checkPermissions()).display === 'granted') this.notif.set('on');
  }

  async allowSms(): Promise<void> {
    const res = await this.smsSvc.request().catch(() => 'denied' as const);
    this.sms.set(res);
    if (res === 'granted') {
      await this.consent.grant(['sms_access']).catch(() => undefined);
      await this.runImport();
      void this.smsWatch.start();
    }
  }

  private async runImport(): Promise<void> {
    this.busy.set(true);
    try {
      this.imported.set(await this.smsSvc.importNew());
    } catch (e) {
      await this.toast.error(e, 'Could not read SMS. You can try again from the Messages screen.');
    } finally {
      this.busy.set(false);
    }
  }

  async connect(provider: 'gmail' | 'outlook'): Promise<void> {
    try {
      const res = await this.accounts.startConnect(provider);
      if (res.url) window.open(res.url, '_system');
      else this.emailNote.set(res.message ?? 'Email connection is not available right now.');
    } catch (e) {
      await this.toast.error(e, 'Email connection is not set up on the server yet.');
    }
  }

  async allowNotifications(): Promise<void> {
    const res = await LocalNotifications.requestPermissions().catch(() => ({ display: 'denied' }));
    this.notif.set(res.display === 'granted' ? 'on' : 'off');
    if (res.display === 'granted') await this.calendar.scheduleNotifications().catch(() => 0);
  }

  async enableFingerprint(): Promise<void> {
    const ok = await this.lock.enable().catch(() => false);
    if (!ok) await this.toast.show('Fingerprint login was not turned on.', 'info');
  }

  async finish(skip = false): Promise<void> {
    if (!skip && this.sms() === 'granted' && !this.imported()) await this.runImport();
    await SecureStore.set({ key: PERMISSIONS_DONE_KEY, value: '1' });
    await this.router.navigateByUrl('/tabs/home', { replaceUrl: true });
  }
}
