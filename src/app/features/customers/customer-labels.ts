import { CustomerActivity, CustomerRow } from './customers.service';
import { InviteStatus } from '../../shared/domain/customer-invite';
import { CustomerRole, CustomerStatus } from '../../shared/domain/portal';

export const STATUS: Record<CustomerStatus, { label: string; tone: 'ok' | 'info' | 'warn' | 'bad' }> = {
  active: { label: 'Active', tone: 'ok' }, invited: { label: 'Not activated', tone: 'info' }, suspended: { label: 'Suspended', tone: 'warn' }, deactivated: { label: 'Closed', tone: 'bad' },
};

export const INVITE: Record<InviteStatus, { label: string; tone: 'ok' | 'info' | 'warn' | 'bad' }> = {
  none: { label: 'No link yet', tone: 'warn' }, ready: { label: 'Link not shared', tone: 'warn' }, shared: { label: 'Link shared, not used', tone: 'info' },
  expired: { label: 'Link expired', tone: 'bad' }, replaced: { label: 'Link replaced', tone: 'warn' }, used: { label: 'Link used', tone: 'ok' },
};

export const ROLE_LABEL: Record<CustomerRole, string> = { tenant: 'Tenant', borrower: 'Borrower', chit: 'Chit member' };

export function rolesText(roles: readonly CustomerRole[]): string {
  return (['tenant', 'borrower', 'chit'] as const).filter((r) => roles.includes(r)).map((r) => ROLE_LABEL[r]).join(' + ');
}

export interface CustomerTotals { total: number; active: number; inactive: number; tenants: number; borrowers: number; chit: number; combined: number }

/** A customer with more than one role counts as combined only, so the role numbers add up to the total. */
export function customerTotals(list: readonly Pick<CustomerRow, 'status' | 'roles'>[]): CustomerTotals {
  const n = (f: (c: Pick<CustomerRow, 'status' | 'roles'>) => boolean) => list.filter(f).length;
  const active = n((c) => c.status === 'active');
  const combined = n((c) => c.roles.length > 1);
  return { total: list.length, active, inactive: list.length - active, combined, tenants: n((c) => c.roles.length === 1 && c.roles[0] === 'tenant'), borrowers: n((c) => c.roles.length === 1 && c.roles[0] === 'borrower'), chit: n((c) => c.roles.length === 1 && c.roles[0] === 'chit') };
}

export type CustomerFilter = 'all' | 'active' | 'inactive' | 'tenant' | 'borrower' | 'chit' | 'both';

export function filterCustomers(list: readonly CustomerRow[], q: string, f: CustomerFilter): CustomerRow[] {
  const s = q.trim().toLowerCase();
  const digits = s.replace(/\D/g, '');
  return list.filter((c) =>
    (f === 'all' || (f === 'active' ? c.status === 'active' : f === 'inactive' ? c.status !== 'active' : f === 'both' ? c.roles.length > 1 : c.roles.length === 1 && c.roles[0] === f))
    && (!s || [c.full_name, c.username, c.customer_code, c.email].some((v) => v.toLowerCase().includes(s)) || (digits.length >= 3 && c.mobile.includes(digits))));
}

/** What is really known about a reminder: never "delivered", because no provider tells us that. */
export function noticeStatus(n: CustomerActivity['notices'][number]): string {
  if (!n.saved) return 'Sent, then removed from their notifications';
  if (n.read_at) return 'Read in the app';
  if (n.push_accepted) return `In the app. Handed to Google for ${n.push_accepted} phone${n.push_accepted === 1 ? '' : 's'}; delivery not confirmed`;
  return n.push_sent_at && n.push_accepted === 0 ? 'In the app. No phone notification: none of their phones could be reached' : 'In the app. Not read yet';
}
