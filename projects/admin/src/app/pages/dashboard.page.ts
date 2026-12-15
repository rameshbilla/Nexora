import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ago, fmt } from '../core/format';
import { Dashboard } from '../core/models';
import { Session } from '../core/session';
import { errorText } from '../core/ui';
import { BarListComponent } from '../shared/bar-list';
import { LineChartComponent } from '../shared/line-chart';
import { PillComponent } from '../shared/pill';

@Component({
  selector: 'ax-dashboard',
  imports: [RouterLink, LineChartComponent, BarListComponent, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div><h1>Dashboard</h1><p>@if (d(); as x) { Updated {{ ago(x.generated_at) }} } @else { Loading… }</p></div>
        <button type="button" class="btn ghost" (click)="load()" [disabled]="loading()">Refresh</button>
      </div>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }

      @if (d(); as x) {
        <div class="kpis">
          <div class="kpi hero"><span class="k">Total registered users</span><span class="v">{{ n(x.users.total) }}</span><span class="s">{{ n(x.users.new_30d) }} joined in 30 days</span></div>
          <div class="kpi"><span class="k">Active users (30 days)</span><span class="v">{{ n(x.users.active) }}</span></div>
          <div class="kpi"><span class="k">Inactive users</span><span class="v">{{ n(x.users.inactive) }}</span><span class="s">{{ n(x.users.blocked) }} blocked · {{ n(x.users.deactivated) }} deactivated</span></div>
          <div class="kpi"><span class="k">New registrations</span><span class="v">{{ n(x.users.new_today) }}</span><span class="s">today · {{ n(x.users.new_7d) }} this week</span></div>
          <div class="kpi"><span class="k">Daily active users</span><span class="v">{{ n(x.users.dau) }}</span><span class="s">today</span></div>
          <div class="kpi"><span class="k">Monthly active users</span><span class="v">{{ n(x.users.mau) }}</span><span class="s">last 30 days</span></div>
          @if (x.support; as s) {
            <a class="kpi" routerLink="/support"><span class="k">Open support requests</span><span class="v">{{ n(s.open + s.in_progress + s.waiting_user) }}</span><span class="s">{{ s.urgent }} urgent · {{ s.resolved_7d }} resolved this week</span></a>
          }
          @if (x.deletion_requests_pending !== undefined) {
            <a class="kpi" routerLink="/deletion-requests"><span class="k">Deletion requests</span><span class="v">{{ n(x.deletion_requests_pending) }}</span><span class="s">waiting for review</span></a>
          }
        </div>

        <div class="grid two">
          <section class="card"><ax-line-chart title="New registrations, last 30 days" unit="sign-ups" [points]="pts(x.signups)" /></section>
          <section class="card"><ax-line-chart title="Daily active users, last 30 days" [points]="pts(x.dau_series)" /></section>
        </div>

        <div class="grid three" style="margin-top:16px">
          <section class="card"><ax-bar-list title="App version" [bars]="versions()" /></section>
          <section class="card"><ax-bar-list title="Device model" [bars]="models()" /></section>
          <section class="card"><ax-bar-list title="Android version" [bars]="os()" />
            <p class="small muted">{{ n(x.push_devices) }} devices registered for push.</p></section>
        </div>

        <h2 class="section-title">System health</h2>
        <section class="card">
          <div class="health">
            <div><span class="muted small">Database</span><ax-pill [value]="x.health.database.ok ? 'active' : 'failed'" [label]="x.health.database.ok ? 'Reachable' : 'Unreachable'" /> <span class="small muted">{{ bytes(x.health.database.size_bytes) }}{{ x.health.db_latency_ms ? ' · ' + x.health.db_latency_ms + ' ms' : '' }}</span></div>
            <div><span class="muted small">Failed user sign-ins (24 h)</span><b>{{ n(x.health.user_auth_failures_24h) }}</b></div>
            <div><span class="muted small">Failed admin sign-ins (24 h)</span><b>{{ n(x.health.admin_login_failures_24h) }}</b></div>
            <div><span class="muted small">AI calls (24 h)</span><b>{{ aiSummary() }}</b></div>
            <div><span class="muted small">Mailboxes</span><b>{{ mailSummary() }}</b></div>
            <div><span class="muted small">In-app notifications (24 h)</span><b>{{ n(x.health.notifications_24h) }}</b></div>
          </div>
          @if (x.health.config; as c) {
            <p class="small muted">Push {{ c.push ? 'configured' : 'not configured' }} · AI {{ c.ai ? 'configured' : 'not configured' }} · Admin encryption key {{ c.encryption_key ? 'set' : 'MISSING' }} · {{ c.console_origins }} console origin(s) allowed</p>
          }
          <div class="table-wrap" style="margin-top:12px">
            <table class="data compact">
              <thead><tr><th>Scheduled job</th><th>Schedule</th><th>Last run</th><th>Result</th></tr></thead>
              <tbody>
                @for (j of x.health.jobs; track j.name) {
                  <tr><td>{{ j.name }}</td><td class="mono">{{ j.schedule }}</td><td>{{ j.last_run ? ago(j.last_run) : 'Never' }}</td>
                    <td><ax-pill [value]="j.last_status ?? 'skipped'" [label]="j.last_status ?? 'No runs'" />@if (j.last_message) { <span class="cell-sub">{{ j.last_message }}</span> }</td></tr>
                } @empty { <tr><td colspan="4" class="muted">Job history is not available.</td></tr> }
              </tbody>
            </table>
          </div>
        </section>
      }
    </div>
  `,
  styles: `
    a.kpi { color: inherit; text-decoration: none; } a.kpi:hover { border-color: var(--nx-primary); }
    .health { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px 20px; margin-bottom: 8px; }
    .health > div { display: flex; flex-direction: column; gap: 2px; }
  `,
})
export class DashboardPage implements OnInit {
  private readonly session = inject(Session);
  protected readonly d = signal<Dashboard | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly n = fmt.num;
  protected readonly bytes = fmt.bytes;
  protected readonly ago = ago;

  protected readonly versions = computed(() => (this.d()?.app_versions ?? []).map((v) => ({ label: v.version, value: v.users })));
  protected readonly models = computed(() => (this.d()?.device_models ?? []).map((v) => ({ label: v.model, value: v.users })));
  protected readonly os = computed(() => (this.d()?.os_versions ?? []).map((v) => ({ label: v.os, value: v.users })));
  protected readonly aiSummary = computed(() => summary(this.d()?.health.ai_24h));
  protected readonly mailSummary = computed(() => summary(this.d()?.health.mailboxes));

  ngOnInit(): void {
    void this.load();
  }

  protected pts(s: { day: string; count: number }[]) {
    return s.map((p) => ({ day: p.day, value: p.count }));
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.d.set(await this.session.call<Dashboard>('dashboard.get'));
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.loading.set(false);
    }
  }
}

function summary(m: Record<string, number> | undefined): string {
  const entries = Object.entries(m ?? {});
  if (!entries.length) return 'None';
  return entries.map(([k, v]) => `${fmt.num(v)} ${k.replace(/_/g, ' ')}`).join(' · ');
}
