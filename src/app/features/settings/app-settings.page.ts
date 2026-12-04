import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNative } from '../../core/native/platform';
import { TEXT_SIZES, TextZoom } from '../../core/native/text-zoom';
import { IonContent } from '@ionic/angular';
import { SettingsService } from '../../core/settings/settings.service';
import { ToastService } from '../../core/ui/toast.service';
import { TourService } from '../../core/ui/tour.service';
import { ThemePreference } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

@Component({
  selector: 'nx-app-settings',
  imports: [IonContent, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="App Settings" fallback="/tabs/profile" />
      <main class="nx-page">
        <section class="nx-card">
          <h2>Appearance</h2>
          <div class="nx-segment" role="radiogroup" aria-label="Theme">
            @for (t of themes; track t.id) {
              <button type="button" role="radio" [class.active]="theme() === t.id" [attr.aria-checked]="theme() === t.id" (click)="setTheme(t.id)">{{ t.label }}</button>
            }
          </div>
        </section>
        <section class="nx-card">
          <h2>Text size</h2>
          <div class="nx-segment sizes" role="radiogroup" aria-label="Text size">
            @for (z of sizes; track z.percent) {
              <button type="button" role="radio" [class.active]="zoom() === z.percent" [attr.aria-checked]="zoom() === z.percent" (click)="setZoom(z.percent)" [style.font-size.px]="z.percent * 0.13">{{ z.label }}</button>
            }
          </div>
          <p class="nx-muted sample">₹1,250 debited to Susmitha Billa · Due 10 Dec</p>
        </section>
        <section class="nx-card">
          <h2>Exact-time reminders</h2>
          <p class="nx-muted sample">Bill and EMI reminders ring at the exact minute (otherwise Android may delay them by a few minutes to save battery). Turn on "Allow setting alarms and reminders" for Nexora on the next screen.</p>
          <button class="nx-btn sm outline" type="button" (click)="exactAlarms()">Open alarm permission</button>
        </section>
        <section class="nx-card">
          <h2>Tips &amp; tours</h2>
          <p class="nx-muted sample">Short guided tours show the first time you open each screen. You can skip them anytime.</p>
          <button class="nx-btn sm outline" type="button" (click)="showTips()">Show tips again</button>
        </section>
        <section class="nx-card">
          <h2>Region</h2>
          <dl class="nx-kv"><dt>Currency</dt><dd>Indian Rupee (₹)</dd><dt>Time zone</dt><dd>Asia/Kolkata</dd></dl>
        </section>
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font-family: var(--nx-font-display); font-size: 16px; margin: 0 0 12px; }
    .sizes button { padding-left: 4px; padding-right: 4px; }
    .sample { font-size: 13px; margin: 10px 0; }
  `,
})
export class AppSettingsPage implements OnInit {
  private readonly settings = inject(SettingsService);
  private readonly toast = inject(ToastService);
  private readonly tours = inject(TourService);
  readonly themes: Array<{ id: ThemePreference; label: string }> = [
    { id: 'system', label: 'System' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
  ];
  readonly theme = computed(() => this.settings.settings()?.theme ?? 'system');
  readonly sizes = TEXT_SIZES;
  readonly zoom = signal(100);

  ngOnInit(): void {
    if (!this.settings.settings()) void this.settings.load();
    void TextZoom.get().then((r) => this.zoom.set(r.percent)).catch(() => undefined);
  }

  async setZoom(percent: number): Promise<void> {
    try {
      this.zoom.set((await TextZoom.set({ percent })).percent);
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async showTips(): Promise<void> {
    this.tours.reset();
    await this.toast.show('Tips will show again on each screen. Go back to see them.', 'success');
  }

  async exactAlarms(): Promise<void> {
    if (!isNative()) return;
    try {
      const s = await LocalNotifications.checkExactNotificationSetting();
      if (s.exact_alarm === 'granted') return void (await this.toast.show('Exact-time reminders are already on.', 'success'));
      await LocalNotifications.changeExactNotificationSetting();
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async setTheme(t: ThemePreference): Promise<void> {
    try {
      await this.settings.update({ theme: t });
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
