import { computed, inject, Injectable, signal } from '@angular/core';
import { DataError, DataGateway } from '../../core/data/data-gateway';

export interface AdminUser {
  id: string;
  /** '' for accounts created with a mobile number. */
  email: string;
  phone: string | null;
  /** How the account was created: 'email', 'phone' or 'google'. */
  method: string;
  full_name: string;
  plan: 'free' | 'premium';
  created_at: string;
  last_sign_in_at: string | null;
  last_active: string | null;
  confirmed: boolean;
  email_verified: boolean;
  phone_verified: boolean;
  verified_at: string | null;
  otp_sent: number;
  otp_verified: number;
  otp_failed: number;
  last_otp_at: string | null;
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
    unverified: number;
    phone_users: number;
    email_users: number;
    otp_sent_today: number;
    otp_verified_today: number;
    otp_failed_today: number;
    sign_ins_today: number;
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
  /** Sign-ups, OTP sent / verified / failed, sign-ins and sign-outs, newest first (codes are never stored). */
  auth_events: AdminAuthEvent[];
  events: { at: string; action: string; email: string | null }[];
}

export interface AdminAuthEvent {
  at: string;
  event: 'signup_started' | 'otp_sent' | 'otp_resent' | 'otp_verified' | 'otp_failed' | 'signed_in' | 'sign_in_failed' | 'signed_out';
  channel: 'email' | 'phone' | 'google';
  identifier: string | null;
  detail: string | null;
  ip: string | null;
  user_id: string | null;
  name: string | null;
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
