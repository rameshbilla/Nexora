import { computed, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway, isQueued } from '../../core/data/data-gateway';
import { CustomerRole, CustomerStatus, PortalCustomer } from '../../shared/domain/portal';
import { InviteState } from '../../shared/domain/customer-invite';

export interface CustomerRow {
  id: string;
  customer_code: string;
  full_name: string;
  mobile: string;
  email: string;
  username: string;
  roles: CustomerRole[];
  tenant_id: string | null;
  loan_ids: string[];
  created_account: boolean;
  has_login: boolean;
  status: CustomerStatus;
  status_reason: string;
  status_at: string;
  activated_at: string | null;
  last_seen_at: string | null;
  last_sign_in_at: string | null;
  notes: string;
  created_at: string;
  invite: InviteState | null;
}

export interface CustomerInput {
  id?: string;
  full_name: string;
  mobile: string;
  email: string;
  username: string;
  customer_code: string;
  roles: CustomerRole[];
  tenant_id: string | null;
  loan_ids: string[];
  notes: string;
}

export interface NewInvite { id: string; code: string; kind: 'activate' | 'reset'; expires_at: string }

export interface CustomerActivity {
  logins: { at: string; event: string }[];
  changes: { at: string; action: string; detail: string; by_customer: boolean }[];
  notices: { at: string; kind: string; title: string; saved: boolean; read_at: string | null; push_sent_at: string | null; push_accepted: number | null }[];
}

export interface PortalSettings {
  display_name: string;
  phone: string;
  address: string;
  signature_name: string;
  show_payment_notes: boolean;
  reminders_on: boolean;
  days_before: number[];
  on_due_day: boolean;
  overdue_every: number;
  send_hour: number;
}

export const DEFAULT_PORTAL_SETTINGS: PortalSettings = {
  display_name: '', phone: '', address: '', signature_name: '', show_payment_notes: false, reminders_on: true, days_before: [3], on_due_day: true, overdue_every: 3, send_hour: 9,
};

/** Owner side: the customers' accounts. The server checks on every call that the caller is an owner. */
@Injectable({ providedIn: 'root' })
export class CustomersService {
  private readonly gw = inject(DataGateway);
  private readonly auth = inject(AuthService);
  private readonly ownerState = signal<{ user: string; owner: boolean } | null>(null);
  private readonly rows = signal<{ user: string; list: CustomerRow[] } | null>(null);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Shows the owner's menu entries. False until the server has said so. */
  readonly isOwner = computed(() => this.ownerState()?.user === this.auth.userId() && this.ownerState()!.owner);
  readonly customers = computed(() => (this.rows()?.user === this.auth.userId() ? this.rows()!.list : []));

  async checkOwner(): Promise<boolean> {
    const user = this.auth.userId();
    if (!user) return false;
    if (this.ownerState()?.user !== user) {
      try {
        this.ownerState.set({ user, owner: (await this.gw.rpc<boolean>('is_portal_owner')) === true });
      } catch {
        return false; // offline, or the server does not have customers yet: asked again next time
      }
    }
    return this.isOwner();
  }

  async load(): Promise<void> {
    const user = this.auth.userId();
    if (!user) return;
    this.loading.set(true);
    try {
      const r = await this.gw.rpc<CustomerRow[]>('customers_overview');
      this.rows.set({ user, list: isQueued(r) ? [] : r });
      this.error.set(null);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load your customers.');
    } finally {
      this.loading.set(false);
    }
  }

  byId(id: string): CustomerRow | undefined {
    return this.customers().find((c) => c.id === id);
  }

  async save(input: CustomerInput): Promise<string> {
    const id = (await this.gw.rpc<string>('customer_save', { p: input })) as string;
    await this.load();
    return id;
  }

  async invite(id: string): Promise<NewInvite> {
    const r = (await this.gw.rpc<NewInvite>('customer_invite', { p_customer: id })) as NewInvite;
    await this.load();
    return r;
  }

  async markShared(inviteId: string, via: 'whatsapp' | 'sms' | 'share' | 'copy'): Promise<void> {
    await this.gw.rpc('customer_invite_shared', { p_invite: inviteId, p_via: via }).catch(() => undefined);
    await this.load();
  }

  async setStatus(id: string, status: 'active' | 'suspended' | 'deactivated', reason: string): Promise<void> {
    try {
      await this.gw.invoke('customer-status', { customer_id: id, status, reason });
    } finally {
      await this.load();
    }
  }

  view(id: string): Promise<PortalCustomer> {
    return this.gw.rpc<PortalCustomer>('customer_view', { p_customer: id }) as Promise<PortalCustomer>;
  }

  activity(id: string): Promise<CustomerActivity> {
    return this.gw.rpc<CustomerActivity>('customer_activity', { p_customer: id }) as Promise<CustomerActivity>;
  }

  async settings(): Promise<PortalSettings> {
    const [row] = await this.gw.select<PortalSettings>('portal_settings', { limit: 1 });
    return row ?? { ...DEFAULT_PORTAL_SETTINGS, display_name: this.auth.profile()?.full_name ?? '' };
  }

  async saveSettings(s: PortalSettings): Promise<void> {
    await this.gw.rpc('portal_settings_save', { p: s });
  }
}
