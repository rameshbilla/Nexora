import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { AdminService, AdminUser } from './admin.service';

type SortKey = 'newest' | 'active' | 'transactions' | 'messages';
type ActivityFilter = 'all' | 'active7' | 'inactive30' | 'mailbox' | 'sms';

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return 'Never';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86_400);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return dateFmt.format(new Date(iso));
}

@Component({
  selector: 'nx-admin',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="pull($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Admin console" fallback="/auth/sign-in">
        <button class="nx-icon-btn" type="button" (click)="admin.refresh()" [disabled]="admin.loading()" aria-label="Refresh"><ion-icon name="repeat-outline"></ion-icon></button>
        <button class="nx-icon-btn" type="button" (click)="logout()" aria-label="Sign out of admin"><ion-icon name="power"></ion-icon></button>
      </nx-back-header>

      <main class="nx-page">
        @if (admin.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="admin.refresh()">Retry</button></nx-error-state> }

        @if (admin.overview(); as o) {
          <p class="nx-muted stamp">Updated {{ time(o.generated_at) }}</p>

          <section class="nx-hero kpis" aria-label="Users">
            <div><span class="nx-amount v">{{ o.totals.users }}</span><span class="k">Total users</span></div>
            <div><span class="nx-amount v">{{ o.totals.new_7d }}</span><span class="k">New this week</span></div>
            <div><span class="nx-amount v">{{ o.totals.active_7d }}</span><span class="k">Active (7 days)</span></div>
          </section>

          <div class="grid">
            <div class="nx-card stat"><span class="nx-muted">New today</span><b>{{ o.totals.new_today }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">New (30 days)</span><b>{{ o.totals.new_30d }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Active today</span><b>{{ o.totals.active_1d }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Active (30 days)</span><b>{{ o.totals.active_30d }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Email verified</span><b>{{ o.totals.confirmed }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Premium</span><b>{{ o.totals.premium }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Transactions</span><b>{{ o.totals.transactions }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Messages</span><b>{{ o.totals.messages }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Mailboxes</span><b>{{ o.totals.mailboxes }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Bills</span><b>{{ o.totals.bills }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Documents</span><b>{{ o.totals.documents }}</b></div>
            <div class="nx-card stat"><span class="nx-muted">Push devices</span><b>{{ o.totals.devices }}</b></div>
          </div>

          <section class="nx-card" aria-label="Sign-ups in the last 30 days">
            <div class="chart-head"><h2>Sign-ups, last 30 days</h2><b>{{ signupTotal() }}</b></div>
            <div class="chart" role="img" [attr.aria-label]="signupTotal() + ' sign-ups in the last 30 days'">
              @for (d of signupBars(); track d.day) {
                <span class="col" [title]="day(d.day) + ': ' + d.count"><i [style.height.%]="d.h" [class.zero]="d.count === 0"></i></span>
              }
            </div>
            <div class="axis nx-muted"><span>{{ day(o.signups[0]?.day) }}</span><span>Today</span></div>
          </section>

          <div class="nx-section-head"><h2>Users ({{ users().length }})</h2></div>
          <div class="nx-field"><input type="search" placeholder="Search name or email" [value]="term()" (input)="term.set($any($event.target).value)" aria-label="Search users" /></div>
          <div class="nx-segment chips" role="tablist" aria-label="Filter users">
            @for (f of filters; track f.value) {
              <button type="button" role="tab" [class.active]="filter() === f.value" [attr.aria-selected]="filter() === f.value" (click)="filter.set(f.value)">{{ f.label }}</button>
            }
          </div>
          <div class="nx-field sort">
            <label for="ad-sort">Sort by</label>
            <select id="ad-sort" (change)="sort.set($any($event.target).value)">
              <option value="newest">Newest first</option>
              <option value="active">Last active</option>
              <option value="transactions">Most transactions</option>
              <option value="messages">Most messages</option>
            </select>
          </div>

          <div class="nx-list">
            @for (u of users(); track u.id) {
              <div class="user">
                <button class="nx-row head" type="button" (click)="toggle(u.id)" [attr.aria-expanded]="open() === u.id">
                  <span class="nx-tile" [class]="'nx-tile ' + (isActive(u) ? 'green' : 'blue')">{{ initials(u) }}</span>
                  <span class="body">
                    <span class="title">{{ u.full_name || u.email }}</span>
                    <span class="sub">{{ u.full_name ? u.email + ' · ' : '' }}Active {{ ago(u.last_active) }}</span>
                  </span>
                  <span class="trail nx-muted">{{ u.transactions }} txns</span>
                </button>
                @if (open() === u.id) {
                  <div class="detail">
                    <dl class="nx-kv">
                      <dt>Joined</dt><dd>{{ date(u.created_at) }}</dd>
                      <dt>Last sign-in</dt><dd>{{ u.last_sign_in_at ? time(u.last_sign_in_at) : 'Never' }}</dd>
                      <dt>Last activity</dt><dd>{{ u.last_active ? time(u.last_active) : '—' }}</dd>
                      <dt>Email verified</dt><dd>{{ u.confirmed ? 'Yes' : 'No' }}</dd>
                      <dt>Plan</dt><dd>{{ u.plan === 'premium' ? 'Premium' : 'Free' }}</dd>
                    </dl>
                    <div class="counts">
                      <span><b>{{ u.transactions }}</b>Transactions</span>
                      <span><b>{{ u.sms }}</b>SMS</span>
                      <span><b>{{ u.emails }}</b>Emails</span>
                      <span><b>{{ u.bills }}</b>Bills</span>
                      <span><b>{{ u.accounts }}</b>Accounts / cards</span>
                      <span><b>{{ u.documents }}</b>Documents</span>
                    </div>
                    <div class="tags">
                      @for (m of u.mailboxes; track m) { <span class="nx-pill info">{{ label(m) }} connected</span> }
                      @for (c of u.consents; track c) { <span class="nx-pill ok">{{ label(c) }}</span> }
                      @if (u.devices) { <span class="nx-pill">{{ u.devices }} device{{ u.devices === 1 ? '' : 's' }}</span> }
                    </div>
                  </div>
                }
              </div>
            } @empty {
              <nx-empty-state icon="person-outline" title="No users match" />
            }
          </div>

          <div class="nx-section-head"><h2>Recent activity</h2></div>
          <div class="nx-list">
            @for (e of o.events; track $index) {
              <div class="nx-row">
                <span class="nx-tile violet"><ion-icon name="time-outline"></ion-icon></span>
                <span class="body"><span class="title">{{ label(e.action) }}</span><span class="sub">{{ e.email ?? 'Deleted user' }} · {{ time(e.at) }}</span></span>
              </div>
            } @empty {
              <nx-empty-state icon="time-outline" title="No recorded events yet" text="Mailbox disconnects, data exports and account deletions are logged here." />
            }
          </div>
        } @else if (admin.loading()) {
          <nx-skeleton-list [count]="6" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .stamp { margin: 0; font-size: 12px; text-align: right; }
    .kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .kpis > div { display: flex; flex-direction: column; gap: 2px; }
    .kpis > div + div { border-left: 1px solid rgba(255,255,255,.22); padding-left: 12px; }
    .v { font-size: 26px; }
    .k { font-size: 12px; opacity: .9; }
    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .stat { display: flex; flex-direction: column; gap: 4px; padding: 12px; min-width: 0; }
    .stat .nx-muted { font-size: 11.5px; }
    .stat b { font-family: var(--nx-font-display); font-size: 18px; }
    .chart-head { display: flex; justify-content: space-between; align-items: baseline; }
    .chart-head h2 { font-size: 15px; margin: 0 0 10px; font-family: var(--nx-font-display); }
    .chart { display: flex; align-items: flex-end; gap: 3px; height: 90px; }
    .col { flex: 1; height: 100%; display: flex; align-items: flex-end; min-width: 0; }
    .col i { display: block; width: 100%; background: var(--nx-primary); border-radius: 3px 3px 0 0; min-height: 3px; }
    .col i.zero { background: var(--nx-line); }
    .axis { display: flex; justify-content: space-between; font-size: 11px; margin-top: 6px; }
    .chips button { flex: 0 0 auto; padding: 7px 14px; font-size: 13px; }
    .sort { flex-direction: row; align-items: center; gap: 10px; }
    .sort label { white-space: nowrap; }
    .sort select { flex: 1; }
    .user { display: flex; flex-direction: column; }
    .head { width: 100%; border: 0; background: transparent; text-align: left; font: inherit; color: inherit; cursor: pointer; }
    .head .nx-tile { font-weight: 600; font-size: 14px; }
    .sub { overflow-wrap: anywhere; }
    .detail { padding: 4px 4px 14px 56px; display: flex; flex-direction: column; gap: 12px; }
    .counts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .counts span { display: flex; flex-direction: column; font-size: 11.5px; color: var(--nx-muted); background: var(--nx-surface-2); border-radius: 10px; padding: 8px; }
    .counts b { font-size: 16px; color: var(--nx-ink); font-family: var(--nx-font-display); }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; }
    @media (max-width: 380px) { .grid, .counts { grid-template-columns: repeat(2, minmax(0, 1fr)); } .detail { padding-left: 4px; } }
  `,
})
export class AdminPage implements OnInit {
  readonly admin = inject(AdminService);
  private readonly router = inject(Router);
  readonly term = signal('');
  readonly sort = signal<SortKey>('newest');
  readonly filter = signal<ActivityFilter>('all');
  readonly open = signal<string | null>(null);
  readonly ago = ago;
  readonly filters: { value: ActivityFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'active7', label: 'Active 7 days' },
    { value: 'inactive30', label: 'Inactive 30+ days' },
    { value: 'mailbox', label: 'Email connected' },
    { value: 'sms', label: 'Using SMS' },
  ];

  readonly signupTotal = computed(() => (this.admin.overview()?.signups ?? []).reduce((s, d) => s + d.count, 0));
  readonly signupBars = computed(() => {
    const rows = this.admin.overview()?.signups ?? [];
    const max = Math.max(1, ...rows.map((r) => r.count));
    return rows.map((r) => ({ ...r, h: r.count ? Math.max(8, Math.round((r.count / max) * 100)) : 0 }));
  });

  readonly users = computed(() => {
    const t = this.term().trim().toLowerCase();
    const now = Date.now();
    const days = (iso: string | null) => (iso ? (now - new Date(iso).getTime()) / 86_400_000 : Infinity);
    let list = (this.admin.overview()?.users ?? []).filter((u) => !t || `${u.email} ${u.full_name}`.toLowerCase().includes(t));
    switch (this.filter()) {
      case 'active7':
        list = list.filter((u) => days(u.last_active) <= 7);
        break;
      case 'inactive30':
        list = list.filter((u) => days(u.last_active) > 30);
        break;
      case 'mailbox':
        list = list.filter((u) => u.mailboxes.length > 0);
        break;
      case 'sms':
        list = list.filter((u) => u.sms > 0);
        break;
    }
    const by: Record<SortKey, (a: AdminUser, b: AdminUser) => number> = {
      newest: (a, b) => b.created_at.localeCompare(a.created_at),
      active: (a, b) => (b.last_active ?? '').localeCompare(a.last_active ?? ''),
      transactions: (a, b) => b.transactions - a.transactions,
      messages: (a, b) => b.messages - a.messages,
    };
    return [...list].sort(by[this.sort()]);
  });

  ngOnInit(): void {
    void this.admin.refresh();
  }

  async pull(ev: CustomEvent): Promise<void> {
    await this.admin.refresh();
    await (ev.target as HTMLIonRefresherElement).complete();
  }

  toggle(id: string) {
    this.open.update((o) => (o === id ? null : id));
  }

  isActive(u: AdminUser) {
    return !!u.last_active && Date.now() - new Date(u.last_active).getTime() < 7 * 86_400_000;
  }

  initials(u: AdminUser) {
    const src = u.full_name || u.email;
    return src
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('');
  }

  label(s: string) {
    const map: Record<string, string> = { gmail: 'Gmail', outlook: 'Outlook', sms_device: 'SMS', sms_access: 'SMS allowed', email_access: 'Email allowed', ai_processing: 'AI allowed', terms: 'Terms accepted', privacy: 'Privacy accepted' };
    return map[s] ?? s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  }

  date(iso: string) {
    return dateFmt.format(new Date(iso));
  }

  time(iso: string) {
    return timeFmt.format(new Date(iso));
  }

  day(iso: string | undefined) {
    return iso ? dayFmt.format(new Date(`${iso}T00:00:00`)) : '';
  }

  async logout(): Promise<void> {
    this.admin.logout();
    await this.router.navigateByUrl('/admin/login', { replaceUrl: true });
  }
}
