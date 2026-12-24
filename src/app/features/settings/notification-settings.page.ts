import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { RouterLink } from '@angular/router';
import { DataStore } from '../../core/state/data-store';
import { splitNotifications } from '../../shared/domain/notification-split';
import { ReminderSchedulerService } from '../../core/notifications/reminder-scheduler.service';
import { SettingsService } from '../../core/settings/settings.service';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { FinanceAlertPrefs } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';
import { InsightsService } from '../finance/insights.service';
import { FinanceAlertsService } from '../money/shared/finance-alerts.service';

const LEAD_OPTIONS = [7, 3, 1, 0];

@Component({
  selector: 'nx-notification-settings',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Notifications" fallback="/tabs/profile" />
      <main class="nx-page">
        <a class="nx-card hist" routerLink="/notifications/history" aria-label="Notification history">
          <span class="nx-tile violet"><ion-icon name="time-outline"></ion-icon></span>
          <span class="hb"><b>Notification history</b>
            <span class="nx-muted small">{{ history().length ? history().length + ' read notification' + (history().length === 1 ? '' : 's') + ', kept until you delete them' : 'Notifications you read more than a day ago are kept here' }}</span>
            @for (n of history().slice(0, 2); track n.id) { <span class="peek">• {{ n.title }}</span> }
          </span>
          <ion-icon name="chevron-forward" aria-hidden="true"></ion-icon>
        </a>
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
        <section class="nx-card" aria-label="Daily summary">
          <h2>Daily summary</h2>
          <p class="nx-muted small">A short note with your tasks, payments and events for the day; in the evening what you finished and spent; on Sundays your week's money and tasks. Off by default.</p>
          <div class="opts">
            <div class="row">
              <label class="check"><input type="checkbox" [checked]="fin().morning_summary" (change)="setFin({ morning_summary: $any($event.target).checked })" /> Morning summary</label>
              @if (fin().morning_summary) { <input class="time" type="time" aria-label="Morning summary time" [value]="fin().morning_time" (change)="setTime('morning_time', $any($event.target).value)" /> }
            </div>
            <div class="row">
              <label class="check"><input type="checkbox" [checked]="fin().evening_summary" (change)="setFin({ evening_summary: $any($event.target).checked })" /> Evening summary</label>
              @if (fin().evening_summary) { <input class="time" type="time" aria-label="Evening summary time" [value]="fin().evening_time" (change)="setTime('evening_time', $any($event.target).value)" /> }
            </div>
            <div class="row">
              <label class="check"><input type="checkbox" [checked]="fin().weekly_summary" (change)="setFin({ weekly_summary: $any($event.target).checked })" /> Weekly summary (Sundays)</label>
              @if (fin().weekly_summary) { <input class="time" type="time" aria-label="Weekly summary time" [value]="fin().weekly_time" (change)="setTime('weekly_time', $any($event.target).value)" /> }
            </div>
          </div>
        </section>
        <section class="nx-card">
          <h2>Finance reminders</h2>
          <p class="nx-muted small">Chit, lending and bank interest reminders use the days set for each chit or record. Each is sent once.</p>
          <div class="opts">
            <div class="row">
              <label class="check"><input type="checkbox" [checked]="fin().daily_expense" (change)="setFin({ daily_expense: $any($event.target).checked })" /> Daily reminder to log expenses</label>
              @if (fin().daily_expense) { <input class="time" type="time" aria-label="Daily expense reminder time" [value]="fin().daily_expense_time" (change)="setTime('daily_expense_time', $any($event.target).value)" /> }
            </div>
            <label class="check"><input type="checkbox" [checked]="fin().chit_due" (change)="setFin({ chit_due: $any($event.target).checked })" /> Chit instalments due</label>
            <label class="check"><input type="checkbox" [checked]="fin().lending_collection" (change)="setFin({ lending_collection: $any($event.target).checked })" /> Money to collect (lending)</label>
            <label class="check"><input type="checkbox" [checked]="fin().repayment_due" (change)="setFin({ repayment_due: $any($event.target).checked })" /> Repayments I owe (borrowing)</label>
            <div class="row">
              <label class="check"><input type="checkbox" [checked]="fin().bank_interest" (change)="setFin({ bank_interest: $any($event.target).checked })" /> Record bank interest daily</label>
              @if (fin().bank_interest) { <input class="time" type="time" aria-label="Bank interest reminder time" [value]="fin().bank_interest_time" (change)="setTime('bank_interest_time', $any($event.target).value)" /> }
            </div>
            <label class="check"><input type="checkbox" [checked]="fin().monthly_summary" (change)="setFin({ monthly_summary: $any($event.target).checked })" /> Monthly money summary</label>
          </div>
        </section>
        <button class="nx-btn outline" type="button" (click)="enable()"><ion-icon name="notifications-outline"></ion-icon> Allow notifications on this phone</button>
        <p class="nx-muted small">Notifications show the bill name and amount only, never message text.</p>
      </main>
    </ion-content>
  `,
  styles: `
    .hist { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
    .hb { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; font-size: 14.5px; }
    .peek { font-size: 12.5px; color: var(--nx-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    h2 { font-family: var(--nx-font-display); font-size: 16px; margin: 0; }
    .small { font-size: 12.5px; margin: 4px 0 12px; }
    .opts { display: flex; flex-direction: column; gap: 10px; }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .time { border: 1px solid var(--nx-line); border-radius: 10px; padding: 4px 8px; background: var(--nx-surface); color: var(--nx-ink); font: 500 13px var(--nx-font-body); }
  `,
})
export class NotificationSettingsPage implements OnInit {
  readonly settings = inject(SettingsService);
  private readonly scheduler = inject(ReminderSchedulerService);
  private readonly calendar = inject(CalendarService);
  private readonly toast = inject(ToastService);
  private readonly store = inject(DataStore);
  /** Read more than a day ago: moved off the bell list, kept here until deleted. */
  readonly history = computed(() => splitNotifications(this.store.notifications.items()).history);
  readonly leadOptions = LEAD_OPTIONS;
  readonly lead = computed(() => this.settings.settings()?.reminder_lead_days ?? [3, 0]);
  private readonly financeAlerts = inject(FinanceAlertsService);
  private readonly insights = inject(InsightsService);
  readonly fin = this.financeAlerts.prefs;

  ngOnInit(): void {
    if (!this.settings.settings()) void this.settings.load();
    void this.store.notifications.load();
  }

  async toggleLead(day: number, on: boolean): Promise<void> {
    const next = on ? [...new Set([...this.lead(), day])] : this.lead().filter((d) => d !== day);
    await this.save({ reminder_lead_days: next.sort((a, b) => b - a) });
  }

  setQuiet(key: 'quiet_hours_start' | 'quiet_hours_end', value: string) {
    return this.save({ [key]: value || null });
  }

  async setFin(patch: Partial<FinanceAlertPrefs>): Promise<void> {
    try {
      await this.financeAlerts.savePrefs(patch);
      await this.calendar.scheduleNotifications();
      if ('monthly_summary' in patch) await this.insights.scheduleMonthlyReport().catch(() => undefined);
      await this.toast.show('Saved', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  setTime(key: 'daily_expense_time' | 'bank_interest_time' | 'morning_time' | 'evening_time' | 'weekly_time', value: string): Promise<void> | void {
    if (/^\d{2}:\d{2}$/.test(value)) return this.setFin({ [key]: value });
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
