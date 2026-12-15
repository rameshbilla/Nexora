import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ago } from '../core/format';
import { Feature } from '../core/models';
import { Session } from '../core/session';
import { Dialogs, errorText, Toasts } from '../core/ui';
import { PillComponent } from '../shared/pill';

/**
 * Feature availability. Turning a feature off or into maintenance only changes what the app
 * shows; users' data in that module is never removed. Users can still hide or reorder the
 * features available to them on their own dashboard.
 */
@Component({
  selector: 'ax-features',
  imports: [FormsModule, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Features</h1><p>Turn modules on or off, limit them to a plan, put them in maintenance or require a minimum app version.</p></div></div>
      <p class="notice">Disabling a feature hides it in the app. <b>No user data is deleted</b>; it returns as it was when the feature is turned back on.</p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Feature</th><th>Status</th><th>Enabled</th><th>Plans</th><th>Maintenance</th><th>Min. app version</th><th></th></tr></thead>
        <tbody>
          @for (f of rows(); track f.key) {
            <tr>
              <td><b>{{ f.name }}</b><span class="cell-sub">{{ f.description || f.route }} · updated {{ ago(f.updated_at) }}</span></td>
              <td><ax-pill [value]="!f.enabled ? 'disabled' : f.maintenance ? 'maintenance' : 'active'" [label]="!f.enabled ? 'Off' : f.maintenance ? 'Maintenance' : 'Live'" /></td>
              @if (editing() === f.key) {
                <td><label class="check"><input type="checkbox" [(ngModel)]="draft.enabled" /> On</label></td>
                <td><label class="check"><input type="checkbox" [(ngModel)]="draft.free" /> Free</label><br /><label class="check"><input type="checkbox" [(ngModel)]="draft.premium" /> Premium</label></td>
                <td><label class="check"><input type="checkbox" [(ngModel)]="draft.maintenance" /> In maintenance</label>
                  @if (draft.maintenance) { <input [(ngModel)]="draft.maintenance_message" maxlength="300" placeholder="Message shown to users" aria-label="Maintenance message" /> }</td>
                <td><input [(ngModel)]="draft.min_app_version" maxlength="14" size="8" aria-label="Minimum app version" placeholder="0.0.0" /></td>
                <td class="acts"><button type="button" class="btn sm" (click)="save(f)">Save</button><button type="button" class="link" (click)="editing.set(null)">Cancel</button></td>
              } @else {
                <td>{{ f.enabled ? 'Yes' : 'No' }}</td>
                <td>{{ plans(f) }}</td>
                <td>{{ f.maintenance ? (f.maintenance_message || 'Yes') : 'No' }}</td>
                <td class="mono">{{ f.min_app_version === '0.0.0' ? 'Any' : f.min_app_version }}</td>
                <td>@if (session.can('features.manage')) { <button type="button" class="btn ghost sm" (click)="start(f)">Edit</button> }</td>
              }
            </tr>
          }
        </tbody>
      </table></div>
    </div>
  `,
  styles: `.acts { white-space: nowrap; display: flex; gap: 8px; align-items: center; } td input:not([type=checkbox]) { margin-top: 4px; width: 100%; }`,
})
export class FeaturesPage implements OnInit {
  protected readonly session = inject(Session);
  private readonly toasts = inject(Toasts);
  private readonly dialogs = inject(Dialogs);
  protected readonly rows = signal<Feature[]>([]);
  protected readonly editing = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly ago = ago;
  protected draft = { enabled: true, free: true, premium: true, maintenance: false, maintenance_message: '', min_app_version: '0.0.0' };

  ngOnInit(): void {
    void this.load();
  }

  protected plans(f: Feature): string {
    return f.plans.length === 2 ? 'All plans' : f.plans[0] === 'premium' ? 'Premium only' : 'Free only';
  }

  protected start(f: Feature): void {
    this.draft = { enabled: f.enabled, free: f.plans.includes('free'), premium: f.plans.includes('premium'), maintenance: f.maintenance, maintenance_message: f.maintenance_message, min_app_version: f.min_app_version };
    this.editing.set(f.key);
  }

  protected async save(f: Feature): Promise<void> {
    const plans = [this.draft.free && 'free', this.draft.premium && 'premium'].filter(Boolean);
    if (!plans.length) return this.toasts.show('Choose at least one plan.', 'error');
    if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(this.draft.min_app_version.trim())) return this.toasts.show('Use a version like 1.4.0.', 'error');
    if (f.enabled && !this.draft.enabled) {
      const ok = await this.dialogs.confirm({ title: `Turn off ${f.name}?`, message: 'The module disappears from the app for everyone. Users keep all their data, and it comes back when you turn the feature on again.', confirmLabel: 'Turn off', danger: true });
      if (!ok) return;
    }
    const patch: Record<string, unknown> = {};
    if (this.draft.enabled !== f.enabled) patch['enabled'] = this.draft.enabled;
    if (plans.join() !== f.plans.join()) patch['plans'] = plans;
    if (this.draft.maintenance !== f.maintenance) patch['maintenance'] = this.draft.maintenance;
    if (this.draft.maintenance_message.trim() !== f.maintenance_message) patch['maintenance_message'] = this.draft.maintenance_message.trim();
    if (this.draft.min_app_version.trim() !== f.min_app_version) patch['min_app_version'] = this.draft.min_app_version.trim();
    if (!Object.keys(patch).length) return this.editing.set(null);
    try {
      await this.session.call('features.update', { key: f.key, patch });
      this.toasts.show(`${f.name} updated.`);
      this.editing.set(null);
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  private async load(): Promise<void> {
    try {
      this.rows.set(await this.session.call<Feature[]>('features.list'));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
