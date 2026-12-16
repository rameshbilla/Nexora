import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

interface RequestUser {
  id: string;
  username: string | null;
  email: string | null;
  full_name: string;
  must_change_password: boolean;
  last_sign_in_at: string | null;
}

const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * Opened from the super admin's notification bell: a user's "forgot password" request with the
 * button that resets their password to the default.
 */
@Component({
  selector: 'nx-password-request',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Password reset request" fallback="/notifications" />
      <main class="nx-page wrap">
        @if (note(); as n) {
          <section class="nx-card msg">
            <span class="lbl">{{ n.title }}</span>
            <p>{{ n.body }}</p>
            <span class="nx-muted when">Sent {{ fmt(n.sent_at) }}</span>
          </section>
        }

        @if (error()) {
          <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div>
        }

        @if (loading()) {
          <p class="nx-muted">Loading…</p>
        } @else if (target(); as u) {
          <section class="nx-card who">
            <div><span>Name</span><b>{{ u.full_name || '—' }}</b></div>
            <div><span>Username</span><b>{{ u.username ? '@' + u.username : u.email }}</b></div>
            <div><span>Last sign-in</span><b>{{ u.last_sign_in_at ? fmt(u.last_sign_in_at) : 'Never' }}</b></div>
          </section>

          @if (done()) {
            <div class="nx-banner ok" role="status">
              <ion-icon name="checkmark-circle"></ion-icon>
              <span>Done. The password of {{ u.full_name || '@' + u.username }} is now <b>{{ defaultPassword() }}</b>. Tell them to sign in with it; they will be asked to choose a new password.</span>
            </div>
            <a class="nx-btn outline" routerLink="/admin">Open User management</a>
          } @else if (confirm()) {
            <div class="nx-card confirm" role="alertdialog">
              <p>Reset the password of {{ u.full_name || '@' + u.username }} to {{ defaultPassword() }}?</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger" type="button" (click)="reset(u)" [disabled]="busy()">{{ busy() ? 'Resetting…' : 'Reset' }}</button>
                <button class="nx-btn outline" type="button" (click)="confirm.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="nx-btn" type="button" (click)="confirm.set(true)"><ion-icon name="key-outline"></ion-icon> Reset password</button>
          }
        } @else if (!error()) {
          <p class="nx-muted">This user no longer exists.</p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .wrap { display: flex; flex-direction: column; gap: 14px; }
    .msg { display: grid; gap: 8px; }
    .msg .lbl { font-weight: 700; }
    .msg p { margin: 0; line-height: 1.45; }
    .when { font-size: 12px; }
    .who { display: grid; gap: 10px; }
    .who div { display: flex; justify-content: space-between; gap: 12px; }
    .who span { color: var(--nx-muted); font-size: 13px; }
    .confirm p { margin: 0 0 12px; }
    .nx-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
  `,
})
export class PasswordRequestPage implements OnInit {
  private readonly api = inject(DataGateway);
  private readonly store = inject(DataStore);
  /** Route param: the user who asked (the notification links to /admin/password-request/<user id>). */
  readonly id = input.required<string>();

  /** This user's requests in the admin's inbox, newest first; the newest is shown. */
  private readonly requests = computed(() =>
    this.store.notifications
      .items()
      .filter((n) => n.link === `/admin/password-request/${this.id()}`)
      .sort((a, b) => b.sent_at.localeCompare(a.sent_at)),
  );
  /** Kept after the request is cleared from the inbox, so the page still shows what was asked. */
  readonly note = signal<{ title: string; body: string; sent_at: string } | null>(null);
  readonly target = signal<RequestUser | null>(null);
  readonly defaultPassword = signal('123456');
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly confirm = signal(false);
  readonly done = signal(false);
  readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    await this.store.notifications.load().catch(() => undefined);
    const latest = this.requests()[0];
    if (latest) this.note.set({ title: latest.title, body: latest.body, sent_at: latest.sent_at });
    const now = new Date().toISOString();
    for (const n of this.requests()) if (!n.read_at) await this.store.notifications.patch(n.id, { read_at: now }).catch(() => undefined);
    try {
      const r = await this.api.invoke<{ users: RequestUser[]; default_password: string }>('user-admin', { action: 'list_users' });
      this.defaultPassword.set(r.default_password);
      this.target.set(r.users.find((u) => u.id === this.id()) ?? null);
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not load the user.');
    } finally {
      this.loading.set(false);
    }
  }

  async reset(u: RequestUser): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await this.api.invoke<{ default_password: string }>('user-admin', { action: 'reset_password', user_id: u.id });
      this.defaultPassword.set(r.default_password);
      this.done.set(true);
      this.confirm.set(false);
      // Handled: remove this user's request(s) from the notification bell.
      for (const n of this.requests()) await this.store.notifications.remove(n.id).catch(() => undefined);
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not reset the password.');
    } finally {
      this.busy.set(false);
    }
  }

  fmt(iso: string): string {
    return when.format(new Date(iso));
  }
}
