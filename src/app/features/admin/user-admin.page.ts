import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { normalizeUsername } from '../../core/auth/identifier';
import { DataGateway } from '../../core/data/data-gateway';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

interface AdminUser {
  id: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  full_name: string;
  super_admin: boolean;
  must_change_password: boolean;
  created_at: string;
  last_sign_in_at: string | null;
}

interface AuthEventRow {
  at: string;
  user_id: string | null;
  event: string;
  channel: string;
  identifier: string | null;
  detail: string | null;
}

const EVENT_LABEL: Record<string, string> = {
  signed_in: 'Signed in',
  signed_out: 'Signed out',
  sign_in_failed: 'Sign-in failed',
  signup_started: 'Signed up',
  otp_sent: 'Code sent',
  otp_resent: 'Code re-sent',
  otp_verified: 'Code verified',
  otp_failed: 'Code failed',
};

const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Super admin only: create username accounts, reset passwords to the default, see sign-in activity. */
@Component({
  selector: 'nx-user-admin',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="User management" fallback="/tabs/profile" />
      <main class="nx-page">
        <section class="stats">
          <div class="nx-card"><span>Users</span><b>{{ users().length }}</b></div>
          <div class="nx-card"><span>Signed in today</span><b>{{ activeToday() }}</b></div>
          <div class="nx-card"><span>Default password</span><b>{{ pendingCount() }}</b></div>
        </section>

        <div class="nx-segment" role="tablist" aria-label="Admin sections">
          <button type="button" role="tab" [class.active]="tab() === 'users'" [attr.aria-selected]="tab() === 'users'" (click)="tab.set('users')"><ion-icon name="people-outline"></ion-icon> Users</button>
          <button type="button" role="tab" [class.active]="tab() === 'activity'" [attr.aria-selected]="tab() === 'activity'" (click)="showActivity(null)"><ion-icon name="pulse-outline"></ion-icon> Activity</button>
        </div>

        @if (error()) {
          <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
        }
        @if (notice()) {
          <div class="nx-banner ok" role="status"><ion-icon name="checkmark-circle"></ion-icon><span>{{ notice() }}</span></div>
        }

        @if (tab() === 'users') {
          <section class="nx-card create">
            <h2>Create a user</h2>
            <div class="nx-field"><label for="ua-name">Full name</label><input id="ua-name" maxlength="80" [value]="newName()" (input)="newName.set($any($event.target).value)" /></div>
            <div class="nx-field">
              <label for="ua-user">Username</label>
              <input id="ua-user" maxlength="30" autocapitalize="none" autocomplete="off" spellcheck="false" [value]="newUsername()" (input)="newUsername.set($any($event.target).value)" />
              <span class="hint">3–30 characters: letters, numbers, dot or underscore. They sign in with the default password {{ defaultPassword() }} and must set their own.</span>
            </div>
            <button class="nx-btn" type="button" (click)="create()" [disabled]="busy()">{{ busy() ? 'Creating…' : 'Create user' }}</button>
          </section>

          <div class="nx-field search"><input type="search" placeholder="Search name, username, email or mobile" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search users" /></div>

          <div class="nx-list">
            @for (u of filtered(); track u.id) {
              <div class="nx-row user">
                <span class="nx-tile" [class.violet]="u.super_admin" [class.blue]="!u.super_admin"><b>{{ initial(u) }}</b></span>
                <span class="body">
                  <span class="title">{{ u.full_name || u.username || u.email || u.phone }}
                    @if (u.super_admin) { <span class="nx-pill info">Super admin</span> }
                    @if (u.must_change_password) { <span class="nx-pill warn">Default password</span> }
                  </span>
                  <span class="sub">{{ login(u) }} · {{ u.last_sign_in_at ? 'last sign-in ' + fmt(u.last_sign_in_at) : 'never signed in' }}</span>
                  @if (confirmReset() === u.id) {
                    <span class="confirm">
                      Reset the password of {{ u.full_name || login(u) }} to {{ defaultPassword() }}?
                      <span class="nx-grid-2">
                        <button class="nx-btn danger sm" type="button" (click)="reset(u)" [disabled]="busy()">Reset</button>
                        <button class="nx-btn outline sm" type="button" (click)="confirmReset.set(null)">Cancel</button>
                      </span>
                    </span>
                  } @else {
                    <span class="actions">
                      <button class="nx-btn outline sm" type="button" (click)="confirmReset.set(u.id)"><ion-icon name="key-outline"></ion-icon> Reset password</button>
                      <button class="nx-btn ghost sm" type="button" (click)="showActivity(u)"><ion-icon name="pulse-outline"></ion-icon> Activity</button>
                    </span>
                  }
                </span>
              </div>
            } @empty {
              <p class="nx-muted empty">{{ loading() ? 'Loading users…' : 'No users found.' }}</p>
            }
          </div>
        } @else {
          @if (activityUser(); as au) {
            <div class="filter"><span>Showing {{ au.full_name || login(au) }}</span><button class="nx-btn ghost sm" type="button" (click)="showActivity(null)">Show everyone</button></div>
          }
          <div class="nx-list">
            @for (e of events(); track $index) {
              <div class="nx-row event">
                <span class="nx-tile" [class.green]="e.event === 'signed_in'" [class.red]="e.event.endsWith('failed')" [class.blue]="e.event !== 'signed_in' && !e.event.endsWith('failed')"><ion-icon [name]="icon(e.event)"></ion-icon></span>
                <span class="body">
                  <span class="title">{{ label(e.event) }} · {{ who(e) }}</span>
                  <span class="sub">{{ fmt(e.at) }} · {{ e.channel }}@if (e.detail) { · {{ e.detail }} }</span>
                </span>
              </div>
            } @empty {
              <p class="nx-muted empty">{{ loading() ? 'Loading activity…' : 'No activity yet.' }}</p>
            }
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 14px; }
    .stats .nx-card { padding: 12px; display: flex; flex-direction: column; gap: 4px; }
    .stats span { font-size: 12px; color: var(--nx-muted); }
    .stats b { font: 700 20px var(--nx-font-display); }
    .nx-segment { margin-bottom: 14px; }
    .nx-segment button { display: inline-flex; gap: 6px; align-items: center; justify-content: center; }
    .nx-banner { margin-bottom: 12px; }
    .create { display: grid; gap: 12px; margin-bottom: 14px; }
    .create h2 { margin: 0; font-size: 16px; }
    .hint { font-size: 12px; color: var(--nx-muted); }
    .search { margin-bottom: 10px; }
    .user, .event { align-items: flex-start; }
    .title .nx-pill { margin-left: 6px; }
    .actions { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
    .actions .nx-btn { display: inline-flex; gap: 6px; align-items: center; }
    .confirm { display: grid; gap: 8px; margin-top: 8px; font-size: 13px; }
    .filter { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; font-size: 14px; }
    .empty { text-align: center; padding: 24px 0; }
  `,
})
export class UserAdminPage implements OnInit {
  private readonly api = inject(DataGateway);

  readonly tab = signal<'users' | 'activity'>('users');
  readonly users = signal<AdminUser[]>([]);
  readonly events = signal<AuthEventRow[]>([]);
  readonly defaultPassword = signal('123456');
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly query = signal('');
  readonly newName = signal('');
  readonly newUsername = signal('');
  readonly confirmReset = signal<string | null>(null);
  readonly activityUser = signal<AdminUser | null>(null);

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.users();
    return this.users().filter((u) => [u.full_name, u.username, u.email, u.phone].some((v) => (v ?? '').toLowerCase().includes(q)));
  });
  readonly activeToday = computed(() => {
    const today = new Date().toDateString();
    return this.users().filter((u) => u.last_sign_in_at && new Date(u.last_sign_in_at).toDateString() === today).length;
  });
  readonly pendingCount = computed(() => this.users().filter((u) => u.must_change_password).length);
  private readonly byId = computed(() => new Map(this.users().map((u) => [u.id, u])));

  ngOnInit(): void {
    void this.loadUsers();
  }

  private async call<T>(body: Record<string, unknown>): Promise<T> {
    return this.api.invoke<T>('user-admin', body);
  }

  private fail(e: unknown, fallback: string): void {
    this.error.set(e instanceof Error && e.message ? e.message : fallback);
  }

  async loadUsers(): Promise<void> {
    this.loading.set(true);
    try {
      const r = await this.call<{ users: AdminUser[]; default_password: string }>({ action: 'list_users' });
      this.users.set(r.users);
      this.defaultPassword.set(r.default_password);
    } catch (e) {
      this.fail(e, 'Could not load users.');
    } finally {
      this.loading.set(false);
    }
  }

  async create(): Promise<void> {
    this.error.set(null);
    this.notice.set(null);
    const name = this.newName().trim();
    const username = normalizeUsername(this.newUsername());
    if (!name) return this.error.set('Enter the full name.');
    if (!username) return this.error.set('Enter a username of 3–30 letters, numbers, dots or underscores.');
    this.busy.set(true);
    try {
      const r = await this.call<{ user: AdminUser; default_password: string }>({ action: 'create_user', username, full_name: name });
      this.users.update((list) => [r.user, ...list]);
      this.newName.set('');
      this.newUsername.set('');
      this.notice.set(`Created ${name}. Username: ${username} · Password: ${r.default_password}. They will choose their own password at first sign-in.`);
    } catch (e) {
      this.fail(e, 'Could not create the user.');
    } finally {
      this.busy.set(false);
    }
  }

  async reset(u: AdminUser): Promise<void> {
    this.error.set(null);
    this.notice.set(null);
    this.busy.set(true);
    try {
      const r = await this.call<{ user: AdminUser; default_password: string }>({ action: 'reset_password', user_id: u.id });
      this.users.update((list) => list.map((x) => (x.id === u.id ? r.user : x)));
      this.confirmReset.set(null);
      this.notice.set(`Password of ${u.full_name || this.login(u)} is now ${r.default_password}. They must choose a new one when they sign in.`);
    } catch (e) {
      this.fail(e, 'Could not reset the password.');
    } finally {
      this.busy.set(false);
    }
  }

  async showActivity(u: AdminUser | null): Promise<void> {
    this.tab.set('activity');
    this.activityUser.set(u);
    this.error.set(null);
    this.notice.set(null);
    this.loading.set(true);
    this.events.set([]);
    try {
      const r = await this.call<{ events: AuthEventRow[] }>({ action: 'activity', ...(u ? { user_id: u.id } : {}), limit: 300 });
      this.events.set(r.events);
    } catch (e) {
      this.fail(e, 'Could not load activity.');
    } finally {
      this.loading.set(false);
    }
  }

  login(u: AdminUser): string {
    return u.username ? `@${u.username}` : (u.email ?? u.phone ?? '');
  }

  initial(u: AdminUser): string {
    return (u.full_name || u.username || u.email || '?').charAt(0).toUpperCase();
  }

  who(e: AuthEventRow): string {
    const u = e.user_id ? this.byId().get(e.user_id) : undefined;
    if (u) return u.full_name || this.login(u);
    return e.identifier?.replace(/@users\.nexora\.app$/, '') ?? 'Unknown';
  }

  label(ev: string): string {
    return EVENT_LABEL[ev] ?? ev;
  }

  icon(ev: string): string {
    if (ev === 'signed_in') return 'log-in-outline';
    if (ev === 'signed_out') return 'log-out-outline';
    if (ev.endsWith('failed')) return 'alert-circle-outline';
    return 'key-outline';
  }

  fmt(iso: string): string {
    return when.format(new Date(iso));
  }
}
