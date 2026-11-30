/**
 * DEVELOPMENT-ONLY in-memory emulation of the Trip Expenses tables and Postgres functions
 * (supabase/migrations/20261201000010_trips.sql). It applies the same rules: idempotency keys,
 * version checks, payers/shares that must add up, receiver-confirmed settlements, soft
 * removal of members with history. The demo trip is built from real records with the same
 * engine the app uses; no balance is hard-coded.
 */
import { computeBalances } from '../../../shared/domain/trip/balances';
import { buildExpense } from '../../../shared/domain/trip/expense-builder';
import { convert } from '../../../shared/domain/trip/money';
import {
  Trip,
  TripActivity,
  TripBudget,
  TripExpense,
  TripExpensePayer,
  TripExpenseSplit,
  TripInvitation,
  TripMember,
  TripReceipt,
  TripSettlement,
  TripSettlementEvent,
} from '../../../shared/models/trips';
import { DataError } from '../data-gateway';

type Row = Record<string, unknown> & { id: string };

interface Db {
  trips: Trip[];
  trip_members: TripMember[];
  trip_invitations: TripInvitation[];
  trip_expenses: Omit<TripExpense, 'payers' | 'splits'>[];
  trip_expense_payers: TripExpensePayer[];
  trip_expense_splits: TripExpenseSplit[];
  trip_settlements: TripSettlement[];
  trip_settlement_events: TripSettlementEvent[];
  trip_receipts: TripReceipt[];
  trip_activity_logs: TripActivity[];
  trip_budgets: TripBudget[];
}

const fail = (code: 'unauthorized' | 'not_found' | 'conflict' | 'validation', message: string): never => {
  throw new DataError(message, code);
};

export class MockTrips {
  private readonly db: Db = {
    trips: [],
    trip_members: [],
    trip_invitations: [],
    trip_expenses: [],
    trip_expense_payers: [],
    trip_expense_splits: [],
    trip_settlements: [],
    trip_settlement_events: [],
    trip_receipts: [],
    trip_activity_logs: [],
    trip_budgets: [],
  };
  private readonly idem = new Map<string, unknown>();
  private logSeq = 0;

  constructor(
    private readonly me: string,
    private readonly myName: string,
  ) {
    this.seed();
  }

  handles(table: string): boolean {
    return table in this.db;
  }

  // ---- table access -----------------------------------------------------------------------

  select<T>(table: string, eq: Record<string, unknown> = {}, excludeDeleted = false, orderBy?: string, ascending = false): T[] {
    let rows = (this.db[table as keyof Db] as unknown as Row[]).filter((r) => this.visible(table, r));
    if (excludeDeleted) rows = rows.filter((r) => !r['deleted_at']);
    for (const [k, v] of Object.entries(eq)) rows = rows.filter((r) => r[k] === v);
    if (table === 'trip_expenses') rows = rows.map((r) => ({ ...r, payers: this.db.trip_expense_payers.filter((p) => p.expense_id === r.id), splits: this.db.trip_expense_splits.filter((s) => s.expense_id === r.id) }));
    if (table === 'trip_settlements') rows = rows.map((r) => ({ ...r, events: this.db.trip_settlement_events.filter((e) => e.settlement_id === r.id) }));
    if (orderBy) rows = [...rows].sort((a, b) => ((a[orderBy] as string) > (b[orderBy] as string) ? 1 : -1) * (ascending ? 1 : -1));
    return structuredClone(rows) as T[];
  }

  insert<T>(table: string, row: Record<string, unknown>): T {
    const now = new Date().toISOString();
    if (table === 'trips') {
      const t = { id: crypto.randomUUID(), description: '', destination: '', cover_path: null, base_currency: 'INR', budget: null, status: 'upcoming', updated_by: null, version: 1, deleted_at: null, ...row, created_by: this.me, created_at: now, updated_at: now } as Trip;
      this.db.trips.push(t);
      this.addMember(t.id, { user_id: this.me, display_name: this.myName, role: 'admin', status: 'active' });
      this.log(t.id, 'trip_created', 'trip', t.id, t.name, null, t);
      return structuredClone(t) as T;
    }
    if (table === 'trip_budgets') {
      this.role(String(row['trip_id']), 'admin');
      const b = { id: crypto.randomUUID(), created_at: now, updated_at: now, ...row } as TripBudget;
      if (this.db.trip_budgets.some((x) => x.trip_id === b.trip_id && x.category === b.category)) fail('conflict', 'A budget for this category already exists.');
      this.db.trip_budgets.push(b);
      return structuredClone(b) as T;
    }
    if (table === 'trip_receipts') {
      const r = { id: crypto.randomUUID(), created_by: this.me, created_at: now, ...row } as TripReceipt;
      this.db.trip_receipts.push(r);
      return structuredClone(r) as T;
    }
    return fail('unauthorized', 'Not allowed.');
  }

  update<T>(table: string, id: string, patch: Record<string, unknown>): T {
    if (table === 'trips') {
      const t = this.db.trips.find((x) => x.id === id) ?? fail('not_found', 'Trip not found.');
      this.role(id, 'admin', true);
      if (t.status === 'archived' && (patch['status'] ?? 'archived') === 'archived' && !('deleted_at' in patch)) fail('conflict', 'This trip is archived. Restore it to make changes.');
      if (patch['base_currency'] && patch['base_currency'] !== t.base_currency && this.db.trip_expenses.some((e) => e.trip_id === id)) fail('conflict', 'The trip currency cannot change after expenses are added.');
      const before = structuredClone(t);
      Object.assign(t, patch, { version: t.version + 1, updated_by: this.me, updated_at: new Date().toISOString() });
      this.log(id, t.deleted_at && !before.deleted_at ? 'trip_deleted' : t.status === 'archived' && before.status !== 'archived' ? 'trip_archived' : before.status === 'archived' && t.status !== 'archived' ? 'trip_restored' : 'trip_updated', 'trip', id, t.name, before, t);
      return structuredClone(t) as T;
    }
    if (table === 'trip_budgets') {
      const b = this.db.trip_budgets.find((x) => x.id === id) ?? fail('not_found', 'Budget not found.');
      this.role(b.trip_id, 'admin');
      Object.assign(b, patch);
      return structuredClone(b) as T;
    }
    if (table === 'trip_receipts') {
      const r = this.db.trip_receipts.find((x) => x.id === id) ?? fail('not_found', 'Receipt not found.');
      Object.assign(r, patch);
      return structuredClone(r) as T;
    }
    return fail('unauthorized', 'Not allowed.');
  }

  remove(table: string, id: string): void {
    if (table !== 'trip_budgets') fail('unauthorized', 'Not allowed.');
    const b = this.db.trip_budgets.find((x) => x.id === id);
    if (b) this.role(b.trip_id, 'admin');
    this.db.trip_budgets = this.db.trip_budgets.filter((x) => x.id !== id);
  }

  // ---- functions ----------------------------------------------------------------------------

  rpc<T>(fn: string, a: Record<string, unknown>): T {
    switch (fn) {
      case 'trip_save_member':
        return this.saveMember(a['p'] as Record<string, unknown>) as T;
      case 'trip_remove_member':
        return this.removeMember(String(a['p_member'])) as T;
      case 'trip_my_invitations':
        return [] as T;
      case 'trip_respond_invitation':
        return fail('not_found', 'This invitation is no longer available.');
      case 'trip_save_expense':
        return this.saveExpense(a['p'] as Record<string, unknown>) as T;
      case 'trip_delete_expense':
        return this.deleteExpense(String(a['p_id']), a['p_base_version'] as number | null, String(a['p_key'])) as T;
      case 'trip_record_settlement':
        return this.recordSettlement(a['p'] as Record<string, unknown>) as T;
      case 'trip_set_settlement_status':
        return this.setSettlementStatus(String(a['p_id']), String(a['p_status']), String(a['p_note'] ?? '')) as T;
      case 'trip_balances': {
        const trip = String(a['p_trip']);
        const sheet = computeBalances(
          this.db.trip_members.filter((m) => m.trip_id === trip).map((m) => m.id),
          this.select<TripExpense>('trip_expenses', { trip_id: trip }),
          this.db.trip_settlements.filter((s) => s.trip_id === trip),
        );
        return sheet.members.map((m) => ({ member_id: m.memberId, paid: m.paid, share: m.share, settled_out: m.settledOut, settled_in: m.settledIn, net: m.net })) as T;
      }
      default:
        return fail('not_found', `Unknown function ${fn}.`);
    }
  }

  // ---- internals ---------------------------------------------------------------------------

  private visible(table: string, r: Row): boolean {
    const tripId = (table === 'trips' ? r.id : r['trip_id']) as string | undefined;
    if (tripId) return this.isMember(tripId);
    if (table === 'trip_expense_payers' || table === 'trip_expense_splits') return this.isMember(this.db.trip_expenses.find((e) => e.id === r['expense_id'])?.trip_id ?? '');
    if (table === 'trip_settlement_events') return this.isMember(this.db.trip_settlements.find((s) => s.id === r['settlement_id'])?.trip_id ?? '');
    return false;
  }

  private isMember(trip: string): boolean {
    return this.db.trip_members.some((m) => m.trip_id === trip && m.user_id === this.me && m.status === 'active');
  }

  private role(trip: string, min: 'admin' | 'member' | 'guest', allowArchived = false): string {
    const t = this.db.trips.find((x) => x.id === trip && !x.deleted_at) ?? fail('not_found', 'This trip no longer exists.');
    const m = this.db.trip_members.find((x) => x.trip_id === trip && x.user_id === this.me && x.status === 'active') ?? fail('unauthorized', 'You are not a member of this trip.');
    if (min === 'admin' && m.role !== 'admin') fail('unauthorized', 'Only a trip admin can do this.');
    if (min === 'member' && m.role === 'guest') fail('unauthorized', 'Guests cannot change trip records.');
    if (t.status === 'archived' && !allowArchived) fail('conflict', 'This trip is archived. Restore it to make changes.');
    return m.role;
  }

  private actorName(trip: string): string {
    return this.db.trip_members.find((m) => m.trip_id === trip && m.user_id === this.me)?.display_name ?? this.myName;
  }

  private log(trip: string, action: string, entity: TripActivity['entity_type'], entityId: string | null, summary: string, before: unknown, after: unknown, at?: string) {
    this.db.trip_activity_logs.push({
      id: ++this.logSeq,
      trip_id: trip,
      actor_id: this.me,
      actor_name: this.actorName(trip),
      action,
      entity_type: entity,
      entity_id: entityId,
      summary,
      before: before ? (structuredClone(before) as Record<string, unknown>) : null,
      after: after ? (structuredClone(after) as Record<string, unknown>) : null,
      created_at: at ?? new Date().toISOString(),
    });
  }

  private addMember(trip: string, p: Partial<TripMember>): TripMember {
    const now = new Date().toISOString();
    const m: TripMember = {
      id: crypto.randomUUID(),
      trip_id: trip,
      user_id: null,
      display_name: 'Member',
      phone: null,
      email: null,
      avatar_path: null,
      role: 'member',
      status: 'active',
      sort_order: this.db.trip_members.filter((x) => x.trip_id === trip).length,
      joined_at: now,
      removed_at: null,
      created_by: this.me,
      created_at: now,
      updated_at: now,
      ...p,
    };
    this.db.trip_members.push(m);
    return m;
  }

  private saveMember(p: Record<string, unknown>) {
    const trip = String(p['trip_id']);
    this.role(trip, 'admin');
    const name = String(p['display_name'] ?? '').trim();
    if (!name) fail('validation', 'Enter a name.');
    const invite = !!p['invite'];
    const email = (String(p['email'] ?? '').trim().toLowerCase() || null) as string | null;
    if (invite && !email) fail('validation', 'An email address is needed to invite someone.');
    const role = (p['role'] as TripMember['role']) ?? 'member';
    if (p['id']) {
      const m = this.db.trip_members.find((x) => x.id === p['id'] && x.trip_id === trip) ?? fail('not_found', 'Member not found.');
      if (m.role === 'admin' && role !== 'admin' && this.db.trip_members.filter((x) => x.trip_id === trip && x.role === 'admin' && x.status === 'active').length === 1) fail('conflict', 'A trip needs at least one admin.');
      const before = structuredClone(m);
      Object.assign(m, { display_name: name, email: email ?? m.email, phone: (p['phone'] as string) || null, role, updated_at: new Date().toISOString() });
      this.log(trip, 'member_updated', 'member', m.id, name, before, m);
      return structuredClone(m);
    }
    const m = this.addMember(trip, { display_name: name, email, phone: (p['phone'] as string) || null, role: invite ? role : role === 'admin' ? 'member' : role, status: invite ? 'invited' : 'active', joined_at: invite ? null : new Date().toISOString() });
    if (invite) {
      const now = new Date().toISOString();
      this.db.trip_invitations.push({ id: crypto.randomUUID(), trip_id: trip, member_id: m.id, email, phone: m.phone, status: 'pending', expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), invited_by: this.me, created_at: now, updated_at: now });
    }
    this.log(trip, invite ? 'member_invited' : 'member_added', 'member', m.id, name, null, m);
    return structuredClone(m);
  }

  private removeMember(id: string) {
    const m = this.db.trip_members.find((x) => x.id === id) ?? fail('not_found', 'Member not found.');
    this.role(m.trip_id, m.user_id === this.me ? 'guest' : 'admin');
    if (m.role === 'admin' && this.db.trip_members.filter((x) => x.trip_id === m.trip_id && x.role === 'admin' && x.status === 'active').length === 1) fail('conflict', 'Make someone else an admin before removing the only admin.');
    const history =
      this.db.trip_expense_payers.some((x) => x.member_id === id) || this.db.trip_expense_splits.some((x) => x.member_id === id) || this.db.trip_settlements.some((s) => s.from_member_id === id || s.to_member_id === id);
    this.log(m.trip_id, 'member_removed', 'member', id, m.display_name, m, null);
    if (history) {
      Object.assign(m, { status: 'removed', removed_at: new Date().toISOString() });
      return { id, removed: 'soft' };
    }
    this.db.trip_members = this.db.trip_members.filter((x) => x.id !== id);
    return { id, removed: 'deleted' };
  }

  private saveExpense(p: Record<string, unknown>, at?: string) {
    const key = String(p['idempotency_key'] ?? '') || fail('validation', 'Missing request key.');
    if (this.idem.has(key)) return { ...(this.idem.get(key) as object), replayed: true };
    const trip = String(p['trip_id']);
    const role = this.role(trip, 'member');
    const t = this.db.trips.find((x) => x.id === trip)!;
    const payers = (p['payers'] as Array<Record<string, unknown>>) ?? [];
    const splits = (p['splits'] as Array<Record<string, unknown>>) ?? [];
    if (!payers.length) fail('validation', 'Choose who paid.');
    if (!splits.length) fail('validation', 'Choose at least one person to share this expense.');
    const amount = Number(p['amount']);
    const amountBase = Number(p['amount_base']);
    const currency = String(p['currency']).toUpperCase();
    const rate = String(p['fx_rate'] ?? '1');
    if (amountBase !== convert(amount, rate, currency, t.base_currency)) fail('validation', 'The converted amount does not match the exchange rate.');
    if (payers.reduce((s, x) => s + Number(x['amount']), 0) !== amount) fail('validation', 'Payments must add up to the expense amount.');
    if (payers.reduce((s, x) => s + Number(x['amount_base']), 0) !== amountBase) fail('validation', 'Converted payments must add up to the converted amount.');
    if (splits.reduce((s, x) => s + Number(x['share_base']), 0) !== amountBase) fail('validation', 'Shares must add up to the expense amount.');
    const memberOk = (id: unknown) => this.db.trip_members.some((m) => m.id === id && m.trip_id === trip && m.status !== 'removed');
    if (![...payers, ...splits].every((x) => memberOk(x['member_id']))) fail('validation', 'Everyone in an expense must be a current trip member.');

    const id = String(p['id'] ?? crypto.randomUUID());
    const now = at ?? new Date().toISOString();
    const existing = this.db.trip_expenses.find((e) => e.id === id);
    let before: unknown = null;
    if (existing) {
      if (p['base_version'] === undefined || p['base_version'] === null) return { id, version: existing.version, replayed: true };
      if (existing.deleted_at) fail('conflict', 'This expense was deleted by someone else.');
      if (existing.created_by !== this.me && role !== 'admin') fail('unauthorized', 'Only the person who added this expense or a trip admin can edit it.');
      if (existing.version !== p['base_version']) fail('conflict', 'Someone else changed this expense. Reload it and try again.');
      before = { ...existing, payers: this.db.trip_expense_payers.filter((x) => x.expense_id === id), splits: this.db.trip_expense_splits.filter((x) => x.expense_id === id) };
    }
    const row = {
      id,
      trip_id: trip,
      title: String(p['title']),
      category: p['category'] as TripExpense['category'],
      notes: String(p['notes'] ?? ''),
      spent_at: String(p['spent_at']),
      location: (p['location'] as string) || null,
      currency,
      amount,
      fx_rate: rate,
      fx_at: currency === t.base_currency ? null : existing && existing.fx_rate === rate ? existing.fx_at : now,
      amount_base: amountBase,
      split_method: p['split_method'] as TripExpense['split_method'],
      reference: (p['reference'] as string) || null,
      idempotency_key: key,
      version: existing ? existing.version + 1 : 1,
      created_by: existing?.created_by ?? this.me,
      updated_by: existing ? this.me : null,
      created_at: existing?.created_at ?? now,
      updated_at: now,
      deleted_at: null,
    };
    if (existing) Object.assign(existing, row);
    else this.db.trip_expenses.push(row);
    this.db.trip_expense_payers = this.db.trip_expense_payers.filter((x) => x.expense_id !== id);
    this.db.trip_expense_splits = this.db.trip_expense_splits.filter((x) => x.expense_id !== id);
    for (const x of payers) {
      this.db.trip_expense_payers.push({
        id: crypto.randomUUID(),
        expense_id: id,
        member_id: String(x['member_id']),
        amount: Number(x['amount']),
        amount_base: Number(x['amount_base']),
        status: (x['status'] as 'paid' | 'pending') ?? 'paid',
        paid_at: (x['paid_at'] as string) ?? null,
        method: (x['method'] as TripExpensePayer['method']) ?? 'upi',
        reference: (x['reference'] as string) || null,
      });
    }
    for (const x of splits) this.db.trip_expense_splits.push({ id: crypto.randomUUID(), expense_id: id, member_id: String(x['member_id']), input: (x['input'] as number) ?? null, share_base: Number(x['share_base']) });
    this.log(trip, existing ? 'expense_updated' : 'expense_added', 'expense', id, row.title, before, { ...row, payers, splits }, at);
    const result = { id, version: row.version };
    this.idem.set(key, result);
    return result;
  }

  private deleteExpense(id: string, baseVersion: number | null, key: string) {
    if (this.idem.has(key)) return { ...(this.idem.get(key) as object), replayed: true };
    const e = this.db.trip_expenses.find((x) => x.id === id) ?? fail('not_found', 'Expense not found.');
    const role = this.role(e.trip_id, 'member');
    if (e.deleted_at) return { id, version: e.version, replayed: true };
    if (e.created_by !== this.me && role !== 'admin') fail('unauthorized', 'Only the person who added this expense or a trip admin can delete it.');
    if (baseVersion !== null && baseVersion !== undefined && e.version !== baseVersion) fail('conflict', 'Someone else changed this expense. Reload it and try again.');
    const before = structuredClone(e);
    Object.assign(e, { deleted_at: new Date().toISOString(), version: e.version + 1, updated_by: this.me });
    this.log(e.trip_id, 'expense_deleted', 'expense', id, e.title, before, null);
    const r = { id, version: e.version };
    this.idem.set(key, r);
    return r;
  }

  private canConfirm(trip: string, toMember: string): boolean {
    const to = this.db.trip_members.find((m) => m.id === toMember);
    const me = this.db.trip_members.find((m) => m.trip_id === trip && m.user_id === this.me);
    return to?.user_id === this.me || (me?.role === 'admin' && !to?.user_id);
  }

  private recordSettlement(p: Record<string, unknown>, at?: string) {
    const key = String(p['idempotency_key'] ?? '') || fail('validation', 'Missing request key.');
    if (this.idem.has(key)) return { ...(this.idem.get(key) as object), replayed: true };
    const trip = String(p['trip_id']);
    this.role(trip, 'member');
    const from = String(p['from_member_id']);
    const to = String(p['to_member_id']);
    if (from === to) fail('validation', 'Payer and receiver must be different people.');
    if (this.db.trip_members.filter((m) => m.trip_id === trip && (m.id === from || m.id === to)).length !== 2) fail('validation', 'Both people must be trip members.');
    const amountBase = Number(p['amount_base']);
    if (!(amountBase > 0)) fail('validation', 'Enter an amount greater than zero.');
    const t = this.db.trips.find((x) => x.id === trip)!;
    const currency = String(p['currency'] ?? t.base_currency).toUpperCase();
    if (amountBase !== convert(Number(p['amount']), String(p['fx_rate'] ?? '1'), currency, t.base_currency)) fail('validation', 'The converted amount does not match the exchange rate.');
    const status = (p['status'] ?? 'completed') === 'completed' && this.canConfirm(trip, to) ? 'completed' : 'pending';
    const now = at ?? new Date().toISOString();
    const s: TripSettlement = {
      id: crypto.randomUUID(),
      trip_id: trip,
      from_member_id: from,
      to_member_id: to,
      currency,
      amount: Number(p['amount']),
      fx_rate: String(p['fx_rate'] ?? '1'),
      amount_base: amountBase,
      method: (p['method'] as TripSettlement['method']) ?? 'upi',
      paid_at: String(p['paid_at'] ?? now),
      reference: (p['reference'] as string) || null,
      proof_path: (p['proof_path'] as string) || null,
      status,
      note: String(p['note'] ?? ''),
      reverses_id: (p['reverses_id'] as string) ?? null,
      idempotency_key: key,
      created_by: this.me,
      created_at: now,
      updated_at: now,
    };
    this.db.trip_settlements.push(s);
    this.db.trip_settlement_events.push({ id: crypto.randomUUID(), settlement_id: s.id, from_status: null, to_status: status, note: s.note, actor_id: this.me, created_at: now });
    this.log(trip, s.reverses_id ? 'settlement_reversed' : 'settlement_recorded', 'settlement', s.id, '', null, s, at);
    const r = { id: s.id, status };
    this.idem.set(key, r);
    return r;
  }

  private setSettlementStatus(id: string, status: string, note: string) {
    const s = this.db.trip_settlements.find((x) => x.id === id) ?? fail('not_found', 'Settlement not found.');
    const role = this.role(s.trip_id, 'guest');
    if (s.status === status) return { id, status };
    const isPayer = this.db.trip_members.some((m) => m.id === s.from_member_id && m.user_id === this.me);
    const confirm = this.canConfirm(s.trip_id, s.to_member_id);
    const ok =
      s.status !== 'completed' &&
      ((status === 'completed' && confirm) ||
        (status === 'disputed' && s.status === 'pending' && (confirm || isPayer || role === 'admin')) ||
        (status === 'cancelled' && (s.created_by === this.me || isPayer || role === 'admin')) ||
        (status === 'pending' && s.status === 'disputed' && (s.created_by === this.me || isPayer || role === 'admin')));
    if (!ok) fail('unauthorized', 'You cannot change this settlement to that status.');
    const from = s.status;
    s.status = status as TripSettlement['status'];
    this.db.trip_settlement_events.push({ id: crypto.randomUUID(), settlement_id: id, from_status: from, to_status: s.status, note, actor_id: this.me, created_at: new Date().toISOString() });
    this.log(s.trip_id, `settlement_${status}`, 'settlement', id, note, { status: from }, { status, amount_base: s.amount_base, from_member_id: s.from_member_id, to_member_id: s.to_member_id });
    return { id, status };
  }

  /** Demo trip made of ordinary records (Goa example from the brief). */
  private seed(): void {
    const today = new Date();
    const day = (offset: number, h = 12) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, h, 0, 0);
      return d.toISOString();
    };
    const iso = (offset: number) => day(offset).slice(0, 10);
    const trip = this.insert<Trip>('trips', { name: 'Goa Friends Trip', destination: 'Goa', description: 'Long weekend with college friends', start_date: iso(-6), end_date: iso(-2), budget: 2_000_000, status: 'completed' });
    const rahul = this.db.trip_members.find((m) => m.trip_id === trip.id)!;
    const amit = this.addMember(trip.id, { display_name: 'Amit', email: 'amit@example.com', phone: '+919800000001' });
    const priya = this.addMember(trip.id, { display_name: 'Priya', role: 'guest' });
    const kiran = this.addMember(trip.id, { display_name: 'Kiran', role: 'guest', phone: '+919800000002' });
    const all = [rahul, amit, priya, kiran];
    const add = (title: string, category: TripExpense['category'], rupees: number, payer: TripMember, offset: number) => {
      const built = buildExpense({
        amount: rupees * 100,
        currency: 'INR',
        baseCurrency: 'INR',
        fxRate: '1',
        payers: [{ memberId: payer.id, amount: rupees * 100, status: 'paid', paidAt: day(offset, 20), method: 'upi', reference: null }],
        splitMethod: 'equal',
        participants: all.map((m) => ({ memberId: m.id })),
      });
      if (!built.ok) throw new Error(built.error);
      this.saveExpense({ trip_id: trip.id, idempotency_key: crypto.randomUUID(), title, category, spent_at: day(offset, 19), currency: 'INR', split_method: 'equal', ...built.expense }, day(offset, 21));
    };
    add('Beach resort, 2 nights', 'accommodation', 10_000, rahul, -6);
    add('Seafood dinner', 'food', 2_000, amit, -5);
    add('Scooter rentals', 'transport', 4_000, priya, -4);
    this.db.trip_budgets.push({ id: crypto.randomUUID(), trip_id: trip.id, category: 'food', amount: 400_000, created_at: day(-7), updated_at: day(-7) });
    this.recordSettlement({ trip_id: trip.id, idempotency_key: crypto.randomUUID(), from_member_id: amit.id, to_member_id: rahul.id, amount: 100_000, amount_base: 100_000, currency: 'INR', method: 'upi', paid_at: day(-1, 10) }, day(-1, 10));
  }
}
