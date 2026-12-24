import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';
import { NewRow, ThemePreference, UserSettings } from '../../shared/models/domain';
import { DataGateway } from '../data/data-gateway';
import { setModeClasses, ThemeService } from '../ui/theme.service';

const DEFAULTS: NewRow<'user_settings'> = {
  theme: 'system',
  biometric_required: false,
  ai_enabled: true,
  reminder_lead_days: [3, 0],
  quiet_hours_start: '22:00',
  quiet_hours_end: '07:00',
  snippet_retention_days: 180,
  screen_privacy: true,
};

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly data = inject(DataGateway);
  private readonly doc = inject(DOCUMENT);
  private readonly theme = inject(ThemeService);
  private readonly _settings = signal<UserSettings | null>(null);
  readonly settings = this._settings.asReadonly();

  async load(): Promise<UserSettings> {
    const rows = await this.data.list('user_settings');
    const s = rows[0] ?? (await this.data.insert('user_settings', DEFAULTS));
    this._settings.set(s);
    this.applyTheme(s.theme);
    return s;
  }

  async update(patch: Partial<NewRow<'user_settings'>>): Promise<void> {
    const cur = this._settings() ?? (await this.load());
    const next = await this.data.update('user_settings', cur.id, patch);
    this._settings.set(next);
    if (patch.theme) this.theme.rememberMode(patch.theme);
  }

  applyTheme(theme: ThemePreference): void {
    if (!this.doc.documentElement) return;
    setModeClasses(theme);
    this.theme.rememberMode(theme);
  }

  reset(): void {
    this._settings.set(null);
  }
}
