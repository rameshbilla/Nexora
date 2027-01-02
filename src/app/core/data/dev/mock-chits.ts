/**
 * DEVELOPMENT-ONLY emulation of the chit group functions (migration 0043): the same checks and
 * messages, on sample data held in memory. The database stays the authority.
 */
import type { CustomerRow } from '../../../features/customers/customers.service';
import type { ChitSnapshot } from '../../../features/portal/portal-pdf';
import {
  activationBlocks, chitBlock, chitCalc, ChitCycle, ChitGroup, ChitGroupPayment, ChitHistoryRow, ChitMember, ChitRequest, ChitResult, ChitRules, dividendMembers, endDate, methodsOf, monthDividend, monthDue, monthPaid, planCycles, PortalChit,
} from '../../../shared/domain/chit-group';
import { addMonthsIso, todayIso } from '../../../shared/domain/day-math';
import { DataError } from '../data-gateway';

const fail = (code: ConstructorParameters<typeof DataError>[1], message: string): never => { throw new DataError(message, code); };
type Args = Record<string, unknown>;
type Acct = Pick<CustomerRow, 'id' | 'customer_code' | 'username' | 'status' | 'mobile' | 'roles' | 'full_name'>;

export const CHIT_RPCS = ['chit_group_save', 'chit_group_set_status', 'chit_group_delete', 'chit_member_save', 'chit_members_import', 'chit_member_remove', 'chit_member_login', 'chit_member_unlink', 'chit_payment_save', 'chit_payment_reverse',
  'chit_cycle_save', 'chit_request_decide', 'chit_result_save', 'chit_result_publish', 'chit_payout_save', 'chit_owner_data', 'chit_group_history', 'chit_request_submit', 'chit_request_withdraw'];
const ASKING = ['chit_request_submit', 'chit_request_withdraw'];

const AUCTION: ChitRules = { scheme_type: 'auction', discount_method: 'bid', discount_amount: 0, commission_type: 'percent', commission_bps: 500, commission_amount: 0, dividend_method: 'after_commission', dividend_to: 'all', dividend_use: 'next_month', payout_method: 'less_discount',
  round_to: 100, max_discount_bps: 4000, allow_mismatch: false, once: true, no_overdue: true, min_paid: 2, cutoff_days: 3, current_month: false, grace_days: 3, note: '' };
const NAMES = ['Kiran Rao', 'Sita Devi', 'Ravi Kumar', 'Lakshmi Prasad', 'Venkatesh Goud', 'Anitha Reddy', 'Suresh Babu', 'Padma Latha', 'Mahesh Chary', 'Swathi Nair'];

export class MockChits {
  private groups: ChitGroup[] = [];
  private history: (ChitHistoryRow & { group_id: string })[] = [];
  private seq = 0;

  constructor(private readonly accounts: () => Acct[], private readonly create: (m: ChitMember, username: string) => string) {
    this.seed();
  }

  rpc(fn: string, a: Args, me: Acct | undefined): unknown {
    if (ASKING.includes(fn)) return me ? (fn === 'chit_request_submit' ? this.ask(a, me) : this.withdraw(String(a['p_request']), me)) : fail('not_found', 'That chit group was not found.');
    if (me) fail('unauthorized', 'Only the owner can manage customers.');
    const p = (a['p'] ?? {}) as Args;
    switch (fn) {
      case 'chit_owner_data': return structuredClone(this.groups.map((g) => this.withBlocks(g)));
      case 'chit_group_history': return structuredClone(this.history.filter((h) => h.group_id === a['p_group']).reverse());
      case 'chit_group_save': return this.saveGroup(p);
      case 'chit_group_set_status': return this.setStatus(this.group(a['p_group']), a['p_status'] as ChitGroup['status'], String(a['p_reason'] ?? ''), a['p_confirmed'] === true);
      case 'chit_group_delete': {
        const g = this.group(a['p_group']);
        if (g.status !== 'draft') fail('conflict', 'Only a draft can be deleted. Records of a group that started are kept.');
        this.groups = this.groups.filter((x) => x !== g);
        return null;
      }
      case 'chit_member_save': return this.saveMember(p);
      case 'chit_members_import': {
        const g = this.group(a['p_group']);
        const before = structuredClone(g.members);
        try {
          for (const r of a['p_rows'] as Args[]) this.saveMember({ ...r, id: undefined, group_id: g.id });
        } catch (e) { g.members = before; throw e; }
        return (a['p_rows'] as Args[]).length;
      }
      case 'chit_member_remove': {
        const { g, m } = this.member(a['p_member']);
        if (g.status !== 'draft') fail('conflict', 'Members cannot be removed once the group has started. Their records are kept.');
        g.members = g.members.filter((x) => x !== m);
        return this.log(g, 'member', m.id, 'removed', `${m.member_no}. ${m.full_name}`);
      }
      case 'chit_member_login': return this.login(a);
      case 'chit_member_unlink': {
        const { g, m } = this.member(a['p_member']);
        m.customer_id = null;
        return this.log(g, 'member', m.id, 'login unlinked', m.full_name);
      }
      case 'chit_payment_save': return this.pay(p);
      case 'chit_payment_reverse': {
        const g = this.groups.find((x) => x.payments.some((y) => y.id === a['p_payment'])) ?? fail('not_found', 'That payment was not found.');
        const y = g.payments.find((x) => x.id === a['p_payment'])!;
        if (y.status === 'reversed') fail('conflict', 'This payment is already reversed.');
        if (String(a['p_reason'] ?? '').trim().length < 3) fail('validation', 'Give a reason for reversing the payment.');
        Object.assign(y, { status: 'reversed', reversal_reason: String(a['p_reason']).trim() });
        return this.log(g, 'payment', y.id, 'reversed', y.reversal_reason, 'active', 'reversed');
      }
      case 'chit_cycle_save': return this.saveCycle(a);
      case 'chit_request_decide': return this.decide(a);
      case 'chit_result_save': return this.saveResult(p).id;
      case 'chit_result_publish': return this.publish(a['p_result']);
      case 'chit_payout_save': {
        const { g, r } = this.result(a['p_result']);
        if (r.status !== 'published') fail('conflict', 'Publish the result first.');
        const paid = a['p_status'] === 'paid';
        if (paid && (!a['p_date'] || !a['p_method'] || String(a['p_date']) < r.result_date || String(a['p_date']) > todayIso())) fail('validation', 'Enter how and when it was paid, on or after the result date.');
        const prev = r.payout_status;
        Object.assign(r, { payout_status: a['p_status'], payout_date: paid ? a['p_date'] : null, payout_method: paid ? a['p_method'] : '', payout_reference: paid ? a['p_reference'] : '' });
        return this.log(g, 'payout', r.id, 'payout', '', prev, r.payout_status);
      }
      default: return null;
    }
  }

  // ------------------------------------------------------------ for the portal

  portal(c: Acct): PortalChit[] {
    if (!c.roles.includes('chit')) return [];
    const today = todayIso();
    return this.groups.filter((g) => g.status !== 'draft').flatMap((g) => {
      const me = g.members.find((m) => m.customer_id === c.id);
      if (!me) return [];
      const who = (id: string) => { const m = g.members.find((x) => x.id === id)!; return { name: m.full_name, member_no: m.member_no, mine: m.id === me.id }; };
      const { members: _m, cycles: _c, payments: _p, requests: _q, results: _r, blocks: _b, reg_note: _n, reg_commencement: _rc, status_reason: _s, activated_at: _a, created_at: _ca, ...group } = g;
      return [structuredClone({
        group, member: { id: me.id, member_no: me.member_no, member_code: me.member_code, full_name: me.full_name, joined_on: me.joined_on, nominee_name: me.nominee_name, nominee_relation: me.nominee_relation },
        cycles: g.cycles.map((x) => {
          const r = g.results.find((q) => q.cycle_id === x.id && q.status === 'published');
          return {
            id: x.id, month_no: x.month_no, month: x.month, due_date: x.due_date, auction_date: x.auction_date, installment: x.installment, dividend: monthDividend(g, me.id, x), due: monthDue(g, me.id, x), paid: monthPaid(g, me.id, x.id),
            selection: x.selection, chosen: x.member_id ? who(x.member_id) : null,
            block: g.requests.some((q) => q.member_id === me.id && q.cycle_id === x.id && q.status !== 'withdrawn') ? 'You already asked for this month.' : chitBlock(g, me.id, x.id, 'ask', today),
            result: r ? { ...who(r.member_id), result_date: r.result_date, method: r.method, discount: r.discount, dividend_each: r.dividend_each, net_payout: r.net_payout, corrected_at: r.corrected_at,
              ...(r.member_id === me.id ? { commission: r.commission, payout_status: r.payout_status, payout_date: r.payout_date, payout_reference: r.payout_reference } : {}) } : null,
          };
        }),
        payments: g.payments.filter((y) => y.member_id === me.id).map(({ notes: _1, member_id: _2, group_id: _3, ...y }) => y),
        requests: g.requests.filter((q) => q.member_id === me.id).map(({ block: _1, member_id: _2, group_id: _3, terms_accepted_at: _4, ...q }) => q),
      }) as PortalChit];
    });
  }

  payment(id: string): ChitGroupPayment | undefined {
    return this.groups.flatMap((g) => g.payments).find((p) => p.id === id);
  }

  ownsPayment(c: Acct, id: string): boolean {
    return c.roles.includes('chit') && this.groups.some((g) => g.payments.some((p) => p.id === id && g.members.some((m) => m.id === p.member_id && m.customer_id === c.id)));
  }

  linked(customer: string): boolean {
    return this.groups.some((g) => g.members.some((m) => m.customer_id === customer));
  }

  snapshot(id: string, owner: ChitSnapshot['owner']): ChitSnapshot {
    const g = this.groups.find((x) => x.payments.some((p) => p.id === id)) ?? fail('not_found', 'That payment was not found.');
    const p = g.payments.find((x) => x.id === id)!;
    if (p.status !== 'active') fail('conflict', 'This payment was reversed, so it has no valid receipt.');
    const m = g.members.find((x) => x.id === p.member_id)!;
    const c = g.cycles.find((x) => x.id === p.cycle_id)!;
    const key = (x: ChitGroupPayment) => `${x.paid_on}|${x.created_at}|${x.id}`;
    const before = g.payments.filter((x) => x.status === 'active' && x.member_id === m.id && x.cycle_id === c.id && key(x) < key(p)).reduce((s, x) => s + x.amount, 0);
    const due = monthDue(g, m.id, c);
    return {
      owner, party: { name: m.full_name, code: m.member_code, mobile: m.mobile }, group: { name: g.name, code: g.code, member_no: m.member_no, month_no: c.month_no, months: g.months, month: c.month, due_date: c.due_date },
      payment: { amount: p.amount, date: p.paid_on, mode: p.method, reference: p.reference, remarks: '' }, installment: c.installment, dividend: monthDividend(g, m.id, c), due, paid_before: before, remaining: Math.max(0, due - before - p.amount),
    };
  }

  // ------------------------------------------------------------ owner

  private group(id: unknown): ChitGroup {
    return this.groups.find((g) => g.id === id) ?? fail('not_found', 'That chit group was not found.');
  }
  private member(id: unknown): { g: ChitGroup; m: ChitMember } {
    const g = this.groups.find((x) => x.members.some((m) => m.id === id)) ?? fail('not_found', 'That member was not found.');
    return { g, m: g.members.find((m) => m.id === id)! };
  }
  private result(id: unknown): { g: ChitGroup; r: ChitResult } {
    const g = this.groups.find((x) => x.results.some((r) => r.id === id)) ?? fail('not_found', 'That result was not found.');
    return { g, r: g.results.find((r) => r.id === id)! };
  }
  private newId(): string {
    return `chit-${++this.seq}`;
  }
  private log(g: ChitGroup, entity: string, entity_id: string, action: string, detail = '', previous_status: string | null = null, new_status: string | null = null, kind: 'admin' | 'customer' = 'admin'): null {
    this.history.push({ id: this.history.length + 1, group_id: g.id, entity, entity_id, action, detail, previous_status, new_status, old_row: null, new_row: null, actor: kind === 'admin' ? 'Rahul Sharma' : detail.split(',')[0], actor_kind: kind, created_at: new Date().toISOString() });
    return null;
  }
  private withBlocks(g: ChitGroup): ChitGroup {
    const open = ['submitted', 'under_review', 'approved', 'waitlisted'];
    const members = g.members.map((m) => { const c = this.accounts().find((x) => x.id === m.customer_id); return { ...m, login: c ? { status: c.status, username: c.username, code: c.customer_code } : null }; });
    return { ...g, members, blocks: g.status === 'draft' ? activationBlocks(g) : [], requests: g.requests.map((q) => ({ ...q, block: open.includes(q.status) ? chitBlock(g, q.member_id, q.cycle_id, 'approve', todayIso()) : null })) };
  }

  private saveGroup(p: Args): string {
    const old = p['id'] ? this.group(p['id']) : null;
    if (old && (old.status === 'completed' || old.status === 'cancelled')) fail('conflict', 'This group is closed and can no longer be changed.');
    const t = (k: string) => String(p[k] ?? '').trim();
    if (!t('name')) fail('validation', 'Enter the group name.');
    const always = { name: t('name'), description: t('description'), foreman_name: t('foreman_name'), reg_number: t('reg_number'), reg_authority: t('reg_authority'), reg_date: t('reg_date') || null, reg_commencement: t('reg_commencement'), reg_note: t('reg_note') };
    if (old?.status === 'active') {
      Object.assign(old, always);
      this.log(old, 'group', old.id, 'edited');
      return old.id;
    }
    const code = t('code').toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code)) fail('validation', 'The group code needs 2 to 20 letters, numbers or dashes.');
    if (this.groups.some((g) => g !== old && g.code === code)) fail('conflict', `The group code ${code} is already used.`);
    const n = (k: string) => Number(p[k]);
    const fields = { ...always, code, chit_value: n('chit_value'), members_count: n('members_count'), installment: n('installment'), months: n('months'), start_date: t('start_date'), end_date: endDate(t('start_date'), n('months')), due_day: n('due_day'), auction_day: n('auction_day'),
      rules: p['rules'] as ChitRules, terms: t('terms'), reg_status: p['reg_status'] as ChitGroup['reg_status'] };
    if (old && old.members.some((m) => m.member_no > fields.members_count)) fail('conflict', 'There are already more members than that. Remove them first.');
    if (old) {
      Object.assign(old, fields);
      this.log(old, 'group', old.id, 'edited', old.name);
      return old.id;
    }
    const g: ChitGroup = { ...fields, id: this.newId(), status: 'draft', status_reason: '', activated_at: null, created_at: new Date().toISOString(), blocks: [], members: [], cycles: [], payments: [], requests: [], results: [] };
    this.groups.unshift(g);
    this.log(g, 'group', g.id, 'created', g.name, null, 'draft');
    return g.id;
  }

  private setStatus(g: ChitGroup, status: ChitGroup['status'], reason: string, confirmed: boolean): null {
    const prev = g.status;
    if (status === 'active') {
      if (prev !== 'draft') fail('conflict', 'Only a draft can be activated.');
      const b = activationBlocks(g);
      if (b.length) fail('validation', b.join(' '));
      if (!confirmed) fail('validation', 'Confirm that the rules are final and the legal requirements were checked.');
      g.cycles = planCycles(g).map((c) => ({ ...c, id: this.newId(), group_id: g.id }));
      g.activated_at = new Date().toISOString();
    } else if (status === 'completed') {
      if (g.cycles.some((c) => !g.results.some((r) => r.cycle_id === c.id && r.status === 'published'))) fail('conflict', 'Publish the result of every month first.');
    } else if (reason.trim().length < 5) fail('validation', 'Give a reason for cancelling.');
    Object.assign(g, { status, status_reason: reason.trim() });
    return this.log(g, 'group', g.id, 'status', reason, prev, status);
  }

  private saveMember(p: Args): string {
    const old = p['id'] ? this.member(p['id']) : null;
    const g = old?.g ?? this.group(p['group_id']);
    const t = (k: string) => String(p[k] ?? '').trim();
    const name = t('full_name');
    if (!old && g.status !== 'draft') fail('conflict', 'Members can only be added before the group starts.');
    if (!name) fail('validation', 'Enter the member’s name.');
    const mobile = t('mobile');
    if (mobile && !/^\+[1-9]\d{7,14}$/.test(mobile)) fail('validation', `Enter a valid mobile number for ${name}.`);
    const others = g.members.filter((m) => m !== old?.m);
    let no = old && g.status !== 'draft' ? old.m.member_no : Number(p['member_no']) || 0;
    if (!no) no = Array.from({ length: g.members_count }, (_, i) => i + 1).find((i) => !others.some((m) => m.member_no === i)) ?? fail('conflict', `All ${g.members_count} seats of this group are filled.`);
    if (no < 1 || no > g.members_count) fail('validation', `Member numbers of this group go from 1 to ${g.members_count}.`);
    const byNo = others.find((m) => m.member_no === no);
    if (byNo) fail('conflict', `Member number ${no} belongs to ${byNo.full_name}.`);
    const byMobile = mobile && others.find((m) => m.mobile === mobile);
    if (byMobile) fail('conflict', `${byMobile.full_name} is already in this group with that mobile number.`);
    const fields = { member_no: no, member_code: t('member_code').toUpperCase() || `${g.code}-${String(no).padStart(2, '0')}`, full_name: name, mobile, email: t('email').toLowerCase(), address: t('address'), joined_on: t('joined_on') || todayIso(),
      nominee_name: t('nominee_name'), nominee_relation: t('nominee_relation'), nominee_mobile: t('nominee_mobile'), notes: t('notes') };
    const m: ChitMember = old ? Object.assign(old.m, fields) : { ...fields, id: this.newId(), group_id: g.id, customer_id: null, login: null };
    if (!old) g.members.push(m);
    g.members.sort((a, b) => a.member_no - b.member_no);
    this.log(g, 'member', m.id, old ? 'edited' : 'added', `${no}. ${name}`);
    return m.id;
  }

  private login(a: Args): string {
    const { g, m } = this.member(a['p_member']);
    const open = this.accounts().filter((c) => c.status !== 'deactivated');
    if (!a['p_customer'] && !m.mobile) fail('validation', 'Add the member’s mobile number first.');
    const c = a['p_customer'] ? open.find((x) => x.id === a['p_customer']) ?? fail('not_found', 'That customer was not found.') : open.find((x) => x.mobile === m.mobile);
    const taken = c && g.members.find((x) => x !== m && x.customer_id === c.id);
    if (taken) fail('conflict', `This login already belongs to ${taken.full_name} in this group.`);
    if (!c && !a['p_username']) fail('validation', 'Choose a username.');
    m.customer_id = c ? c.id : this.create(m, String(a['p_username']));
    if (c && !c.roles.includes('chit')) c.roles = [...c.roles, 'chit' as const].sort();
    this.log(g, 'member', m.id, 'login linked', m.full_name);
    return m.customer_id;
  }

  private pay(p: Args): string {
    const { g, m } = this.member(p['member_id']);
    if (g.payments.some((x) => x.id === p['id'])) return String(p['id']);
    const c = g.cycles.find((x) => x.id === p['cycle_id']) ?? fail('not_found', 'That month was not found.');
    const amount = Number(p['amount']);
    if (!(amount > 0)) fail('validation', 'Enter the amount received.');
    if (!p['paid_on'] || String(p['paid_on']) > todayIso()) fail('validation', 'The payment date cannot be in the future.');
    const left = monthDue(g, m.id, c) - monthPaid(g, m.id, c.id);
    if (amount > left) fail('validation', left <= 0 ? 'This month is already fully paid.' : 'That is more than is left for this month. Record the rest against another month.');
    const y = { id: String(p['id'] ?? this.newId()), group_id: g.id, member_id: m.id, cycle_id: c.id, amount, paid_on: String(p['paid_on']), method: p['method'], reference: String(p['reference'] ?? ''), notes: String(p['notes'] ?? ''), status: 'active', reversal_reason: '', created_at: new Date().toISOString() } as ChitGroupPayment;
    g.payments.unshift(y);
    this.log(g, 'payment', y.id, 'recorded', `${m.full_name}, month ${c.month_no}`, null, 'active');
    return y.id;
  }

  private cycle(id: unknown): { g: ChitGroup; c: ChitCycle } {
    const g = this.groups.find((x) => x.cycles.some((c) => c.id === id)) ?? fail('not_found', 'That month was not found.');
    return { g, c: g.cycles.find((c) => c.id === id)! };
  }

  private saveCycle(a: Args): null {
    const { g, c } = this.cycle(a['p_cycle']);
    const sel = a['p_selection'] as ChitCycle['selection'];
    const member = sel === 'none' ? null : String(a['p_member'] ?? '');
    if (g.results.some((r) => r.cycle_id === c.id && r.status === 'published')) fail('conflict', 'The result of this month is published. Correct the result instead.');
    if (String(a['p_auction']).slice(0, 7) !== c.month.slice(0, 7) || String(a['p_due']) < c.month || String(a['p_due']).slice(0, 7) > addMonthsIso(c.month, 1).slice(0, 7)) fail('validation', 'Keep the lifting date inside the month, and the due date in it or the next one.');
    if (sel === 'planned' && g.rules.scheme_type !== 'rotation') fail('validation', 'Only a rotation scheme has planned members.');
    if (member !== null) {
      if (!g.members.some((m) => m.id === member)) fail('validation', 'Choose the member.');
      if (g.rules.once && g.cycles.some((x) => x !== c && x.member_id === member)) fail('conflict', 'That member already has a month in this group.');
      const b = sel === 'confirmed' ? chitBlock(g, member, c.id, 'confirm', todayIso()) : null;
      if (b) fail('conflict', `Not eligible: ${b}`);
    }
    const prev = c.selection;
    Object.assign(c, { due_date: a['p_due'], auction_date: a['p_auction'], selection: sel, member_id: member });
    return this.log(g, 'month', c.id, 'edited', `Month ${c.month_no}`, prev, sel);
  }

  private decide(a: Args): null {
    const g = this.groups.find((x) => x.requests.some((q) => q.id === a['p_request'])) ?? fail('not_found', 'That request was not found.');
    const q = g.requests.find((x) => x.id === a['p_request'])!;
    const status = a['p_status'] as ChitRequest['status'];
    const remarks = String(a['p_remarks'] ?? '').trim();
    if (q.status === 'withdrawn' || q.status === 'finalized') fail('conflict', 'This request is closed.');
    if (status === 'rejected' && remarks.length < 3) fail('validation', 'Give a reason. The member sees it.');
    if (status === 'approved' && q.status !== 'approved') {
      const b = chitBlock(g, q.member_id, q.cycle_id, 'approve', todayIso());
      if (b) fail('conflict', `Not eligible: ${b}`);
      const o = g.requests.find((x) => x !== q && x.cycle_id === q.cycle_id && x.status === 'approved');
      if (o) fail('conflict', `The request of ${g.members.find((m) => m.id === o.member_id)!.full_name} is already approved for this month.`);
    }
    const prev = q.status;
    Object.assign(q, { status, admin_remarks: remarks, decided_at: new Date().toISOString() });
    return this.log(g, 'request', q.id, 'decided', remarks, prev, status);
  }

  private saveResult(p: Args): ChitResult {
    const { g, c } = this.cycle(p['cycle_id']);
    const old = g.results.find((r) => r.cycle_id === c.id);
    const reason = String(p['reason'] ?? '').trim();
    const member = String(p['member_id'] ?? '');
    const date = String(p['result_date'] ?? '');
    if (old?.status === 'published' && reason.length < 5) fail('validation', 'This result is published. Give a reason for the correction.');
    if (!g.members.some((m) => m.id === member)) fail('validation', 'Choose the member.');
    if (!date || date > todayIso()) fail('validation', 'Record the result on or after the day it was decided.');
    if (date < g.start_date || date < c.month) fail('validation', 'The result date is before this month.');
    if (!methodsOf(g.rules.scheme_type).includes(p['method'] as never)) fail('validation', 'That selection method is not part of this scheme.');
    if (g.rules.once && g.results.some((r) => r !== old && r.member_id === member)) fail('conflict', 'That member already lifted in another month of this group.');
    const share = dividendMembers(g, c, member);
    const num = (k: string) => (p[k] === null || p[k] === undefined ? null : Number(p[k]));
    const calc = chitCalc(g.chit_value, share.length, Number(p['discount']), g.rules, num('dividend_each'), num('net_payout'));
    if ('error' in calc) throw new DataError(calc.error, 'validation');
    if (old?.payout_status === 'paid' && (old.member_id !== member || old.net_payout !== calc.net_payout)) fail('conflict', 'The payout is marked as paid. Set it back to pending before changing the member or amount.');
    const fixed = old?.status === 'published';
    const fields = { member_id: member, result_date: date, method: p['method'] as ChitResult['method'], discount: calc.discount, commission: calc.commission, dividend_total: calc.dividend_total, dividend_each: calc.dividend_each, dividend_members: share, net_payout: calc.net_payout, calc, remarks: String(p['remarks'] ?? '') };
    const r: ChitResult = old
      ? Object.assign(old, fields, fixed ? { version: old.version + 1, correction_reason: reason, corrected_at: new Date().toISOString() } : {})
      : { ...fields, id: this.newId(), group_id: g.id, cycle_id: c.id, status: 'draft', published_at: null, version: 1, correction_reason: '', corrected_at: null, payout_status: 'pending', payout_date: null, payout_method: '', payout_reference: '' };
    if (!old) g.results.push(r);
    this.log(g, 'result', r.id, fixed ? 'corrected' : old ? 'edited' : 'drafted', fixed ? reason : `Month ${c.month_no}`, old?.status ?? null, r.status);
    if (fixed) this.settle(g, c, member);
    return r;
  }

  private publish(id: unknown): null {
    const { g, r } = this.result(id);
    if (r.status === 'published') fail('conflict', 'This result is already published.');
    const c = g.cycles.find((x) => x.id === r.cycle_id)!;
    if (g.cycles.some((b) => b.month_no < c.month_no && !g.results.some((x) => x.cycle_id === b.id && x.status === 'published'))) fail('conflict', 'Publish the earlier months first.');
    this.saveResult({ ...r });
    Object.assign(r, { status: 'published', published_at: new Date().toISOString() });
    this.settle(g, c, r.member_id);
    return this.log(g, 'result', r.id, 'published', `Month ${c.month_no}`, 'draft', 'published');
  }

  private settle(g: ChitGroup, c: ChitCycle, member: string): void {
    if (g.rules.once) g.cycles.filter((x) => x !== c && x.member_id === member).forEach((x) => Object.assign(x, { selection: 'none', member_id: null }));
    Object.assign(c, { selection: 'confirmed', member_id: member });
    for (const q of g.requests) if (q.cycle_id === c.id && !['withdrawn', 'rejected'].includes(q.status)) Object.assign(q, { status: 'finalized', final_result: q.member_id === member ? 'selected' : 'not_selected' });
  }

  // ------------------------------------------------------------ customer

  private mine(group: unknown, me: Acct): { g: ChitGroup; m: ChitMember } {
    const g = this.groups.find((x) => x.id === group && x.status !== 'draft');
    const m = me.roles.includes('chit') ? g?.members.find((x) => x.customer_id === me.id) : undefined;
    return g && m ? { g, m } : fail('not_found', 'That chit group was not found.');
  }

  private ask(a: Args, me: Acct): string {
    const { g, m } = this.mine(a['p_group'], me);
    const c = g.cycles.find((x) => x.id === a['p_cycle']) ?? fail('not_found', 'That month was not found.');
    if (a['p_accepted'] !== true) fail('validation', 'Accept the terms and conditions first.');
    const reason = String(a['p_reason'] ?? '').trim();
    if (reason.length < 3) fail('validation', 'Write the reason for your request.');
    if (g.requests.some((q) => q.member_id === m.id && q.cycle_id === c.id && q.status !== 'withdrawn')) fail('conflict', 'You already asked for this month.');
    const b = chitBlock(g, m.id, c.id, 'ask', todayIso());
    if (b) fail('conflict', b);
    const now = new Date().toISOString();
    const id = this.newId();
    g.requests.unshift({ id, group_id: g.id, member_id: m.id, cycle_id: c.id, alt_cycle_id: (a['p_alt'] as string) || null, reason, remarks: String(a['p_remarks'] ?? ''), terms_accepted_at: now, status: 'submitted', admin_remarks: '', decided_at: null, final_result: null, created_at: now, block: null });
    this.log(g, 'request', id, 'submitted', `${m.full_name}, month ${c.month_no}`, null, 'submitted', 'customer');
    return id;
  }

  private withdraw(id: string, me: Acct): null {
    const g = this.groups.find((x) => x.requests.some((q) => q.id === id && x.members.some((m) => m.id === q.member_id && m.customer_id === me.id))) ?? fail('not_found', 'That request was not found.');
    const q = g.requests.find((x) => x.id === id)!;
    if (!['submitted', 'under_review', 'waitlisted'].includes(q.status)) fail('conflict', 'This request can no longer be withdrawn.');
    const prev = q.status;
    q.status = 'withdrawn';
    return this.log(g, 'request', id, 'withdrawn', me.full_name, prev, 'withdrawn', 'customer');
  }

  // ------------------------------------------------------------ sample data

  private seed(): void {
    const today = todayIso();
    const mobiles = this.accounts().map((c) => c.mobile);
    const make = (name: string, code: string, back: number, rules: ChitRules, installment: number, people: number[]) => {
      const start = addMonthsIso(`${today.slice(0, 7)}-01`, -back);
      const id = this.saveGroup({ name, code, description: 'Sample group for development.', chit_value: installment * people.length, members_count: people.length, installment, months: people.length, start_date: start, due_day: 5, auction_day: 20, rules,
        terms: 'Pay each instalment by the due date. The member who lifts gives the security agreed with the foreman.', foreman_name: 'Rahul Sharma', reg_status: 'registered', reg_number: 'SAMPLE/0000', reg_authority: 'Sample authority (development)', reg_date: start });
      people.forEach((n) => this.saveMember({ group_id: id, full_name: NAMES[n], mobile: n < 4 ? mobiles[[0, 2, 1, 3][n]] : `+9190000001${n}0`, joined_on: start, nominee_name: n < 2 ? 'Family member' : '', nominee_relation: n < 2 ? 'Spouse' : '' }));
      const g = this.group(id);
      g.members.filter((m) => m.mobile === mobiles[0] || m.mobile === mobiles[2]).forEach((m) => this.login({ p_member: m.id }));
      this.setStatus(g, 'active', '', true);
      return g;
    };
    const a = make('Lakshmi Chit', 'LC-10', 4, AUCTION, 10_000_00, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const order = [4, 5, 6, 7];
    a.cycles.slice(0, 5).forEach((c, i) => {
      a.members.forEach((m, k) => {
        if (c.due_date > today || (i === 4 && k > 5) || (i === 3 && k === 8)) return;
        this.pay({ id: `chitpay-a-${i}-${k}`, member_id: m.id, cycle_id: c.id, amount: i === 4 && k === 1 ? 4_000_00 : monthDue(a, m.id, c), paid_on: c.due_date, method: k % 2 ? 'cash' : 'upi', reference: k % 2 ? '' : `51${i}09${k}7` });
      });
      if (i < 4) {
        const r = this.saveResult({ cycle_id: c.id, member_id: a.members[order[i]].id, result_date: c.auction_date, method: 'open_auction', discount: [30_000_00, 27_000_00, 24_000_00, 22_000_00][i], remarks: '' });
        this.publish(r.id);
        if (i < 3) Object.assign(r, { payout_status: 'paid', payout_date: addMonthsIso(c.auction_date, 0), payout_method: 'bank', payout_reference: `N00${i}` });
      }
    });
    const b = make('Sri Sai Rotation', 'SR-6', 1, { ...AUCTION, scheme_type: 'rotation', discount_method: 'none', commission_type: 'none', commission_bps: 0, dividend_method: 'none', max_discount_bps: null, min_paid: 0, no_overdue: false }, 5_000_00, [5, 0, 1, 2, 8, 9]);
    b.cycles.forEach((c, i) => Object.assign(c, { selection: 'planned', member_id: b.members[i].id }));
    b.members.forEach((m, k) => this.pay({ id: `chitpay-b-0-${k}`, member_id: m.id, cycle_id: b.cycles[0].id, amount: 5_000_00, paid_on: b.cycles[0].due_date, method: 'upi', reference: '' }));
    this.publish(this.saveResult({ cycle_id: b.cycles[0].id, member_id: b.members[0].id, result_date: b.cycles[0].auction_date, method: 'rotation', discount: 0, remarks: '' }).id);
    // Sita has asked for a coming month of the auction group.
    const sita = a.members[1];
    const q = { id: this.newId(), group_id: a.id, member_id: sita.id, cycle_id: a.cycles[6].id, alt_cycle_id: a.cycles[7].id, reason: 'House repairs', remarks: '', terms_accepted_at: new Date().toISOString(), status: 'submitted', admin_remarks: '', decided_at: null, final_result: null, created_at: new Date().toISOString(), block: null } as ChitRequest;
    a.requests.push(q);
    this.log(a, 'request', q.id, 'submitted', `${sita.full_name}, month 7`, null, 'submitted', 'customer');
  }
}
