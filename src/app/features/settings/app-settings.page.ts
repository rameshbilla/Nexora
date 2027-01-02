import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNative } from '../../core/native/platform';
import { TEXT_SIZES, TextZoom } from '../../core/native/text-zoom';
import { IonContent, IonIcon } from '@ionic/angular';
import { ACCENTS, AccentId, ThemeService } from '../../core/ui/theme.service';
import { SettingsService } from '../../core/settings/settings.service';
import { ToastService } from '../../core/ui/toast.service';
import { TourService } from '../../core/ui/tour.service';
import { ThemePreference } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

@Component({
  selector: 'nx-app-settings',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="App Settings" fallback="/tabs/profile" />
      <main class="nx-page">
        <section class="nx-card" aria-label="Appearance">
          <h2>Appearance</h2>
          <div class="nx-segment modes" role="radiogroup" aria-label="Theme">
            @for (t of themes; track t.id) {
              <button type="button" role="radio" [class.active]="theme() === t.id" [attr.aria-checked]="theme() === t.id" (click)="setTheme(t.id, $event)"><ion-icon [name]="t.icon" aria-hidden="true"></ion-icon> {{ t.label }}</button>
            }
          </div>
          <p class="nx-muted sample">{{ theme() === 'system' ? 'Light from 6 AM, dark from 6 PM. The bulb on Home changes it until the next switch.' : 'Always ' + theme() + '. Choose Auto to follow the time of day.' }}</p>
          <h3>Theme colour</h3>
          <div class="accents" role="radiogroup" aria-label="Theme colour">
            @for (a of accents; track a.id) {
              <button type="button" role="radio" class="acc" [class.on]="themeSvc.accent() === a.id" [attr.aria-checked]="themeSvc.accent() === a.id" (click)="setAccent(a.id, $event)">
                <span class="mini" [style.--a]="a.a" [style.--b]="a.b" aria-hidden="true">
                  <span class="mh"><i></i><i class="s"></i></span>
                  <span class="ml"><i></i><i></i><i></i></span>
                  @if (themeSvc.accent() === a.id) { <span class="tick"><ion-icon name="checkmark"></ion-icon></span> }
                </span>
                <span class="al">{{ a.label }}</span>
              </button>
            }
          </div>
          <p class="nx-muted sample">The colour is saved on this phone. Light and dark both follow it.</p>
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
    h3 { font: 600 13.5px var(--nx-font-display); margin: 18px 0 10px; }
    .modes button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
    .accents { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .acc { display: flex; flex-direction: column; align-items: center; gap: 6px; background: none; border: 0; padding: 0; font: 500 12.5px var(--nx-font-body); color: var(--nx-ink); cursor: pointer; }
    .mini { position: relative; width: 100%; aspect-ratio: 1.15; border-radius: 16px; background: var(--nx-surface-2); border: 2px solid transparent; overflow: hidden; display: flex; flex-direction: column; transition: transform .25s cubic-bezier(.34,1.56,.64,1), border-color .2s; }
    .acc.on .mini { border-color: var(--b); transform: scale(1.04); box-shadow: 0 8px 18px color-mix(in srgb, var(--a) 35%, transparent); }
    .acc:active .mini { transform: scale(.95); }
    .mh { flex: 0 0 48%; background: linear-gradient(135deg, var(--a), var(--b)); display: flex; flex-direction: column; justify-content: center; gap: 4px; padding: 0 10px; }
    .mh i { display: block; height: 5px; width: 55%; border-radius: 3px; background: rgba(255,255,255,.85); }
    .mh i.s { width: 35%; background: rgba(255,255,255,.5); }
    .ml { flex: 1; display: flex; gap: 5px; align-items: center; justify-content: center; }
    .ml i { width: 16px; height: 16px; border-radius: 6px; background: color-mix(in srgb, var(--b) 30%, transparent); }
    .ml i:first-child { background: var(--a); }
    .tick { position: absolute; top: 6px; right: 6px; width: 20px; height: 20px; border-radius: 50%; background: #fff; color: var(--a); display: grid; place-items: center; font-size: 14px; animation: nx-pop .35s cubic-bezier(.34,1.56,.64,1); }
  `,
})
export class AppSettingsPage implements OnInit {
  private readonly settings = inject(SettingsService);
  private readonly toast = inject(ToastService);
  private readonly tours = inject(TourService);
  readonly themeSvc = inject(ThemeService);
  readonly accents = ACCENTS;
  readonly themes: Array<{ id: ThemePreference; label: string; icon: string }> = [
    { id: 'system', label: 'Auto', icon: 'time-outline' },
    { id: 'light', label: 'Light', icon: 'sunny-outline' },
    { id: 'dark', label: 'Dark', icon: 'moon-outline' },
  ];

  setAccent(id: AccentId, e: MouseEvent): void {
    this.themeSvc.setAccent(id, { x: e.clientX, y: e.clientY });
  }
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

  async setTheme(t: ThemePreference, e?: MouseEvent): Promise<void> {
    const same = t === this.theme();
    if (same && t !== 'system') return; // Auto again ends what the bulb chose
    this.themeSvc.setMode(t, e ? { x: e.clientX, y: e.clientY } : undefined);
    if (same) return;
    try {
      await this.settings.update({ theme: t });
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
