import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { IonContent } from '@ionic/angular';
import { SettingsService } from '../../core/settings/settings.service';
import { ToastService } from '../../core/ui/toast.service';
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
          <h2>Region</h2>
          <dl class="nx-kv"><dt>Currency</dt><dd>Indian Rupee (₹)</dd><dt>Time zone</dt><dd>Asia/Kolkata</dd></dl>
        </section>
      </main>
    </ion-content>
  `,
  styles: `h2 { font-family: var(--nx-font-display); font-size: 16px; margin: 0 0 12px; }`,
})
export class AppSettingsPage implements OnInit {
  private readonly settings = inject(SettingsService);
  private readonly toast = inject(ToastService);
  readonly themes: Array<{ id: ThemePreference; label: string }> = [
    { id: 'system', label: 'System' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
  ];
  readonly theme = computed(() => this.settings.settings()?.theme ?? 'system');

  ngOnInit(): void {
    if (!this.settings.settings()) void this.settings.load();
  }

  async setTheme(t: ThemePreference): Promise<void> {
    try {
      await this.settings.update({ theme: t });
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
