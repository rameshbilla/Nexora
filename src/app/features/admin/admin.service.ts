import { computed, inject, Injectable, signal } from '@angular/core';
import { DataError, DataGateway } from '../../core/data/data-gateway';

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  plan: 'free' | 'premium';
  created_at: string;
  last_sign_in_at: string | null;
  last_active: string | null;
  confirmed: boolean;
  transactions: number;
  messages: number;
  sms: number;
  emails: number;
  bills: number;
  accounts: number;
  documents: number;
  devices: number;
  mailboxes: string[];
  consents: string[];
}

export interface AdminOverview {
  generated_at: string;
  totals: {
    users: number;
    confirmed: number;
    premium: number;
    new_today: number;
    new_7d: number;
    new_30d: number;
    active_1d: number;
    active_7d: number;
    active_30d: number;
    transactions: number;
    messages: number;
    bills: number;
    documents: number;
    mailboxes: number;
    devices: number;
  };
  signups: { day: string; count: number }[];
  users: AdminUser[];
  events: { at: string; action: string; email: string | null }[];
}

const TOKEN_KEY = 'nx.admin.session';

/**
 * Admin console session. The username and password are checked by the `admin` Edge Function
 * against server secrets; the app never holds them. The signed session token (2 hours) is kept
 * for this app session only.
 */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly gateway = inject(DataGateway);
  private readonly session = signal<{ token: string; expires_at: string } | null>(readSession());
  readonly overview = signal<AdminOverview | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly signedIn = computed(() => {
    const s = this.session();
    return !!s && new Date(s.expires_at).getTime() > Date.now();
  });

  async login(username: string, password: string): Promise<void> {
    const s = await this.gateway.invoke<{ token: string; expires_at: string }>('admin', { action: 'login', username: username.trim(), password });
    this.session.set(s);
    writeSession(s);
  }

  async refresh(): Promise<void> {
    const s = this.session();
    if (!s) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      this.overview.set(await this.gateway.invoke<AdminOverview>('admin', { action: 'overview', token: s.token }));
    } catch (e) {
      if (e instanceof DataError && e.code === 'unauthorized') this.logout();
      this.error.set(e instanceof DataError ? e.message : 'Could not load the admin overview.');
    } finally {
      this.loading.set(false);
    }
  }

  logout(): void {
    this.session.set(null);
    this.overview.set(null);
    writeSession(null);
  }
}

function readSession(): { token: string; expires_at: string } | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as { token: string; expires_at: string }) : null;
  } catch {
    return null;
  }
}

function writeSession(s: { token: string; expires_at: string } | null): void {
  try {
    if (s) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: session lasts until the page reloads */
  }
}
