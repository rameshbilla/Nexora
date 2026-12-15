import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AdminApi, ApiError } from './api';
import { AdminMe } from './models';
import { Permission } from './permissions';

const TOKEN_KEY = 'nx.admin.console';

interface Stored {
  token: string;
  expires_at: string;
  idle_minutes: number;
}

/**
 * The signed-in admin. The session token lives in sessionStorage (gone when the tab closes)
 * and is sent as the x-admin-token header. The server enforces idle and absolute expiry; this
 * service mirrors the idle timer so an unattended screen signs itself out.
 */
@Injectable({ providedIn: 'root' })
export class Session {
  private readonly api = inject(AdminApi);
  private readonly router = inject(Router);
  private stored: Stored | null = read();
  private lastActivity = Date.now();
  private timer: ReturnType<typeof setInterval> | null = null;

  readonly admin = signal<AdminMe | null>(null);
  readonly signedOutReason = signal<string | null>(null);
  readonly permissions = computed(() => new Set(this.admin()?.permissions ?? []));

  constructor() {
    const bump = () => (this.lastActivity = Date.now());
    for (const ev of ['pointerdown', 'keydown', 'scroll', 'visibilitychange']) addEventListener(ev, bump, { passive: true });
    inject(DestroyRef).onDestroy(() => this.stopTimer());
  }

  can(p: Permission): boolean {
    return this.permissions().has(p);
  }

  /** Calls an admin-api action with the current session. A 401 signs the console out. */
  async call<T>(action: string, data: unknown = {}): Promise<T> {
    try {
      return await this.api.call<T>(action, data, this.stored?.token ?? null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && this.stored) this.end(e.message);
      throw e;
    }
  }

  /** On start-up: resume a session from this tab, if it is still valid on the server. */
  async restore(): Promise<void> {
    if (!this.stored) return;
    if (new Date(this.stored.expires_at).getTime() <= Date.now()) return this.clear();
    try {
      const me = await this.api.call<{ admin: AdminMe; session: { idle_minutes: number } }>('auth.me', {}, this.stored.token);
      this.stored.idle_minutes = me.session.idle_minutes;
      this.admin.set(me.admin);
      this.startTimer();
    } catch {
      this.clear();
    }
  }

  async login(email: string, password: string): Promise<string> {
    const r = await this.api.call<{ challenge: string }>('auth.login', { email, password }, null);
    return r.challenge;
  }

  async verify(challenge: string, code: string): Promise<void> {
    const r = await this.api.call<{ token: string; expires_at: string; idle_minutes: number; admin: AdminMe }>('auth.verify', { challenge, code }, null);
    this.stored = { token: r.token, expires_at: r.expires_at, idle_minutes: r.idle_minutes };
    write(this.stored);
    this.signedOutReason.set(null);
    this.lastActivity = Date.now();
    this.admin.set(r.admin);
    this.startTimer();
  }

  async logout(): Promise<void> {
    try {
      if (this.stored) await this.api.call('auth.logout', {}, this.stored.token);
    } catch {
      /* the session ends locally either way */
    }
    this.end(null);
  }

  private end(reason: string | null): void {
    this.clear();
    this.signedOutReason.set(reason);
    void this.router.navigateByUrl('/login');
  }

  private clear(): void {
    this.stored = null;
    write(null);
    this.admin.set(null);
    this.stopTimer();
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = setInterval(() => {
      if (!this.stored) return;
      const idle = Date.now() - this.lastActivity > this.stored.idle_minutes * 60_000;
      const expired = new Date(this.stored.expires_at).getTime() <= Date.now();
      if (idle || expired) void this.logout().then(() => this.signedOutReason.set(idle ? 'You were signed out after a period of inactivity.' : 'Your session ended. Please sign in again.'));
    }, 15_000);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

function read(): Stored | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function write(s: Stored | null): void {
  try {
    if (s) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: the session lasts until reload */
  }
}
