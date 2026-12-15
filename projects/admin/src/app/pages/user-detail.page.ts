import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ago, fmt } from '../core/format';
import { LoginEvent, UserDetail, UserStatus } from '../core/models';
import { Session } from '../core/session';
import { Dialogs, errorText, Toasts } from '../core/ui';
import { PillComponent } from '../shared/pill';

const COUNT_LABELS: Record<string, string> = {
  transactions: 'Transactions', bank_accounts: 'Accounts & cards', bills: 'Bills', chit_funds: 'Chit funds', lent: 'Money lent (records)',
  borrowed: 'Money borrowed (records)', interest_accounts: 'Interest accounts', calendar_events: 'Calendar events', notes: 'Notes', trips: 'Trips',
  warranties: 'Warranties', vault_documents: 'Vault documents', documents: 'Documents', messages: 'Messages', ai_errors_7d: 'AI errors (7 days)',
};

@Component({
  selector: 'ax-user-detail',
  imports: [RouterLink, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <p><a routerLink="/users">← Users</a></p>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      @if (u(); as u) {
        <div class="page-head">
          <div>
            <h1>{{ u.full_name || u.email || u.phone }}</h1>
            <p><ax-pill [value]="u.status.status" /> · {{ u.plan === 'premium' ? 'Premium' : 'Free' }} plan · joined {{ date(u.created_at) }} · last active {{ ago(u.last_active) }}</p>
          </div>
          @if (session.can('users.manage')) {
            <div class="actions">
              @if (u.status.status !== 'active') {
                <button type="button" class="btn" (click)="setStatus('active')">{{ u.status.status === 'blocked' ? 'Unblock' : 'Activate' }}</button>
              } @else {
                <button type="button" class="btn ghost" (click)="setStatus('deactivated')">Deactivate</button>
                <button type="button" class="btn danger" (click)="setStatus('blocked')">Block</button>
              }
              <button type="button" class="btn ghost" (click)="togglePlan()">Make {{ u.plan === 'premium' ? 'Free' : 'Premium' }}</button>
            </div>
          }
        </div>
        @if (u.status.status !== 'active' && u.status.reason) { <p class="notice warn">{{ label(u.status.status) }}: {{ u.status.reason }}{{ u.status.changed_at ? ' (' + time(u.status.changed_at) + ')' : '' }}. The user cannot sign in; their data is kept.</p> }

        <div class="grid two">
          <section class="card">
            <h2>Account</h2>
            <dl class="kv">
              <dt>User id</dt><dd class="mono">{{ u.id }}</dd>
              <dt>Email</dt><dd>{{ u.email || '—' }} @if (u.email) { <ax-pill [value]="u.email_verified ? 'active' : 'pending'" [label]="u.email_verified ? 'Verified' : 'Not verified'" /> }</dd>
              <dt>Mobile</dt><dd>{{ u.phone ? '+' + u.phone : '—' }} @if (u.phone) { <ax-pill [value]="u.phone_verified ? 'active' : 'pending'" [label]="u.phone_verified ? 'Verified' : 'Not verified'" /> }</dd>
              <dt>Sign-in methods</dt><dd>{{ u.providers.join(', ') || '—' }}</dd>
              <dt>Last sign-in</dt><dd>{{ time(u.last_sign_in_at) }}</dd>
              <dt>Locale</dt><dd>{{ u.locale }} · {{ u.timezone }}</dd>
              <dt>Consents</dt><dd>{{ u.consents.length ? u.consents.map(label).join(', ') : 'None' }}</dd>
              <dt>Mailboxes</dt><dd>@for (m of u.mailboxes; track $index) { {{ label(m.provider) }} <ax-pill [value]="m.status" /> } @empty { None }</dd>
              <dt>Support access</dt><dd>@if (u.support_access; as g) { Granted by the user until {{ time(g.expires_at) }} } @else { Not granted }</dd>
            </dl>
          </section>

          <section class="card">
            <h2>Data held (record counts)</h2>
            @if (u.counts; as c) {
              @if (u.counts_source === 'user_grant') { <p class="notice">Shown because the user granted support access. This view is recorded in the audit log.</p> }
              <div class="counts">@for (k of countKeys(); track k) { <div><b>{{ n(c[k]) }}</b><span>{{ countLabel(k) }}</span></div> }</div>
              <p class="small muted">Counts only. Amounts, balances, descriptions and notes are never shown in the console.</p>
            } @else {
              <p class="muted">Not available to your role. Support staff see these counts only while the user has granted support access from the app.</p>
            }
          </section>
        </div>

        @if (u.devices) {
          <h2 class="section-title">Devices</h2>
          <div class="table-wrap"><table class="data">
            <thead><tr><th>Device</th><th>OS</th><th>App version</th><th>First seen</th><th>Last seen</th></tr></thead>
            <tbody>@for (dv of u.devices; track $index) { <tr><td>{{ dv.device_model || label(dv.platform) }}</td><td>{{ dv.os_version || '—' }}</td><td class="mono">{{ dv.app_version || '—' }}</td><td>{{ date(dv.first_seen_at) }}</td><td>{{ ago(dv.last_seen_at) }}</td></tr> }
              @empty { <tr><td colspan="5" class="muted">No device has reported in yet ({{ u.push_devices }} registered for push).</td></tr> }</tbody>
          </table></div>
        }

        @if (session.can('users.login_history')) {
          <h2 class="section-title">Sign-in history</h2>
          <div class="table-wrap"><table class="data compact">
            <thead><tr><th>When</th><th>Event</th><th>Channel</th><th>IP</th><th>Device</th></tr></thead>
            <tbody>@for (e of history(); track $index) { <tr><td>{{ time(e.at) }}</td><td><ax-pill [value]="e.event.includes('fail') ? 'failed' : 'active'" [label]="label(e.event)" /></td><td>{{ label(e.channel) }}</td><td class="mono">{{ e.ip || '—' }}</td><td class="small">{{ e.user_agent || '—' }}</td></tr> }
              @empty { <tr><td colspan="5" class="muted">No sign-in events recorded.</td></tr> }</tbody>
          </table></div>
        }

        @if (u.tickets) {
          <h2 class="section-title">Support tickets</h2>
          <div class="table-wrap"><table class="data compact">
            <tbody>@for (t of u.tickets; track t.id) { <tr><td><a [routerLink]="['/support', t.id]">#{{ t.number }} {{ t.subject }}</a></td><td><ax-pill [value]="t.status" /></td><td><ax-pill [value]="t.priority" /></td><td>{{ date(t.created_at) }}</td></tr> }
              @empty { <tr><td class="muted">No tickets.</td></tr> }</tbody>
          </table></div>
        }

        @if (u.deletion_requests) {
          <h2 class="section-title">Account deletion</h2>
          <section class="card">
            @for (r of u.deletion_requests; track r.id) {
              <p><ax-pill [value]="r.status" /> requested {{ date(r.requested_at) }} via {{ r.source }}{{ r.reason ? ': “' + r.reason + '”' : '' }}. <a routerLink="/deletion-requests">Review requests</a></p>
            } @empty { <p class="muted">No deletion request.</p> }
            @if (session.can('users.delete') && !openDeletion()) {
              <button type="button" class="btn ghost sm" (click)="requestDeletion()">Record a deletion request</button>
            }
          </section>
        }
      } @else if (!error()) { <p class="muted">Loading…</p> }
    </div>
  `,
  styles: `
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .counts { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; margin-bottom: 8px; }
    .counts div { background: var(--nx-surface-2); border-radius: 10px; padding: 8px 10px; }
    .counts b { display: block; font: 700 18px var(--nx-font-display); } .counts span { font-size: 12px; color: var(--nx-muted); }
  `,
})
export class UserDetailPage implements OnInit {
  readonly id = input.required<string>();
  protected readonly session = inject(Session);
  private readonly dialogs = inject(Dialogs);
  private readonly toasts = inject(Toasts);
  protected readonly u = signal<UserDetail | null>(null);
  protected readonly history = signal<LoginEvent[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly date = fmt.date;
  protected readonly time = fmt.time;
  protected readonly n = fmt.num;
  protected readonly label = fmt.label;
  protected readonly ago = ago;
  protected readonly countKeys = computed(() => Object.keys(this.u()?.counts ?? {}));
  protected readonly openDeletion = computed(() => (this.u()?.deletion_requests ?? []).some((r) => r.status === 'pending' || r.status === 'approved'));

  ngOnInit(): void {
    void this.load();
  }

  protected countLabel(k: string): string {
    return COUNT_LABELS[k] ?? fmt.label(k);
  }

  private async load(): Promise<void> {
    try {
      this.u.set(await this.session.call<UserDetail>('users.get', { id: this.id() }));
      if (this.session.can('users.login_history')) this.history.set(await this.session.call<LoginEvent[]>('users.login_history', { id: this.id(), limit: 50 }));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  protected async setStatus(status: UserStatus): Promise<void> {
    const u = this.u()!;
    const verb = status === 'blocked' ? 'Block' : status === 'deactivated' ? 'Deactivate' : u.status.status === 'blocked' ? 'Unblock' : 'Activate';
    const reason = await this.dialogs.open({
      title: `${verb} ${u.full_name || u.email || 'this user'}?`,
      message:
        status === 'active'
          ? 'They will be able to sign in again.'
          : 'They will be signed out within an hour and cannot sign in. Nothing is deleted: their data, and data on their phone, are kept.',
      confirmLabel: verb,
      danger: status === 'blocked',
      input: { label: 'Reason (kept in the audit log)', required: status !== 'active', multiline: true },
    });
    if (reason === null) return;
    try {
      await this.session.call('users.set_status', { id: u.id, status, reason });
      this.toasts.show({ Block: 'Account blocked.', Deactivate: 'Account deactivated.', Unblock: 'Account unblocked.', Activate: 'Account activated.' }[verb]);
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async togglePlan(): Promise<void> {
    const u = this.u()!;
    const plan = u.plan === 'premium' ? 'free' : 'premium';
    const reason = await this.dialogs.open({ title: `Change plan to ${plan === 'premium' ? 'Premium' : 'Free'}?`, message: 'Feature availability follows the plan.', confirmLabel: 'Change plan', input: { label: 'Reason', required: true } });
    if (reason === null) return;
    try {
      await this.session.call('users.set_plan', { id: u.id, plan, reason });
      this.toasts.show('Plan changed.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async requestDeletion(): Promise<void> {
    const reason = await this.dialogs.open({
      title: 'Record a deletion request',
      message: 'Use this when the user asked for deletion by email or support. The request is reviewed on the Deletion requests page before anything is deleted.',
      confirmLabel: 'Record request',
      input: { label: 'How did the user ask, and how was their identity checked?', required: true, multiline: true },
    });
    if (reason === null) return;
    try {
      await this.session.call('deletion.create', { user_id: this.u()!.id, source: 'support', reason });
      this.toasts.show('Deletion request recorded.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }
}
