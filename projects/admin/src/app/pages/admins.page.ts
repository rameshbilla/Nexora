import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ago, fmt } from '../core/format';
import { AdminAccount } from '../core/models';
import { ADMIN_ROLES, AdminRole, ROLE_LABELS } from '../core/permissions';
import { Session } from '../core/session';
import { Dialogs, errorText, Toasts } from '../core/ui';
import { PillComponent } from '../shared/pill';

/**
 * Administrators (Super Admin only). New admins get a one-time setup link that the inviter passes
 * on privately; the admin chooses their own password and enrols two-factor. Nobody ever sees or
 * sets another admin's password.
 */
@Component({
  selector: 'ax-admins',
  imports: [FormsModule, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Administrators</h1><p>Invite staff, change roles, disable accounts and reset access.</p></div></div>
      @if (link(); as l) {
        <div class="notice warn" role="status">
          <b>One-time setup link for {{ l.email }}</b> (valid until {{ time(l.expires_at) }}). Send it privately; it is shown only now.
          <div class="linkrow"><code class="mono">{{ l.url }}</code><button type="button" class="btn sm" (click)="copy(l.url)">Copy</button><button type="button" class="link" (click)="link.set(null)">Done</button></div>
        </div>
      }
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Administrator</th><th>Role</th><th>Status</th><th>Two-factor</th><th>Last sign-in</th><th></th></tr></thead>
        <tbody>@for (a of rows(); track a.id) {
          <tr>
            <td><b>{{ a.full_name || a.email }}</b><span class="cell-sub">{{ a.email }}{{ a.id === me ? ' · you' : '' }}</span></td>
            <td>@if (a.id !== me) {
                <select [ngModel]="a.role" (ngModelChange)="changeRole(a, $event)" aria-label="Role">@for (r of roles; track r) { <option [value]="r">{{ roleLabel(r) }}</option> }</select>
              } @else { {{ roleLabel(a.role) }} }</td>
            <td><ax-pill [value]="a.status" />@if (a.locked_until && isFuture(a.locked_until)) { <ax-pill value="blocked" label="Locked" /> }</td>
            <td>{{ a.two_factor ? 'Enrolled' : 'Not set up' }}</td>
            <td>{{ ago(a.last_login_at) }}<span class="cell-sub mono">{{ a.last_login_ip }}</span></td>
            <td class="acts">@if (a.id !== me) {
              @if (a.status === 'active') { <button type="button" class="link danger" (click)="setStatus(a, 'disabled')">Disable</button> }
              @if (a.status === 'disabled') { <button type="button" class="link" (click)="setStatus(a, 'active')">Enable</button> }
              <button type="button" class="link" (click)="reset(a)">{{ a.status === 'invited' ? 'New invite link' : 'Reset access' }}</button>
              @if (a.locked_until && isFuture(a.locked_until)) { <button type="button" class="link" (click)="unlock(a)">Unlock</button> }
              <button type="button" class="link" (click)="revoke(a)">Sign out everywhere</button>
            }</td>
          </tr>
        }</tbody>
      </table></div>

      <form class="card" style="margin-top:16px" (ngSubmit)="invite()">
        <h2>Invite an administrator</h2>
        <div class="toolbar">
          <input name="n" placeholder="Full name" maxlength="80" [(ngModel)]="fresh.full_name" aria-label="Full name" />
          <input name="e" type="email" placeholder="Work email" maxlength="254" [(ngModel)]="fresh.email" aria-label="Work email" />
          <select name="r" [(ngModel)]="fresh.role" aria-label="Role">@for (r of roles; track r) { <option [value]="r">{{ roleLabel(r) }}</option> }</select>
          <button class="btn" type="submit" [disabled]="!fresh.email.includes('@') || !fresh.full_name.trim()">Create invite</button>
        </div>
        <p class="small muted">Give each person the least access they need. Support Admins cannot see users' record counts unless the user grants access.</p>
      </form>
    </div>
  `,
  styles: `
    .acts { display: flex; flex-wrap: wrap; gap: 10px; }
    .linkrow { display: flex; gap: 8px; align-items: center; margin-top: 8px; flex-wrap: wrap; }
    .linkrow code { flex: 1; min-width: 200px; padding: 6px 8px; background: var(--nx-surface); border-radius: 8px; overflow-wrap: anywhere; user-select: all; }
  `,
})
export class AdminsPage implements OnInit {
  private readonly session = inject(Session);
  private readonly toasts = inject(Toasts);
  private readonly dialogs = inject(Dialogs);
  protected readonly roles = ADMIN_ROLES;
  protected readonly me = this.session.admin()?.id;
  protected readonly rows = signal<AdminAccount[]>([]);
  protected readonly link = signal<{ email: string; url: string; expires_at: string } | null>(null);
  protected readonly error = signal<string | null>(null);
  protected fresh = { full_name: '', email: '', role: 'support_admin' as AdminRole };
  protected readonly time = fmt.time;
  protected readonly ago = ago;

  ngOnInit(): void {
    void this.load();
  }

  protected roleLabel(r: AdminRole): string {
    return ROLE_LABELS[r];
  }

  protected isFuture(iso: string): boolean {
    return new Date(iso).getTime() > Date.now();
  }

  private showLink(email: string, r: { setup_token: string; expires_at: string }): void {
    this.link.set({ email, url: `${location.origin}/setup#${encodeURIComponent(r.setup_token)}`, expires_at: r.expires_at });
  }

  protected async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.toasts.show('Link copied.');
    } catch {
      this.toasts.show('Select the link and copy it.', 'info');
    }
  }

  protected async invite(): Promise<void> {
    try {
      const r = await this.session.call<{ setup_token: string; expires_at: string }>('admins.invite', { ...this.fresh, email: this.fresh.email.trim(), full_name: this.fresh.full_name.trim() });
      this.showLink(this.fresh.email.trim(), r);
      this.fresh = { full_name: '', email: '', role: 'support_admin' };
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async changeRole(a: AdminAccount, role: AdminRole): Promise<void> {
    if (role === a.role) return;
    const ok = await this.dialogs.confirm({ title: `Make ${a.full_name || a.email} a ${ROLE_LABELS[role]}?`, message: 'Their open sessions end and they sign in again with the new permissions.', confirmLabel: 'Change role', danger: role === 'super_admin' });
    if (!ok) return void this.load();
    await this.act('admins.update', { id: a.id, role }, 'Role changed.');
  }

  protected async setStatus(a: AdminAccount, status: 'active' | 'disabled'): Promise<void> {
    if (status === 'disabled' && !(await this.dialogs.confirm({ title: `Disable ${a.full_name || a.email}?`, message: 'They are signed out at once and cannot sign in until enabled again.', confirmLabel: 'Disable', danger: true }))) return;
    await this.act('admins.update', { id: a.id, status }, status === 'disabled' ? 'Administrator disabled.' : 'Administrator enabled.');
  }

  protected async reset(a: AdminAccount): Promise<void> {
    const invited = a.status === 'invited';
    if (!(await this.dialogs.confirm({
      title: invited ? 'Create a new invite link?' : `Reset access for ${a.full_name || a.email}?`,
      message: invited ? 'Any earlier link stops working.' : 'Their password and two-factor stop working now. They set new ones with a one-time link that you pass on privately.',
      confirmLabel: invited ? 'Create link' : 'Reset access',
      danger: !invited,
    }))) return;
    try {
      const r = await this.session.call<{ setup_token: string; expires_at: string }>('admins.reset_access', { id: a.id });
      this.showLink(a.email, r);
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected unlock(a: AdminAccount): Promise<void> {
    return this.act('admins.unlock', { id: a.id }, 'Account unlocked.');
  }

  protected revoke(a: AdminAccount): Promise<void> {
    return this.act('admins.revoke_sessions', { id: a.id }, 'All sessions ended.');
  }

  private async act(action: string, data: unknown, done: string): Promise<void> {
    try {
      await this.session.call(action, data);
      this.toasts.show(done);
    } catch (e) {
      this.toasts.error(e);
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.rows.set(await this.session.call<AdminAccount[]>('admins.list'));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
