import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { normalizeUsername } from '../../core/auth/identifier';
import { DataGateway } from '../../core/data/data-gateway';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { ToastService } from '../../core/ui/toast.service';
import { LoginDetails } from '../../shared/domain/app-share';
import { AppShareService } from '../settings/app-share.service';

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

interface TicketRow {
  id: string;
  number: number;
  subject: string;
  status: string;
  who: string;
  last_at: string;
  last_author: 'user' | 'admin' | 'system' | null;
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
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="User management" fallback="/tabs/profile" />
      <main class="nx-page">
        <section class="stats">
          <div class="nx-card"><span>Users</span><b>{{ users().length }}</b></div>
          <div class="nx-card"><span>Signed in today</span><b>{{ activeToday() }}</b></div>
          <div class="nx-card"><span>Default password</span><b>{{ pendingCount() }}</b></div>
          <button type="button" class="nx-card" [class.alert]="needsReply() > 0" (click)="showSupport('active')"><span>Needs reply</span><b>{{ needsReply() }}</b></button>
        </section>

        <div class="nx-segment" role="tablist" aria-label="Admin sections">
          <button type="button" role="tab" [class.active]="tab() === 'users'" [attr.aria-selected]="tab() === 'users'" (click)="tab.set('users')"><ion-icon name="people-outline"></ion-icon> Users</button>
          <button type="button" role="tab" [class.active]="tab() === 'activity'" [attr.aria-selected]="tab() === 'activity'" (click)="showActivity(null)"><ion-icon name="pulse-outline"></ion-icon> Activity</button>
          <button type="button" role="tab" [class.active]="tab() === 'support'" [attr.aria-selected]="tab() === 'support'" (click)="showSupport()"><ion-icon name="chatbubbles-outline"></ion-icon> Support</button>
          <button type="button" role="tab" [class.active]="tab() === 'message'" [attr.aria-selected]="tab() === 'message'" (click)="compose(null)"><ion-icon name="megaphone-outline"></ion-icon> Message</button>
        </div>

        @if (error()) {
          <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
        }
        @if (notice()) {
          <div class="nx-banner ok" role="status"><ion-icon name="checkmark-circle"></ion-icon><span>{{ notice() }}</span></div>
        }
        @if (credentials(); as c) {
          <section class="nx-card creds" aria-label="Sign-in details to share">
            <div class="ch"><h2><ion-icon name="paper-plane-outline"></ion-icon> Send sign-in details to {{ c.name }}</h2>
              <button class="nx-icon-btn" type="button" (click)="credentials.set(null)" aria-label="Close"><ion-icon name="close"></ion-icon></button></div>
            <dl class="nx-kv">
              <dt>Username</dt><dd><b>{{ c.username }}</b></dd>
              <dt>Password</dt><dd><b>{{ c.password }}</b></dd>
              <dt>Download</dt><dd>{{ share.latest() ? 'Nexora ' + share.latest()!.version + ' link included' : 'No link (offline)' }}</dd>
            </dl>
            <p class="nx-muted small">The message also says how to install Nexora and what it does. They must set their own password at first sign-in.</p>
            <div class="nx-grid-2">
              <button class="nx-btn sm" type="button" (click)="shareLogin(c)"><ion-icon name="share-social-outline"></ion-icon> Share</button>
              <button class="nx-btn sm outline" type="button" (click)="copyLogin(c)"><ion-icon name="copy-outline"></ion-icon> Copy</button>
            </div>
          </section>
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
                  @if (confirming()?.id === u.id && confirming()?.kind === 'reset') {
                    <span class="confirm">
                      Reset the password of {{ u.full_name || login(u) }} to {{ defaultPassword() }}?
                      <span class="nx-grid-2">
                        <button class="nx-btn danger sm" type="button" (click)="reset(u)" [disabled]="busy()">Reset</button>
                        <button class="nx-btn outline sm" type="button" (click)="confirming.set(null)">Cancel</button>
                      </span>
                    </span>
                  } @else if (confirming()?.id === u.id && confirming()?.kind === 'delete') {
                    <span class="confirm" role="alertdialog">
                      <b class="nx-out">Delete {{ u.full_name || login(u) }} ({{ login(u) }})?</b>
                      All their data, files and connected mailboxes are removed for good. This cannot be undone.
                      <span class="nx-grid-2">
                        <button class="nx-btn danger sm" type="button" (click)="remove(u)" [disabled]="busy()">{{ busy() ? 'Deleting…' : 'Delete' }}</button>
                        <button class="nx-btn outline sm" type="button" (click)="confirming.set(null)">Cancel</button>
                      </span>
                    </span>
                  } @else {
                    <span class="actions">
                      <button class="nx-btn outline sm" type="button" (click)="confirming.set({ id: u.id, kind: 'reset' })"><ion-icon name="key-outline"></ion-icon> Reset password</button>
                      @if (u.must_change_password && !u.super_admin) {
                        <button class="nx-btn ghost sm share-login" type="button" (click)="offerLogin(u)"><ion-icon name="paper-plane-outline"></ion-icon> Share login</button>
                      }
                      <button class="nx-btn ghost sm" type="button" (click)="showActivity(u)"><ion-icon name="pulse-outline"></ion-icon> Activity</button>
                      <button class="nx-btn ghost sm" type="button" (click)="compose(u)"><ion-icon name="megaphone-outline"></ion-icon> Message</button>
                      @if (!u.super_admin && canGrant()) {
                        <button class="nx-btn ghost sm" type="button" (click)="setOwner(u)" [disabled]="busy()"><ion-icon name="home-outline"></ion-icon> {{ owners().has(u.id) ? 'Stop own customers' : 'Allow own customers' }}</button>
                      }
                      @if (!u.super_admin) {
                        <button class="nx-btn ghost sm danger-text" type="button" (click)="confirming.set({ id: u.id, kind: 'delete' })"><ion-icon name="trash-outline"></ion-icon> Delete</button>
                      }
                    </span>
                  }
                </span>
              </div>
            } @empty {
              <p class="nx-muted empty">{{ loading() ? 'Loading users…' : 'No users found.' }}</p>
            }
          </div>
        } @else if (tab() === 'support') {
          <div class="filter">
            <span>{{ ticketFilter() === 'active' ? 'Open requests' : 'All requests' }}</span>
            <button class="nx-btn ghost sm" type="button" (click)="showSupport(ticketFilter() === 'active' ? 'all' : 'active')">{{ ticketFilter() === 'active' ? 'Show all' : 'Show open only' }}</button>
          </div>
          <div class="nx-list">
            @for (t of tickets(); track t.id) {
              <a class="nx-row" [routerLink]="['/admin/support', t.id]">
                <span class="nx-tile" [class.orange]="t.last_author === 'user' || !t.last_author" [class.green]="t.status === 'resolved' || t.status === 'closed'" [class.blue]="t.last_author === 'admin' && t.status !== 'resolved' && t.status !== 'closed'"><ion-icon name="chatbubbles-outline"></ion-icon></span>
                <span class="body">
                  <span class="title">@if (t.subject === 'Chat with admin') { Chat · {{ t.who }} } @else { #{{ t.number }} · {{ t.subject }} }</span>
                  <span class="sub">{{ t.who }} · {{ statusText(t.status) }} · {{ fmt(t.last_at) }}@if (t.last_author === 'user' && t.status !== 'closed') { · <b>needs reply</b> }</span>
                </span>
              </a>
            } @empty {
              <p class="nx-muted empty">{{ loading() ? 'Loading support requests…' : 'No support requests.' }}</p>
            }
          </div>
        } @else if (tab() === 'message') {
          <section class="nx-card create">
            <h2>Send a message</h2>
            <p class="nx-muted intro">It appears in the notification bell of the people you choose, e.g. news about a new feature.</p>
            <div class="nx-field">
              <label for="ua-to">To</label>
              <select id="ua-to" [value]="msgTo()" (change)="msgTo.set($any($event.target).value)">
                <option value="">All users ({{ users().length }})</option>
                @for (u of users(); track u.id) { <option [value]="u.id">{{ (u.full_name || login(u)) + ' · ' + login(u) }}</option> }
              </select>
            </div>
            <div class="nx-field"><label for="ua-title">Title</label><input id="ua-title" maxlength="120" [value]="msgTitle()" (input)="msgTitle.set($any($event.target).value)" placeholder="e.g. New: AI chat reads answers aloud" /></div>
            <div class="nx-field">
              <label for="ua-body">Message</label>
              <textarea id="ua-body" rows="5" maxlength="2000" [value]="msgBody()" (input)="msgBody.set($any($event.target).value)"></textarea>
              <span class="hint">{{ msgBody().length }}/2000</span>
            </div>
            <button class="nx-btn" type="button" (click)="send()" [disabled]="busy()">{{ busy() ? 'Sending…' : msgTo() ? 'Send to this user' : 'Send to everyone' }}</button>
          </section>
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
    .stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 14px; }
    .stats .nx-card { padding: 12px; display: flex; flex-direction: column; gap: 4px; text-align: left; font: inherit; color: inherit; }
    .stats button.nx-card { cursor: pointer; }
    .stats .alert b { color: var(--nx-danger, #d14343); }
    .stats span { font-size: 12px; color: var(--nx-muted); }
    .stats b { font: 700 20px var(--nx-font-display); }
    .nx-segment { margin-bottom: 14px; }
    .nx-segment button { display: inline-flex; gap: 6px; align-items: center; justify-content: center; }
    .nx-banner { margin-bottom: 12px; }
    .create { display: grid; gap: 12px; margin-bottom: 14px; }
    .creds { display: grid; gap: 10px; margin-bottom: 14px; border-left: 3px solid var(--nx-success); }
    .creds .ch { display: flex; align-items: center; gap: 8px; }
    .creds h2 { flex: 1; margin: 0; font-size: 15px; display: flex; gap: 6px; align-items: center; }
    .creds .small { font-size: 12px; margin: 0; }
    .creds .nx-btn { display: inline-flex; gap: 6px; align-items: center; justify-content: center; }
    .create h2 { margin: 0; font-size: 16px; }
    .intro { margin: -4px 0 0; font-size: 13px; }
    textarea { resize: vertical; }
    .hint { font-size: 12px; color: var(--nx-muted); }
    .search { margin-bottom: 10px; }
    .user, .event { align-items: flex-start; }
    .title .nx-pill { margin-left: 6px; }
    .actions { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
    .danger-text { color: var(--nx-danger); }
    .actions .nx-btn { display: inline-flex; gap: 6px; align-items: center; }
    .confirm { display: grid; gap: 8px; margin-top: 8px; font-size: 13px; }
    .filter { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; font-size: 14px; }
    .empty { text-align: center; padding: 24px 0; }
  `,
})
export class UserAdminPage implements OnInit {
  private readonly api = inject(DataGateway);

  readonly tab = signal<'users' | 'activity' | 'message' | 'support'>('users');
  readonly tickets = signal<TicketRow[]>([]);
  readonly ticketFilter = signal<'active' | 'all'>('active');
  /** Message recipient: a user id, or '' for everyone. */
  readonly msgTo = signal('');
  readonly msgTitle = signal('');
  readonly msgBody = signal('');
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
  readonly confirming = signal<{ id: string; kind: 'reset' | 'delete' } | null>(null);
  readonly activityUser = signal<AdminUser | null>(null);
  /** Sign-in details of the account just created or reset, ready to share. */
  readonly credentials = signal<LoginDetails | null>(null);
  readonly share = inject(AppShareService);
  private readonly toast = inject(ToastService);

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
  /** Open support requests and chats whose last message is from the user. */
  readonly needsReply = computed(() => this.tickets().filter((t) => t.last_author === 'user' && t.status !== 'resolved' && t.status !== 'closed').length);
  private readonly byId = computed(() => new Map(this.users().map((u) => [u.id, u])));

  ngOnInit(): void {
    void this.share.load();
    void this.loadUsers();
    void this.loadOwners();
    void this.loadActiveTickets();
  }

  /** Fills the "Needs reply" count without leaving the Users tab. */
  private async loadActiveTickets(): Promise<void> {
    try {
      const r = await this.call<{ tickets: TicketRow[] }>({ action: 'list_tickets', status: 'active' });
      if (this.ticketFilter() === 'active') this.tickets.set(r.tickets);
    } catch {
      /* the count stays 0; the Support tab shows the error */
    }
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
      this.notice.set(`Created ${name}. They will choose their own password at first sign-in.`);
      this.credentials.set({ name, username, password: r.default_password });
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
      this.confirming.set(null);
      this.notice.set(`Password of ${u.full_name || this.login(u)} is reset. They must choose a new one when they sign in.`);
      this.credentials.set({ name: u.full_name || this.login(u), username: this.signInId(u), password: r.default_password });
    } catch (e) {
      this.fail(e, 'Could not reset the password.');
    } finally {
      this.busy.set(false);
    }
  }

  /** Accounts that may give their tenants and borrowers a login (super admins always can). */
  readonly owners = signal<ReadonlySet<string>>(new Set());
  readonly canGrant = signal(false);

  private async loadOwners(): Promise<void> {
    try {
      this.owners.set(new Set((await this.api.rpc<string[]>('portal_owner_ids')) as string[]));
      this.canGrant.set(true);
    } catch {
      /* the server does not have customers yet: the button stays hidden */
    }
  }

  async setOwner(u: AdminUser): Promise<void> {
    const on = !this.owners().has(u.id);
    this.error.set(null);
    this.busy.set(true);
    try {
      await this.api.rpc('portal_owner_set', { p_user: u.id, p_on: on });
      await this.loadOwners();
      this.notice.set(on ? `${u.full_name || this.login(u)} can now add their own customers (Profile → Customers).` : `${u.full_name || this.login(u)} can no longer manage customers. Logins already made keep working.`);
    } catch (e) {
      this.fail(e, 'Could not change this.');
    } finally {
      this.busy.set(false);
    }
  }

  /** Shows the share card for a user who still has the default password. */
  offerLogin(u: AdminUser): void {
    this.credentials.set({ name: u.full_name || this.login(u), username: this.signInId(u), password: this.defaultPassword() });
    void (document.querySelector('.ion-page:not(.ion-page-hidden) ion-content') as HTMLIonContentElement | null)?.scrollToTop(250);
  }

  /** What the user types on the sign-in screen: the username, else their email or mobile. */
  private signInId(u: AdminUser): string {
    return u.username ?? u.email ?? u.phone ?? '';
  }

  async shareLogin(c: LoginDetails): Promise<void> {
    if ((await this.share.share('Your Nexora sign-in details', this.share.loginText(c))) === 'copied') await this.toast.show('Sign-in details copied. Paste them in a chat.', 'success');
  }

  async copyLogin(c: LoginDetails): Promise<void> {
    await navigator.clipboard.writeText(this.share.loginText(c));
    await this.toast.show('Sign-in details copied', 'success');
  }

  async remove(u: AdminUser): Promise<void> {
    this.error.set(null);
    this.notice.set(null);
    this.busy.set(true);
    try {
      await this.call<{ deleted: boolean }>({ action: 'delete_user', user_id: u.id });
      this.users.update((list) => list.filter((x) => x.id !== u.id));
      this.confirming.set(null);
      this.notice.set(`Deleted ${u.full_name || this.login(u)}.`);
    } catch (e) {
      this.fail(e, 'Could not delete the user.');
    } finally {
      this.busy.set(false);
    }
  }

  async showSupport(filter: 'active' | 'all' = this.ticketFilter()): Promise<void> {
    this.tab.set('support');
    this.ticketFilter.set(filter);
    this.error.set(null);
    this.notice.set(null);
    this.loading.set(true);
    try {
      const r = await this.call<{ tickets: TicketRow[] }>({ action: 'list_tickets', status: filter });
      this.tickets.set(r.tickets);
    } catch (e) {
      this.fail(e, 'Could not load support requests.');
    } finally {
      this.loading.set(false);
    }
  }

  statusText(s: string): string {
    return ({ open: 'Open', in_progress: 'In progress', waiting_user: 'Waiting for user', resolved: 'Resolved', closed: 'Closed' } as Record<string, string>)[s] ?? s;
  }

  compose(u: AdminUser | null): void {
    this.tab.set('message');
    this.msgTo.set(u?.id ?? '');
    this.error.set(null);
    this.notice.set(null);
  }

  async send(): Promise<void> {
    this.error.set(null);
    this.notice.set(null);
    const title = this.msgTitle().trim();
    if (!title) return this.error.set('Enter a title.');
    const to = this.msgTo();
    this.busy.set(true);
    try {
      const r = await this.call<{ sent: number }>({ action: 'send_message', user_ids: to ? [to] : [], title, body: this.msgBody().trim() });
      this.msgTitle.set('');
      this.msgBody.set('');
      this.notice.set(`Message sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}.`);
    } catch (e) {
      this.fail(e, 'Could not send the message.');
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
