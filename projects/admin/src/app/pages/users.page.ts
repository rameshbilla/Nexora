import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ago, fmt } from '../core/format';
import { Paged, UserRow } from '../core/models';
import { Session } from '../core/session';
import { errorText } from '../core/ui';
import { PillComponent } from '../shared/pill';

const PAGE = 25;

@Component({
  selector: 'ax-users',
  imports: [FormsModule, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Users</h1><p>Registered Nexora accounts. Account details only, never financial records.</p></div></div>
      <form class="toolbar" (ngSubmit)="search()" role="search">
        <input type="search" name="q" placeholder="Search name, email, mobile or user id" aria-label="Search users" [(ngModel)]="f.q" maxlength="120" />
        <select name="status" aria-label="Account status" [(ngModel)]="f.status" (change)="search()">
          <option value="">Any status</option><option value="active">Active</option><option value="deactivated">Deactivated</option><option value="blocked">Blocked</option>
        </select>
        <select name="activity" aria-label="Activity" [(ngModel)]="f.activity" (change)="search()">
          <option value="">Any activity</option><option value="active">Used in last 30 days</option><option value="inactive">Inactive 30+ days</option>
        </select>
        <select name="plan" aria-label="Plan" [(ngModel)]="f.plan" (change)="search()">
          <option value="">Any plan</option><option value="free">Free</option><option value="premium">Premium</option>
        </select>
        <select name="method" aria-label="Sign-up method" [(ngModel)]="f.method" (change)="search()">
          <option value="">Any sign-up</option><option value="email">Email</option><option value="phone">Mobile</option><option value="google">Google</option>
        </select>
        <select name="verified" aria-label="Verification" [(ngModel)]="f.verified" (change)="search()">
          <option value="">Verified or not</option><option value="true">Verified</option><option value="false">Not verified</option>
        </select>
        <select name="sort" aria-label="Sort" [(ngModel)]="f.sort" (change)="search()">
          <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="last_active">Last active</option><option value="name">Name</option>
        </select>
        <button class="btn" type="submit">Search</button>
      </form>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }

      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>User</th><th>Status</th><th>Plan</th><th>Signed up</th><th>Last active</th><th>App</th></tr></thead>
          <tbody>
            @for (u of page()?.rows ?? []; track u.id) {
              <tr class="click" tabindex="0" (click)="open(u)" (keydown.enter)="open(u)">
                <td><b>{{ u.full_name || '(no name)' }}</b><span class="cell-sub">{{ u.email || u.phone }}{{ u.verified ? '' : ' · not verified' }}</span></td>
                <td><ax-pill [value]="u.status" /></td>
                <td>{{ u.plan === 'premium' ? 'Premium' : 'Free' }}</td>
                <td>{{ date(u.created_at) }}<span class="cell-sub">{{ method(u.method) }}</span></td>
                <td>{{ ago(u.last_active) }}</td>
                <td class="mono">{{ u.app_version || '—' }}</td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="empty">{{ loading() ? 'Loading…' : 'No users match.' }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      @if (page(); as p) {
        <div class="pager">
          <span>{{ p.total ? offset() + 1 : 0 }}–{{ offset() + p.rows.length }} of {{ n(p.total) }}</span>
          <span>
            <button type="button" class="btn ghost sm" [disabled]="offset() === 0 || loading()" (click)="go(-1)">Previous</button>
            <button type="button" class="btn ghost sm" [disabled]="offset() + PAGE >= p.total || loading()" (click)="go(1)">Next</button>
          </span>
        </div>
      }
    </div>
  `,
})
export class UsersPage implements OnInit {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  protected readonly PAGE = PAGE;
  protected f = { q: '', status: '', activity: '', plan: '', method: '', verified: '', sort: 'newest' };
  protected readonly page = signal<Paged<UserRow> | null>(null);
  protected readonly offset = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly date = fmt.date;
  protected readonly n = fmt.num;
  protected readonly ago = ago;

  ngOnInit(): void {
    void this.load();
  }

  protected method(m: string): string {
    return m === 'phone' ? 'via mobile' : m === 'google' ? 'via Google' : 'via email';
  }

  protected search(): void {
    this.offset.set(0);
    void this.load();
  }

  protected go(dir: number): void {
    this.offset.update((o) => Math.max(0, o + dir * PAGE));
    void this.load();
  }

  protected open(u: UserRow): void {
    void this.router.navigate(['/users', u.id]);
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.page.set(await this.session.call<Paged<UserRow>>('users.list', { ...this.f, q: this.f.q.trim() || undefined, limit: PAGE, offset: this.offset() }));
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.loading.set(false);
    }
  }
}
