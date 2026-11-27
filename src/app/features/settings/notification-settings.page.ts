import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { ReminderSchedulerService } from '../../core/notifications/reminder-scheduler.service';
import { SettingsService } from '../../core/settings/settings.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CalendarService } from '../calendar/calendar.service';

const LEAD_OPTIONS = [7, 3, 1, 0];

@Component({
  selector: 'nx-notification-settings',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Notifications" fallback="/tabs/profile" />
      <main class="nx-page">
        <section class="nx-card">
          <h2>Remind me</h2>
          <p class="nx-muted small">For bills, EMIs, policy renewals and subscriptions.</p>
          <div class="opts">
            @for (d of leadOptions; track d) {
              <label class="check"><input type="checkbox" [checked]="lead().includes(d)" (change)="toggleLead(d, $any($event.target).checked)" />
                {{ d === 0 ? 'On the due date' : d === 1 ? '1 day before' : d + ' days before' }}</label>
            }
          </div>
        </section>
        <section class="nx-card">
          <h2>Quiet hours</h2>
          <p class="nx-muted small">Reminders that fall in this window wait until it ends.</p>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="qh-s">From</label><input id="qh-s" type="time" [value]="settings.settings()?.quiet_hours_start ?? ''" (change)="setQuiet('quiet_hours_start', $any($event.target).value)" /></div>
            <div class="nx-field"><label for="qh-e">Until</label><input id="qh-e" type="time" [value]="settings.settings()?.quiet_hours_end ?? ''" (change)="setQuiet('quiet_hours_end', $any($event.target).value)" /></div>
          </div>
        </section>
        <button class="nx-btn outline" type="button" (click)="enable()"><ion-icon name="notifications-outline"></ion-icon> Allow notifications on this phone</button>
        <p class="nx-muted small">Notifications show the bill name and amount only, never message text.</p>
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font-family: var(--nx-font-display); font-size: 16px; margin: 0; }
    .small { font-size: 12.5px; margin: 4px 0 12px; }
    .opts { display: flex; flex-direction: column; gap: 10px; }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
  `,
})
export class NotificationSettingsPage implements OnInit {
  readonly settings = inject(SettingsService);
  private readonly scheduler = inject(ReminderSchedulerService);
  private readonly calendar = inject(CalendarService);
  private readonly toast = inject(ToastService);
  readonly leadOptions = LEAD_OPTIONS;
  readonly lead = computed(() => this.settings.settings()?.reminder_lead_days ?? [3, 0]);

  ngOnInit(): void {
    if (!this.settings.settings()) void this.settings.load();
  }

  async toggleLead(day: number, on: boolean): Promise<void> {
    const next = on ? [...new Set([...this.lead(), day])] : this.lead().filter((d) => d !== day);
    await this.save({ reminder_lead_days: next.sort((a, b) => b - a) });
  }

  setQuiet(key: 'quiet_hours_start' | 'quiet_hours_end', value: string) {
    return this.save({ [key]: value || null });
  }

  private async save(patch: Parameters<SettingsService['update']>[0]) {
    try {
      await this.settings.update(patch);
      await this.calendar.scheduleNotifications();
      await this.toast.show('Saved', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async enable(): Promise<void> {
    const ok = await this.scheduler.ensurePermission();
    if (ok) await this.calendar.scheduleNotifications();
    await this.toast.show(ok ? 'Notifications are on' : 'Notifications are off. Turn them on in Android Settings → Apps → Nexora.', ok ? 'success' : 'info');
  }
}
