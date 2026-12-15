import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ago, fmt } from '../core/format';
import { Setting } from '../core/models';
import { ROLE_LABELS } from '../core/permissions';
import { Session } from '../core/session';
import { errorText, Toasts } from '../core/ui';

interface SessionRow {
  id: string;
  created_at: string;
  last_seen_at: string;
  ip: string | null;
  user_agent: string | null;
  current: boolean;
}

/** System settings (Super Admin edits, Admin reads) and the signed-in admin's own security. */
@Component({
  selector: 'ax-settings',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Settings</h1></div></div>

      @if (session.can('settings.view')) {
        <h2 class="section-title">System settings</h2>
        @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Setting</th><th>Value</th><th>Visible to app</th><th></th></tr></thead>
          <tbody>@for (s of settings(); track s.key) {
            <tr>
              <td><b>{{ label(s.key) }}</b><span class="cell-sub">{{ s.description }} · changed {{ ago(s.updated_at) }}</span></td>
              @if (editing() === s.key) {
                <td>
                  @if (s.key === 'maintenance_mode') {
                    <label class="check"><input type="checkbox" [(ngModel)]="mm.enabled" /> Maintenance mode on</label>
                    <input [(ngModel)]="mm.message" maxlength="300" placeholder="Message shown to users" aria-label="Maintenance message" style="width:100%;margin-top:6px" />
                  } @else {
                    <input [(ngModel)]="draft" [attr.inputmode]="isNumber(s) ? 'numeric' : null" maxlength="300" style="width:100%" [attr.aria-label]="label(s.key)" />
                  }
                </td>
                <td>{{ s.is_public ? 'Yes' : 'No' }}</td>
                <td class="acts"><button type="button" class="btn sm" (click)="save(s)">Save</button><button type="button" class="link" (click)="editing.set(null)">Cancel</button></td>
              } @else {
                <td class="mono">{{ show(s) }}</td>
                <td>{{ s.is_public ? 'Yes' : 'No' }}</td>
                <td>@if (session.can('settings.manage')) { <button type="button" class="btn ghost sm" (click)="start(s)">Edit</button> }</td>
              }
            </tr>
          }</tbody>
        </table></div>
      }

      <h2 class="section-title">My account</h2>
      <div class="grid two">
        <section class="card">
          <h2>{{ session.admin()?.full_name }}</h2>
          <dl class="kv"><dt>Email</dt><dd>{{ session.admin()?.email }}</dd><dt>Role</dt><dd>{{ role() }}</dd></dl>
          <h2 style="margin-top:16px">Change password</h2>
          <form (ngSubmit)="changePassword()">
            <input type="email" name="username" autocomplete="username" [value]="session.admin()?.email" hidden />
            <label class="field"><span>Current password</span><input type="password" name="cur" autocomplete="current-password" [(ngModel)]="pw.current" /></label>
            <label class="field"><span>New password (12+ characters)</span><input type="password" name="next" autocomplete="new-password" [(ngModel)]="pw.next" /></label>
            <label class="field"><span>Authenticator code</span><input name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" [(ngModel)]="pw.code" /></label>
            <button class="btn" type="submit" [disabled]="!pw.current || pw.next.length < 12 || pw.code.length !== 6">Change password</button>
          </form>
          <p class="small muted">Lost your authenticator? Ask a Super Admin to reset your access.</p>
        </section>
        <section class="card">
          <h2>Active sessions</h2>
          <table class="data compact"><tbody>@for (s of sessions(); track s.id) {
            <tr><td>{{ s.current ? 'This browser' : (s.user_agent || 'Unknown device').slice(0, 60) }}<span class="cell-sub mono">{{ s.ip }} · started {{ ago(s.created_at) }} · active {{ ago(s.last_seen_at) }}</span></td>
              <td>@if (!s.current) { <button type="button" class="link danger" (click)="revoke(s)">Sign out</button> }</td></tr>
          }</tbody></table>
        </section>
      </div>
    </div>
  `,
  styles: `.acts { white-space: nowrap; display: flex; gap: 8px; align-items: center; }`,
})
export class SettingsPage implements OnInit {
  protected readonly session = inject(Session);
  private readonly toasts = inject(Toasts);
  protected readonly settings = signal<Setting[]>([]);
  protected readonly sessions = signal<SessionRow[]>([]);
  protected readonly editing = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected draft = '';
  protected mm = { enabled: false, message: '' };
  protected pw = { current: '', next: '', code: '' };
  protected readonly label = fmt.label;
  protected readonly ago = ago;

  ngOnInit(): void {
    void this.load();
  }

  protected role(): string {
    const r = this.session.admin()?.role;
    return r ? ROLE_LABELS[r] : '';
  }

  protected isNumber(s: Setting): boolean {
    return typeof s.value === 'number';
  }

  protected show(s: Setting): string {
    if (s.key === 'maintenance_mode') {
      const v = s.value as { enabled: boolean; message: string };
      return v.enabled ? `On: ${v.message || '(no message)'}` : 'Off';
    }
    return String(s.value);
  }

  protected start(s: Setting): void {
    if (s.key === 'maintenance_mode') this.mm = { ...(s.value as { enabled: boolean; message: string }) };
    else this.draft = String(s.value);
    this.editing.set(s.key);
  }

  protected async save(s: Setting): Promise<void> {
    const value = s.key === 'maintenance_mode' ? { enabled: this.mm.enabled, message: this.mm.message.trim() } : this.isNumber(s) ? Number(this.draft) : this.draft.trim();
    try {
      await this.session.call('settings.update', { key: s.key, value });
      this.editing.set(null);
      this.toasts.show('Setting saved.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async changePassword(): Promise<void> {
    try {
      await this.session.call('auth.change_password', this.pw);
      this.pw = { current: '', next: '', code: '' };
      this.toasts.show('Password changed. Other sessions were signed out.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async revoke(s: SessionRow): Promise<void> {
    try {
      await this.session.call('auth.revoke_session', { id: s.id });
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  private async load(): Promise<void> {
    try {
      const [settings, sessions] = await Promise.all([
        this.session.can('settings.view') ? this.session.call<Setting[]>('settings.list') : Promise.resolve([]),
        this.session.call<SessionRow[]>('auth.sessions'),
      ]);
      this.settings.set(settings);
      this.sessions.set(sessions);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
