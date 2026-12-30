import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { environment } from '../../../environments/environment';
import { ConsentService } from '../../core/consent/consent.service';
import { BiometricAvailability } from '../../core/native/biometric';
import { AuthService } from '../../core/auth/auth.service';
import { AppLockService, LOCK_AFTER_OPTIONS } from '../../core/security/app-lock.service';
import { SettingsService } from '../../core/settings/settings.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { WidgetService } from '../finance/widget.service';

@Component({
  selector: 'nx-privacy',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Privacy & Security" fallback="/tabs/profile" />
      <main class="nx-page">
        <section class="nx-card toggles">
          <label class="tg">
            <span><b>Fingerprint login</b><span class="nx-muted">Sign in with your fingerprint, face or screen lock on this phone</span>
              @if (bio() && !bio()!.available) { <span class="nx-due small">{{ bio()!.reason ?? 'Not available on this device' }}</span> }</span>
            <input type="checkbox" role="switch" [checked]="lock.enabled()" [disabled]="!bio()?.available" (change)="setLock($any($event.target))" />
          </label>
          @if (lock.enabled()) {
            <div class="nx-field">
              <label for="lock-after">Ask again after the app is in the background for</label>
              <select id="lock-after" (change)="setLockAfter(+$any($event.target).value)">
                @for (o of lockOptions; track o.ms) { <option [value]="o.ms" [selected]="o.ms === lock.lockAfter()">{{ o.label }}</option> }
              </select>
            </div>
          }
          @if (auth.superAdmin()) {
          <div class="tg"><span><b>Screenshots are allowed</b><span class="nx-muted">You are signed in as super admin. They stay blocked for everyone else.</span></span></div>
          } @else {
          <label class="tg">
            <span><b>Hide screen in app switcher</b><span class="nx-muted">Blocks screenshots and previews of financial screens</span></span>
            <input type="checkbox" role="switch" [checked]="s()?.screen_privacy" (change)="save({ screen_privacy: $any($event.target).checked })" />
          </label>
          }
          <label class="tg">
            <span><b>Amounts on home-screen widget</b><span class="nx-muted">Show this month's spending and budget on the Nexora widget. Off shows "Amounts hidden".</span></span>
            <input type="checkbox" role="switch" [checked]="widget.showAmounts()" (change)="setWidget($any($event.target).checked)" />
          </label>
          <label class="tg">
            <span><b>AI processing</b><span class="nx-muted">Use Claude AI to sort messages and read bills and documents. Off means rules and manual entry only.</span></span>
            <input type="checkbox" role="switch" [checked]="s()?.ai_enabled" (change)="setAi($any($event.target).checked)" />
          </label>
        </section>

        <section class="nx-card">
          <div class="nx-field">
            <label for="ret">Keep message previews for</label>
            <select id="ret" [value]="s()?.snippet_retention_days ?? 180" (change)="save({ snippet_retention_days: +$any($event.target).value })">
              <option value="30">30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365">1 year</option>
            </select>
          </div>
          <p class="nx-muted small">OTPs are always deleted after 48 hours. Transactions, bills and policies stay until you delete them.</p>
        </section>

        <nav class="nx-settings-list">
          <a [href]="privacyUrl" target="_blank" rel="noopener"><ion-icon class="lead-icon" name="document-text-outline"></ion-icon><span>Privacy Policy</span><ion-icon class="chev" name="open-outline"></ion-icon></a>
          <a routerLink="/settings/accounts"><ion-icon class="lead-icon" name="mail-outline"></ion-icon><span>Connected email accounts</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          <a routerLink="/settings/data"><ion-icon class="lead-icon" name="download-outline"></ion-icon><span>Export my data</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          <a routerLink="/settings/delete"><ion-icon class="lead-icon nx-out" name="trash-outline"></ion-icon><span class="nx-out">Delete my account</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
        </nav>
      </main>
    </ion-content>
  `,
  styles: `
    .toggles { display: flex; flex-direction: column; gap: 16px; }
    .tg { display: flex; gap: 14px; align-items: center; justify-content: space-between; cursor: pointer; }
    .tg > span { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .tg .nx-muted { font-size: 12.5px; }
    .tg input { width: 44px; height: 24px; accent-color: var(--nx-primary); flex: none; }
    .small { font-size: 12px; margin: 8px 0 0; }
  `,
})
export class PrivacyPage implements OnInit {
  private readonly settings = inject(SettingsService);
  readonly lock = inject(AppLockService);
  readonly auth = inject(AuthService);
  readonly lockOptions = LOCK_AFTER_OPTIONS;
  readonly widget = inject(WidgetService);
  private readonly consent = inject(ConsentService);
  private readonly toast = inject(ToastService);
  readonly privacyUrl = environment.privacyPolicyUrl;
  readonly s = computed(() => this.settings.settings());
  readonly bio = signal<BiometricAvailability | null>(null);

  async ngOnInit(): Promise<void> {
    if (!this.settings.settings()) await this.settings.load();
    this.bio.set(await this.lock.isAvailable());
  }

  async save(patch: Parameters<SettingsService['update']>[0]): Promise<void> {
    try {
      await this.settings.update(patch);
      await this.toast.show('Saved', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async setLock(box: HTMLInputElement): Promise<void> {
    if (box.checked) {
      const ok = await this.lock.enable().catch(() => false);
      box.checked = ok;
      await this.toast.show(ok ? 'Fingerprint login is on' : 'Fingerprint login was not turned on.', ok ? 'success' : 'info');
    } else {
      await this.lock.disable();
      await this.toast.show('Fingerprint login is off', 'success');
    }
  }

  async setWidget(on: boolean): Promise<void> {
    await this.widget.setShowAmounts(on);
    await this.toast.show(on ? 'Widget shows amounts' : 'Amounts hidden on the widget', 'success');
  }

  async setLockAfter(ms: number): Promise<void> {
    await this.lock.setLockAfter(ms);
    await this.toast.show('Saved', 'success');
  }

  async setAi(on: boolean): Promise<void> {
    try {
      if (on) await this.consent.grant(['ai_processing']);
      else await this.consent.revoke('ai_processing');
      await this.save({ ai_enabled: on });
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
