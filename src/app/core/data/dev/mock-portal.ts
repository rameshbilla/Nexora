/**
 * DEVELOPMENT-ONLY emulation of the customer portal (migration 0041 and its Edge Functions): the
 * same checks and answers, on the in-memory sample data. Who is asking is taken from the
 * development sign-in, never from the call, as the database does with the session.
 */
import { CustomerActivity, CustomerInput, CustomerRow, DEFAULT_PORTAL_SETTINGS, NewInvite, PortalSettings } from '../../../features/customers/customers.service';
import type { ChitSnapshot, IssuedReceipt, LoanSnapshot, RentSnapshot } from '../../../features/portal/portal-pdf';
import type { BlockedInfo } from '../../auth/account-blocked';
import { addDays, toIsoDate } from '../../../shared/domain/dates';
import { dueTotal, paymentCounts } from '../../../shared/domain/rentals';
import { PortalCustomer, ReceiptKind, ReceiptStatus } from '../../../shared/domain/portal';
import { Row, TableName } from '../../../shared/models/domain';
import { DataError } from '../data-gateway';
import { CHIT_RPCS, MockChits } from './mock-chits';

type Db = { [K in TableName]: Row<K>[] };

/** Development sign-ins of the sample customers: mobile number → username. */
export const DEV_CUSTOMER_LOGINS: Record<string, string> = {
  '+919000000001': 'kiran.tenant',
  '+919876543210': 'ravi.kumar',
  '+919000000003': 'sita.devi',
};

/** Who is signed in to development mode: '' = the owner. Set by DevAuthBackend. */
export const devIdentity: { username: string; blocked: (username: string) => BlockedInfo | null } = { username: '', blocked: () => null };

export const DEV_INVITE_CODE = 'DEMZ2345ABCDEFGH';

type Customer = CustomerRow & { notify: { rent: boolean; loan: boolean; payments: boolean; chit: boolean } };
type Receipt = IssuedReceipt & { status_reason: string };
interface Invite { id: string; customer_id: string; code: string; kind: 'activate' | 'reset'; created_at: string; expires_at: string; used_at: string | null; revoked_at: string | null; shared_at: string | null; shared_via: 'whatsapp' | 'sms' | 'share' | 'copy' | null }

const fail = (code: ConstructorParameters<typeof DataError>[1], message: string): never => { throw new DataError(message, code); };

const RPCS = ['is_portal_owner', 'customers_overview', 'customer_save', 'customer_invite', 'customer_invite_shared', 'customer_activity', 'customer_view', 'portal_settings_save',
  'portal_owner_set', 'portal_owner_ids', 'portal_data', 'portal_set_prefs', 'portal_receipt', 'customer_accept_invite', ...CHIT_RPCS];
const T = { gf: 'rent-t-kiran', ff: 'rent-t-sita' };

/** Sample rentals and loans, so the owner's and the customers' screens have something to show. */
export function seedRentals(db: Db, today = new Date()): void {
  const now = today.toISOString();
  const owned = { user_id: db.lending_records[0].user_id, created_at: now, updated_at: now, deleted_at: null };
  const month = (back: number, d: number) => toIsoDate(new Date(today.getFullYear(), today.getMonth() - back, d));
  const end = (back: number) => toIsoDate(new Date(today.getFullYear(), today.getMonth() - back + 1, 0));
  db.rental_properties.push({ ...owned, id: 'rent-p1', property_name: 'Sai Nilayam', property_code: 'SN', property_type: 'apartment_building', address: '12-4, Kukatpally', city: 'Hyderabad', state: 'Telangana', pin_code: '500072', description: '', status: 'active', archived_at: null });
  const tenant = (id: string, name: string, mobile: string) => db.rental_tenants.push({ ...owned, id, full_name: name, mobile_number: mobile, alternate_mobile: '', email: '', permanent_address: '', occupation: '', id_proof_type: '', id_proof_last4: '', emergency_contact_name: '', emergency_contact_mobile: '', notes: '' });
  tenant(T.gf, 'Kiran Rao', '+919000000001');
  tenant(T.ff, 'Sita Devi', '+919000000003');
  tenant('rent-t-new', 'Lakshmi Prasad', '+919000000004');
  const flat = (key: string, unit: string, floor: number, tid: string, rent: number, paid: number[]) => {
    db.rental_units.push({ ...owned, id: `rent-u-${key}`, property_id: 'rent-p1', unit_code: unit, house_number: '', floor_number: floor, bedrooms: 2, bathrooms: 2, area_sqft: 950, expected_rent: rent, expected_deposit: rent * 2, occupancy_status: 'occupied', available_from: null, notes: '' });
    const ag = `rent-a-${key}`;
    db.rental_agreements.push({ ...owned, id: ag, unit_id: `rent-u-${key}`, status: 'active', monthly_rent: rent, deposit_amount: rent * 2, deposit_received: rent * 2, billing_frequency: 'monthly', billing_cycle_type: 'calendar_month', rent_due_day: 5, month_end_fallback: 'last_day', start_date: month(4, 1), end_date: null, first_billing_date: null, grace_days: 3, late_fee_type: 'none', late_fee_amount: 0, late_fee_percent_bps: 0, proration: 'full_period', responsibility_type: 'joint', ended_on: null, end_reason: '', notes: '' });
    db.rental_agreement_tenants.push({ ...owned, id: `rent-l-${key}`, agreement_id: ag, tenant_id: tid, occupancy_start: month(4, 1), occupancy_end: null, is_primary: true, contact_permission: true, rent_share_amount: null, rent_share_bps: null, notes: '' });
    paid.forEach((amount, i) => {
      const back = 4 - i;
      const due = `rent-d-${key}-${i}`;
      db.rental_rent_dues.push({ ...owned, id: due, agreement_id: ag, period_key: `${ag}:${month(back, 1)}`, period_start: month(back, 1), period_end: end(back), due_date: month(back, 5), rent_amount: rent, late_fee: 0, adjustment: 0, status: 'open', notes: '' });
      const on = month(back, 4 + i) > toIsoDate(today) ? toIsoDate(today) : month(back, 4 + i);
      if (!amount) return;
      const pay = `rent-y-${key}-${i}`;
      db.rental_payments.push({ ...owned, id: pay, created_at: `${on}T10:00:00.000Z`, agreement_id: ag, tenant_id: tid, payment_date: on, amount, payment_mode: i % 2 ? 'cash' : 'upi', entry_type: 'manual', received_by: '', txn_reference: i % 2 ? '' : `4271${i}8830${i}`, bank_name: '', upi_app: '', txn_date: null, payer_name: '', verification: 'verified', verified_at: now, status: 'active', reversed_at: null, reversal_reason: '', notes: '' });
      db.rental_payment_allocations.push({ ...owned, id: `rent-x-${key}-${i}`, payment_id: pay, due_id: due, amount, reversed_at: null });
    });
  };
  flat('gf', 'G1', 0, T.gf, 12_000_00, [12_000_00, 12_000_00, 12_000_00, 7_000_00, 0]);
  flat('ff', 'F2', 1, T.ff, 15_000_00, [15_000_00, 15_000_00, 15_000_00, 15_000_00, 0]);
  const day = (n: number) => toIsoDate(addDays(today, n));
  db.lending_records.push({ ...owned, id: 'rent-loan-sita', kind: 'lent', person_name: 'Sita Devi', mobile: '+919000000003', principal: 1_50_000_00, rate_bps: 150, method: 'simple', frequency: 'monthly', start_date: day(-150), due_date: day(210), schedule: 'monthly_interest', tenure_months: null, notes: '', reminders_on: true, closed_on: null });
  db.lending_payments.push({ ...owned, id: 'rent-lp-1', created_at: `${day(-60)}T10:00:00.000Z`, record_id: 'rent-loan-sita', kind: 'payment', paid_on: day(-60), amount: 26_750_00, principal_part: 20_000_00, interest_part: 6_750_00, method: 'upi', principal_after: 1_30_000_00, interest_pending_after: 0, reference: '512288104467', notes: '' });
}

export class MockPortal {
  private settings: PortalSettings = { ...DEFAULT_PORTAL_SETTINGS, display_name: 'Rahul Sharma', phone: '+919876500000', address: 'Kukatpally, Hyderabad', signature_name: 'Rahul Sharma' };
  private customers: Customer[] = [];
  private invites: Invite[] = [];
  private receipts: Receipt[] = [];
  private changes: { id: string; at: string; action: string; detail: string; by_customer: boolean }[] = [];
  private seq = 0;
  private readonly chits: MockChits;

  constructor(private readonly db: Db) {
    devIdentity.blocked = (u) => this.blocked(u);
    const ravi = db.lending_records.find((r) => r.person_name === 'Ravi Kumar')?.id ?? '';
    const at = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const add = (n: number, name: string, mobile: string, username: string, tenant_id: string | null, loan_ids: string[], active: boolean) =>
      this.customers.push({ id: `cust-${n}`, customer_code: `NX-000${n}`, full_name: name, mobile, email: '', username, roles: [...(loan_ids.length ? ['borrower' as const] : []), ...(tenant_id ? ['tenant' as const] : [])], tenant_id, loan_ids,
        created_account: active, has_login: active, status: active ? 'active' : 'invited', status_reason: '', status_at: at, activated_at: active ? at : null, last_seen_at: active ? new Date(Date.now() - n * 5_400_000).toISOString() : null, last_sign_in_at: active ? at : null, notes: '', created_at: at, invite: null, notify: { rent: true, loan: true, payments: true, chit: true } });
    add(1, 'Kiran Rao', '+919000000001', 'kiran.tenant', T.gf, [], true);
    add(2, 'Ravi Kumar', '+919876543210', 'ravi.kumar', null, [ravi], true);
    add(3, 'Sita Devi', '+919000000003', 'sita.devi', T.ff, ['rent-loan-sita'], true);
    add(4, 'Lakshmi Prasad', '+919000000004', 'lakshmi.prasad', 'rent-t-new', [], false);
    this.invites.push({ id: 'inv-4', customer_id: 'cust-4', code: DEV_INVITE_CODE, kind: 'activate', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), used_at: null, revoked_at: null, shared_at: null, shared_via: null });
    this.chits = new MockChits(() => this.customers, (m, username) => this.save({ full_name: m.full_name, mobile: m.mobile, email: m.email, username, customer_code: '', roles: ['chit'], tenant_id: null, loan_ids: [], notes: '' }));
  }

  handlesRpc(fn: string): boolean {
    return RPCS.includes(fn);
  }

  /** The signed-in customer. A development sign-in that is no customer is the owner. */
  me(): Customer | undefined {
    return this.customers.find((c) => c.username === devIdentity.username && c.status !== 'deactivated');
  }

  selectSettings(): PortalSettings[] {
    return this.me() ? [] : [{ ...this.settings }];
  }

  rpc(fn: string, a: Record<string, unknown>): unknown {
    const me = this.me();
    if (me?.status === 'suspended') fail('unauthorized', 'Your account is suspended.');
    this.checkReceipts();
    if (CHIT_RPCS.includes(fn)) return this.chits.rpc(fn, a, me);
    switch (fn) {
      case 'is_portal_owner': return !me;
      case 'portal_data': return me ? [this.json(me)] : [];
      case 'portal_receipt': return this.receipt(a['p_kind'] as ReceiptKind, String(a['p_payment']), me);
      case 'portal_set_prefs':
        if (me) me.notify = { rent: !!a['p_rent'], loan: !!a['p_loan'], payments: !!a['p_payments'], chit: a['p_chit'] === undefined ? me.notify.chit : !!a['p_chit'] };
        return null;
      case 'customer_accept_invite': return fail('conflict', 'Joining with an existing account needs a server. In development, sign out and activate the code.');
    }
    if (me) fail('unauthorized', 'Only the owner can do this.');
    switch (fn) {
      case 'customers_overview':
        return this.customers.map(({ notify: _n, ...c }) => ({ ...c, invite: this.lastInvite(c.id) })).sort((x, y) => x.full_name.localeCompare(y.full_name));
      case 'customer_save': return this.save(a['p'] as CustomerInput);
      case 'customer_invite': return this.invite(this.need(a['p_customer']));
      case 'customer_invite_shared': {
        const i = this.invites.find((x) => x.id === a['p_invite']);
        if (i) {
          Object.assign(i, { shared_at: new Date().toISOString(), shared_via: a['p_via'] });
          this.log(i.customer_id, 'link shared', `opened with ${a['p_via']}; delivery is not confirmed`);
        }
        return null;
      }
      case 'customer_activity': {
        const c = this.need(a['p_customer']);
        return { logins: c.last_sign_in_at ? [{ at: c.last_sign_in_at, event: 'signed_in' }] : [], changes: this.changes.filter((x) => x.id === c.id).reverse(), notices: [] } satisfies CustomerActivity;
      }
      case 'customer_view': return this.json(this.need(a['p_customer']));
      case 'portal_settings_save':
        this.settings = { ...(a['p'] as PortalSettings) };
        return null;
      case 'portal_owner_ids': return [];
      default: return null;
    }
  }

  /** customer-status and customer-access. */
  invoke(fn: string, b: Record<string, unknown>): unknown {
    if (fn === 'customer-status') {
      if (this.me()) fail('unauthorized', 'Only the owner can do this.');
      const c = this.need(b['customer_id']);
      const status = b['status'] as 'active' | 'suspended' | 'deactivated';
      const reason = String(b['reason'] ?? '').trim();
      if (c.status === 'deactivated') fail('conflict', 'This account is closed for good. Add the customer again to give them a new one.');
      if (status !== 'active' && reason.length < 3) fail('validation', 'Give a reason. The customer sees it when they try to sign in.');
      if (!c.has_login && status !== 'deactivated') fail('conflict', 'The customer has not activated the account yet.');
      Object.assign(c, { status, status_reason: status === 'active' ? '' : reason, status_at: new Date().toISOString() });
      this.log(c.id, status === 'active' ? 'reactivated' : status, reason);
      return { status };
    }
    if (b['action'] === 'forgot') return { ok: true };
    const i = this.invites.find((x) => x.code === b['code'] && !x.used_at && !x.revoked_at && Date.parse(x.expires_at) > Date.now());
    if (!i) throw new DataError('This code is wrong, already used or expired. Ask your owner for a new one.', 'validation');
    const c = this.need(i.customer_id);
    if (b['action'] === 'inspect') return { kind: i.kind, name: c.full_name, username: c.username, owner: this.settings.display_name, expires_at: i.expires_at };
    i.used_at = new Date().toISOString();
    if (i.kind === 'activate') {
      Object.assign(c, { created_account: true, has_login: true, status: 'active', activated_at: i.used_at });
      DEV_CUSTOMER_LOGINS[c.mobile] = c.username;
      this.log(c.id, 'activated', '', true);
    }
    return { username: c.username };
  }

  /** The suspended / closed answer for a sign-in, or null. */
  private blocked(username: string): BlockedInfo | null {
    const c = this.customers.find((x) => x.username === username && (x.status === 'suspended' || x.status === 'deactivated'));
    return c ? { status: c.status as 'suspended' | 'deactivated', reason: c.status_reason, owner: { name: this.settings.display_name, phone: this.settings.phone } } : null;
  }

  private need(id: unknown): Customer {
    return this.customers.find((c) => c.id === id) ?? fail('not_found', 'That customer was not found.');
  }

  private log(id: string, action: string, detail = '', by_customer = false): void {
    this.changes.push({ id, at: new Date().toISOString(), action, detail, by_customer });
  }

  private lastInvite(id: string) {
    const i = this.invites.filter((x) => x.customer_id === id).at(-1);
    if (!i) return null;
    const { code: _c, customer_id: _id, ...rest } = i;
    return rest;
  }

  private save(p: CustomerInput): string {
    const old = p.id ? this.need(p.id) : undefined;
    const others = this.customers.filter((c) => c !== old && c.status !== 'deactivated');
    if (!p.full_name.trim()) fail('validation', 'Enter the customer’s name.');
    if (!/^\+[1-9]\d{7,14}$/.test(p.mobile)) fail('validation', 'Enter a valid mobile number.');
    if (old && this.chits.linked(old.id) && !p.roles.includes('chit')) p = { ...p, roles: [...p.roles, 'chit'] };
    if (!p.roles.length) fail('validation', 'Choose tenant, borrower or chit member.');
    const same = others.find((c) => c.mobile === p.mobile || (p.tenant_id && c.tenant_id === p.tenant_id));
    if (same) fail('conflict', `${same.full_name} already uses this mobile number or tenant record. Edit that customer and add the role there.`);
    if (!old?.has_login && others.some((c) => c.username === p.username)) fail('conflict', `The username "${p.username}" is already taken.`);
    const linked = others.find((c) => c.loan_ids.some((l) => p.loan_ids.includes(l)));
    if (linked) fail('conflict', `One of these loans is already linked to ${linked.full_name}.`);
    const now = new Date().toISOString();
    const fields = { full_name: p.full_name.trim(), mobile: p.mobile, email: p.email.trim().toLowerCase(), roles: [...p.roles].sort(), notes: p.notes.trim(),
      tenant_id: p.roles.includes('tenant') ? p.tenant_id : null, loan_ids: p.roles.includes('borrower') ? p.loan_ids : [],
      customer_code: p.customer_code.trim().toUpperCase() || old?.customer_code || `NX-${String(this.customers.length + 1).padStart(4, '0')}` };
    if (old) {
      Object.assign(old, fields, old.has_login ? {} : { username: p.username });
      this.log(old.id, 'edited');
      return old.id;
    }
    const id = `cust-${this.customers.length + 1}`;
    this.customers.push({ ...fields, id, username: p.username, created_account: false, has_login: false, status: 'invited', status_reason: '', status_at: now, activated_at: null, last_seen_at: null, last_sign_in_at: null, created_at: now, invite: null, notify: { rent: true, loan: true, payments: true, chit: true } });
    this.log(id, 'created', fields.roles.join(' + '));
    return id;
  }

  private invite(c: Customer): NewInvite {
    if (c.status === 'suspended' || c.status === 'deactivated') fail('conflict', 'Activate the account first.');
    const kind = c.has_login ? 'reset' as const : 'activate' as const;
    const abc = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => abc[b & 31]).join('');
    const now = Date.now();
    this.invites.filter((x) => x.customer_id === c.id && !x.used_at && !x.revoked_at).forEach((x) => (x.revoked_at = new Date(now).toISOString()));
    const i: Invite = { id: `inv-${now}`, customer_id: c.id, code, kind, created_at: new Date(now).toISOString(), expires_at: new Date(now + (kind === 'activate' ? 7 : 1) * 86_400_000).toISOString(), used_at: null, revoked_at: null, shared_at: null, shared_via: null };
    this.invites.push(i);
    this.log(c.id, kind === 'activate' ? 'invitation created' : 'reset link created');
    return { id: i.id, code, kind, expires_at: i.expires_at };
  }

  // ------------------------------------------------------------ what a customer sees

  private owner() {
    return { name: this.settings.display_name, phone: this.settings.phone, address: this.settings.address, signature: this.settings.signature_name };
  }

  private paidOn(due: string, before?: Row<'rental_payments'>): number {
    return this.db.rental_payment_allocations.filter((x) => {
      const p = this.db.rental_payments.find((q) => q.id === x.payment_id);
      return x.due_id === due && !x.reversed_at && !x.deleted_at && !!p && !p.deleted_at && paymentCounts(p) && (!before || order(p, before) < 0);
    }).reduce((s, x) => s + x.amount, 0);
  }

  private ownsRent(c: Customer, p: Row<'rental_payments'>): boolean {
    const l = this.db.rental_agreement_tenants.find((x) => x.agreement_id === p.agreement_id && x.tenant_id === c.tenant_id && !x.deleted_at);
    return !!l && c.roles.includes('tenant') && (p.tenant_id === c.tenant_id || (!p.tenant_id && l.is_primary));
  }

  private json(c: Customer): PortalCustomer {
    const db = this.db;
    const links = c.roles.includes('tenant') && c.tenant_id ? db.rental_agreement_tenants.filter((l) => l.tenant_id === c.tenant_id && !l.deleted_at) : [];
    return structuredClone({
      id: c.id, code: c.customer_code, name: c.full_name, mobile: c.mobile, email: c.email, username: c.username, roles: c.roles, status: c.status, prefs: c.notify, owner: this.owner(),
      agreements: links.flatMap((l) => {
        const a = db.rental_agreements.find((x) => x.id === l.agreement_id && x.status !== 'draft' && !x.deleted_at);
        const u = a && db.rental_units.find((x) => x.id === a.unit_id);
        const p = u && db.rental_properties.find((x) => x.id === u.property_id);
        if (!a || !u || !p) return [];
        const { notes: _n, end_reason: _e, user_id: _u, ...agreement } = a;
        return [{
          agreement, property: { name: p.property_name, type: p.property_type, address: [p.address, p.city, p.state, p.pin_code].filter(Boolean).join(', ') },
          unit: { code: u.unit_code, house_number: u.house_number, floor: u.floor_number, bedrooms: u.bedrooms, bathrooms: u.bathrooms, area_sqft: u.area_sqft },
          stay: { from: l.occupancy_start, to: l.occupancy_end, primary: l.is_primary, share_amount: l.rent_share_amount, share_bps: l.rent_share_bps, tenants: db.rental_agreement_tenants.filter((x) => x.agreement_id === a.id && !x.deleted_at && !x.occupancy_end).length },
          revisions: db.rental_rent_revisions.filter((r) => r.agreement_id === a.id && !r.deleted_at),
          dues: db.rental_rent_dues.filter((d) => d.agreement_id === a.id && !d.deleted_at && d.status !== 'cancelled' && d.period_end >= l.occupancy_start && (!l.occupancy_end || d.period_start <= l.occupancy_end)).map((d) => ({ ...d, paid: this.paidOn(d.id) })),
          payments: db.rental_payments.filter((y) => y.agreement_id === a.id && !y.deleted_at && this.ownsRent(c, y)).map((y) => ({ ...y, notes: undefined, remarks: this.settings.show_payment_notes ? y.notes : '',
            allocations: db.rental_payment_allocations.filter((x) => x.payment_id === y.id && !x.reversed_at && !x.deleted_at).map((x) => ({ due_id: x.due_id, amount: x.amount })) })).sort((x, y) => y.payment_date.localeCompare(x.payment_date)),
        }];
      }),
      loans: c.roles.includes('borrower') ? db.lending_records.filter((r) => c.loan_ids.includes(r.id) && r.kind === 'lent' && !r.deleted_at).map((r) => ({
        record: { ...r, notes: undefined },
        rates: db.lending_rate_changes.filter((g) => g.record_id === r.id && !g.deleted_at),
        payments: db.lending_payments.filter((y) => y.record_id === r.id && !y.deleted_at).map((y) => ({ ...y, notes: undefined, reference: y.reference ?? '', remarks: this.settings.show_payment_notes ? y.notes : '' })).sort((x, y) => y.paid_on.localeCompare(x.paid_on)),
      })) : [],
      chits: this.chits.portal(c),
      receipts: this.receipts.filter((r) => this.mayRead(c, r.kind, r.payment_id)).map((r) => ({ id: r.id, kind: r.kind, payment_id: r.payment_id, receipt_no: r.receipt_no, status: r.status, status_reason: r.status_reason, issued_at: r.issued_at, amount: r.snapshot.payment.amount, date: r.snapshot.payment.date })).reverse(),
    }) as PortalCustomer;
  }

  private mayRead(c: Customer, kind: ReceiptKind, payment: string): boolean {
    if (kind === 'chit') return this.chits.ownsPayment(c, payment);
    if (kind === 'rent') return this.db.rental_payments.some((p) => p.id === payment && this.ownsRent(c, p));
    return c.roles.includes('borrower') && this.db.lending_payments.some((p) => p.id === payment && c.loan_ids.includes(p.record_id));
  }

  // ------------------------------------------------------------ receipts

  /** Mirrors the triggers that cancel a receipt when its payment stops counting. */
  private checkReceipts(): void {
    for (const r of this.receipts.filter((x) => x.status === 'valid')) {
      const rent = this.db.rental_payments.find((p) => p.id === r.payment_id && !p.deleted_at);
      const loan = this.db.lending_payments.find((p) => p.id === r.payment_id && !p.deleted_at);
      const chit = this.chits.payment(r.payment_id);
      if (r.kind === 'rent' ? !rent || !paymentCounts(rent) : r.kind === 'chit' ? chit?.status !== 'active' : !loan) Object.assign(r, { status: 'void' satisfies ReceiptStatus, status_reason: rent?.status === 'reversed' || chit?.status === 'reversed' ? 'The payment was reversed' : 'The payment was removed' });
    }
  }

  private receipt(kind: ReceiptKind, payment: string, me: Customer | undefined): Receipt {
    if (me && !this.mayRead(me, kind, payment)) fail('not_found', 'That payment was not found.');
    const snapshot = kind === 'rent' ? this.rentSnapshot(payment) : kind === 'chit' ? this.chits.snapshot(payment, this.owner()) : this.loanSnapshot(payment);
    const facts = (s: RentSnapshot | LoanSnapshot | ChitSnapshot) => JSON.stringify({ ...s, owner: 0, party: 0 });
    const old = this.receipts.find((r) => r.kind === kind && r.payment_id === payment && r.status === 'valid');
    if (old && facts(old.snapshot) === facts(snapshot)) return structuredClone(old);
    if (old) Object.assign(old, { status: 'replaced', status_reason: 'The balances on this receipt changed' });
    const r = { id: `rcpt-${++this.seq}`, kind, payment_id: payment, receipt_no: `NXR-${new Date().getFullYear()}-${String(this.seq).padStart(6, '0')}`, status: 'valid', status_reason: '', issued_at: new Date().toISOString(), snapshot } as Receipt;
    this.receipts.push(r);
    return structuredClone(r);
  }

  private rentSnapshot(id: string): RentSnapshot {
    const db = this.db;
    const p = db.rental_payments.find((x) => x.id === id && !x.deleted_at) ?? fail('not_found', 'That payment was not found.');
    if (!paymentCounts(p)) fail('conflict', 'A receipt is available once the payment is verified.');
    const mine = (due: string) => db.rental_payment_allocations.filter((x) => x.payment_id === id && x.due_id === due && !x.reversed_at && !x.deleted_at).reduce((s, x) => s + x.amount, 0);
    const due = db.rental_rent_dues.filter((d) => d.agreement_id === p.agreement_id && !d.deleted_at && d.status === 'open' && (d.due_date <= p.payment_date || mine(d.id) > 0))
      .map((d) => ({ from: d.period_start, to: d.period_end, rent: dueTotal(d), before: this.paidOn(d.id, p), paid: mine(d.id) })).sort((a, b) => a.from.localeCompare(b.from));
    const left = (d: (typeof due)[number]) => Math.max(0, d.rent - d.before - d.paid);
    const sum = (f: (d: (typeof due)[number]) => number) => due.reduce((s, d) => s + f(d), 0);
    const a = db.rental_agreements.find((x) => x.id === p.agreement_id)!;
    const u = db.rental_units.find((x) => x.id === a.unit_id)!;
    const pr = db.rental_properties.find((x) => x.id === u.property_id)!;
    const primary = db.rental_agreement_tenants.find((l) => l.agreement_id === a.id && l.is_primary && !l.deleted_at)?.tenant_id;
    const t = db.rental_tenants.find((x) => x.id === (p.tenant_id ?? primary));
    const c = t && this.customers.find((x) => x.tenant_id === t.id && x.status !== 'deactivated');
    return {
      owner: this.owner(), party: t ? { name: t.full_name, code: c?.customer_code ?? '', mobile: t.mobile_number } : null,
      property: { name: pr.property_name, unit: [u.unit_code, u.house_number].filter(Boolean).join(' / '), address: [pr.address, pr.city, pr.state, pr.pin_code].filter(Boolean).join(', ') },
      payment: { amount: p.amount, date: p.payment_date, mode: p.payment_mode, reference: p.txn_reference, remarks: this.settings.show_payment_notes ? p.notes : '' },
      periods: due.filter((d) => d.paid > 0).map((d) => ({ from: d.from, to: d.to, rent: d.rent, paid: d.paid, left: left(d) })),
      rent: sum((d) => (d.paid > 0 ? d.rent : 0)), previous_pending: sum((d) => Math.max(0, d.rent - d.before)), remaining: sum(left), advance: p.amount - sum((d) => d.paid),
    };
  }

  private loanSnapshot(id: string): LoanSnapshot {
    const p = this.db.lending_payments.find((x) => x.id === id && x.kind === 'payment' && !x.deleted_at) ?? fail('not_found', 'That payment was not found.');
    const r = this.db.lending_records.find((x) => x.id === p.record_id && x.kind === 'lent') ?? fail('not_found', 'That payment was not found.');
    const c = this.customers.find((x) => x.loan_ids.includes(r.id));
    const upTo = this.db.lending_payments.filter((x) => x.record_id === r.id && !x.deleted_at && (x.paid_on < p.paid_on || (x.paid_on === p.paid_on && x.created_at <= p.created_at)));
    const total = (kind: string, f: (x: Row<'lending_payments'>) => number) => upTo.filter((x) => x.kind === kind).reduce((s, x) => s + f(x), 0);
    return {
      owner: this.owner(), party: { name: c?.full_name ?? r.person_name, code: c?.customer_code ?? '', mobile: c?.mobile ?? r.mobile ?? '' },
      loan: { id: r.id.slice(0, 8).toUpperCase(), principal: r.principal, rate_bps: r.rate_bps, method: r.method, frequency: r.frequency, start_date: r.start_date },
      payment: { amount: p.amount, date: p.paid_on, mode: p.method, reference: p.reference ?? '', principal: p.principal_part, interest: p.interest_part, remarks: this.settings.show_payment_notes ? p.notes : '' },
      principal_after: r.method === 'compound' ? p.principal_after : Math.max(0, r.principal + total('disbursement', (x) => x.amount) - total('payment', (x) => x.principal_part)), interest_after: p.interest_pending_after,
    };
  }
}

function order(a: Row<'rental_payments'>, b: Row<'rental_payments'>): number {
  return `${a.payment_date}|${a.created_at}|${a.id}`.localeCompare(`${b.payment_date}|${b.created_at}|${b.id}`);
}
