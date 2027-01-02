/**
 * Chit groups the owner runs with members: the money rules, dues, who may ask for a month, and the
 * figures of the reports. The server works all of this out again on every change (migration 0043);
 * this copy is for previews, screens and the development backend. Used by the reminder job too,
 * so it must not import anything from Angular or Capacitor.
 */
import { addDaysIso, addMonthsIso, dateInMonth, maxIso } from './day-math';
import { IsoDate, Paise } from '../models/domain';

export type ChitScheme = 'auction' | 'rotation' | 'draw' | 'custom';
export type ChitMethod = 'open_auction' | 'sealed_bid' | 'rotation' | 'draw' | 'mutual';
export type ChitPayMode = 'cash' | 'upi' | 'bank' | 'cheque' | 'card' | 'other';
export type ChitGroupStatus = 'draft' | 'active' | 'completed' | 'cancelled';
export type ChitRequestStatus = 'submitted' | 'under_review' | 'approved' | 'rejected' | 'waitlisted' | 'withdrawn' | 'finalized';

export interface ChitRules {
  scheme_type: ChitScheme;
  discount_method: 'none' | 'bid' | 'fixed';
  discount_amount: Paise;
  commission_type: 'none' | 'percent' | 'fixed';
  commission_bps: number;
  commission_amount: Paise;
  dividend_method: 'none' | 'after_commission' | 'full_discount' | 'manual';
  dividend_to: 'all' | 'not_lifted';
  dividend_use: 'same_month' | 'next_month' | 'paid_separately';
  payout_method: 'less_discount' | 'less_discount_commission' | 'manual';
  /** Dividends are rounded down to this many paise. */
  round_to: number;
  max_discount_bps: number | null;
  /** Members × instalment need not equal the value, nor months the members. */
  allow_mismatch: boolean;
  once: boolean;
  no_overdue: boolean;
  min_paid: number;
  cutoff_days: number;
  current_month: boolean;
  grace_days: number;
  note: string;
}

export interface ChitMember {
  id: string; group_id: string; member_no: number; member_code: string; full_name: string; mobile: string; email: string; address: string; joined_on: IsoDate;
  nominee_name: string; nominee_relation: string; nominee_mobile: string; notes: string; customer_id: string | null;
  login: { status: 'invited' | 'active' | 'suspended' | 'deactivated'; username: string; code: string } | null;
}
export interface ChitCycle {
  id: string; group_id: string; month_no: number; month: IsoDate; due_date: IsoDate; auction_date: IsoDate; installment: Paise; selection: 'none' | 'planned' | 'confirmed'; member_id: string | null;
}
export interface ChitGroupPayment {
  id: string; group_id: string; member_id: string; cycle_id: string; amount: Paise; paid_on: IsoDate; method: ChitPayMode; reference: string; notes: string; status: 'active' | 'reversed'; reversal_reason: string; created_at: string;
}
export interface ChitRequest {
  id: string; group_id: string; member_id: string; cycle_id: string; alt_cycle_id: string | null; reason: string; remarks: string; terms_accepted_at: string; status: ChitRequestStatus; admin_remarks: string;
  decided_at: string | null; final_result: 'selected' | 'not_selected' | null; created_at: string;
  /** Why it cannot be approved now (worked out by the server); null = eligible. */
  block: string | null;
}
export interface ChitCalc { value: Paise; sharing: number; discount: Paise; commission: Paise; dividend_each: Paise; dividend_total: Paise; net_payout: Paise; left_over: Paise; rules: ChitRules }
export interface ChitResult {
  id: string; group_id: string; cycle_id: string; member_id: string; result_date: IsoDate; method: ChitMethod; discount: Paise; commission: Paise; dividend_total: Paise; dividend_each: Paise; dividend_members: string[];
  net_payout: Paise; calc: ChitCalc; remarks: string; status: 'draft' | 'published'; published_at: string | null; version: number; correction_reason: string; corrected_at: string | null;
  payout_status: 'pending' | 'paid'; payout_date: IsoDate | null; payout_method: ChitPayMode | ''; payout_reference: string;
}
export interface ChitGroup {
  id: string; name: string; code: string; description: string; chit_value: Paise; members_count: number; installment: Paise; months: number; start_date: IsoDate; end_date: IsoDate; due_day: number; auction_day: number;
  rules: ChitRules; terms: string; foreman_name: string; reg_status: 'not_provided' | 'registered' | 'exempt'; reg_number: string; reg_authority: string; reg_date: IsoDate | null; reg_commencement: string; reg_note: string;
  status: ChitGroupStatus; status_reason: string; activated_at: string | null; created_at: string;
  /** What still stops a draft from being activated. */
  blocks: string[];
  members: ChitMember[]; cycles: ChitCycle[]; payments: ChitGroupPayment[]; requests: ChitRequest[]; results: ChitResult[];
}
export interface ChitHistoryRow {
  id: number; entity: string; entity_id: string | null; action: string; detail: string; previous_status: string | null; new_status: string | null; old_row: Record<string, unknown> | null; new_row: Record<string, unknown> | null; actor: string; actor_kind: 'admin' | 'customer'; created_at: string;
}

export const SCHEME_LABEL: Record<ChitScheme, string> = { auction: 'Auction (bidding)', rotation: 'Fixed rotation', draw: 'Draw', custom: 'Custom scheme' };
export const METHOD_NAME: Record<ChitMethod, string> = { open_auction: 'Open auction', sealed_bid: 'Sealed bids', rotation: 'Rotation', draw: 'Draw', mutual: 'Agreed by members' };
export const CHIT_PAY_LABEL: Record<ChitPayMode, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', card: 'Card', other: 'Other' };
export const GROUP_STATUS: Record<ChitGroupStatus, { label: string; tone: Tone }> = { draft: { label: 'Draft', tone: 'info' }, active: { label: 'Active', tone: 'ok' }, completed: { label: 'Completed', tone: 'off' }, cancelled: { label: 'Cancelled', tone: 'bad' } };
export const REQUEST_STATUS: Record<ChitRequestStatus, { label: string; tone: Tone }> = {
  submitted: { label: 'Submitted', tone: 'warn' }, under_review: { label: 'Under review', tone: 'warn' }, approved: { label: 'Approved', tone: 'info' }, rejected: { label: 'Rejected', tone: 'bad' },
  waitlisted: { label: 'Waitlisted', tone: 'warn' }, withdrawn: { label: 'Withdrawn', tone: 'off' }, finalized: { label: 'Finalized', tone: 'ok' },
};
export type Tone = 'ok' | 'info' | 'warn' | 'bad' | 'off';
export const REQUEST_NOTICE = 'Submitting a lifting request does not guarantee chit allotment. The final decision will follow the applicable chit agreement and official scheme process.';

/** The ways of choosing a member that a scheme allows. */
export function methodsOf(scheme: ChitScheme): ChitMethod[] {
  return scheme === 'auction' ? ['open_auction', 'sealed_bid'] : scheme === 'rotation' ? ['rotation'] : scheme === 'draw' ? ['draw'] : ['open_auction', 'sealed_bid', 'rotation', 'draw', 'mutual'];
}

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
/** "Jan 2027" for "2027-01-01". */
export function monthName(d: IsoDate): string {
  return MONTH.format(new Date(`${d.slice(0, 7)}-01T00:00:00Z`));
}
const inr = (p: Paise) => `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(p / 100)}`;

/** The rules in plain words, for the member, the owner's review and the PDF. */
export function rulesText(r: ChitRules): string[] {
  const out = [`Member chosen by: ${SCHEME_LABEL[r.scheme_type].toLowerCase()}.`];
  out.push(r.discount_method === 'none' ? 'No discount.' : r.discount_method === 'fixed' ? `Discount: ${inr(r.discount_amount)} every month.` : `Discount: the winning bid${r.max_discount_bps ? `, up to ${r.max_discount_bps / 100}% of the chit value` : ''}.`);
  out.push(r.commission_type === 'none' ? 'No foreman’s commission.' : `Foreman’s commission: ${r.commission_type === 'percent' ? `${r.commission_bps / 100}% of the chit value` : `${inr(r.commission_amount)} every month`}.`);
  const who = r.dividend_to === 'all' ? 'all members' : 'members who have not lifted yet';
  if (r.dividend_method === 'none') out.push('No dividend.');
  else {
    out.push(r.dividend_method === 'manual' ? `Dividend: set by the foreman for each month, for ${who}.` : `Dividend: ${r.dividend_method === 'after_commission' ? 'discount less commission' : 'the full discount'}, shared equally by ${who}.`);
    out.push(r.dividend_use === 'paid_separately' ? 'Dividends are paid separately.' : `Dividends reduce the ${r.dividend_use === 'same_month' ? 'same' : 'next'} month’s instalment.`);
  }
  out.push(r.payout_method === 'manual' ? 'Payout: set by the foreman for each month.' : `Payout: chit value less discount${r.payout_method === 'less_discount_commission' ? ' and commission' : ''}.`);
  return out;
}

export function eligibilityText(r: ChitRules): string[] {
  return [
    ...(r.once ? ['Each member lifts once.'] : []),
    ...(r.min_paid ? [`At least ${r.min_paid} instalments paid.`] : []),
    ...(r.no_overdue ? ['No overdue instalments.'] : []),
    r.cutoff_days ? `Ask at least ${r.cutoff_days} days before the lifting date.` : 'Ask on or before the lifting date.',
    r.current_month ? 'The current month can be requested.' : 'Only future months can be requested.',
    ...(r.note ? [r.note] : []),
  ];
}

// ------------------------------------------------------------------ sums

/** One month's figures. The same rules as chit_calc() in the database; an error is a message. */
export function chitCalc(value: Paise, sharing: number, discount: Paise, rules: ChitRules, manualDividend: Paise | null, manualPayout: Paise | null): ChitCalc | { error: string } {
  const commission = rules.commission_type === 'percent' ? Math.round((value * rules.commission_bps) / 10_000) : rules.commission_type === 'fixed' ? rules.commission_amount : 0;
  if (!(discount >= 0 && discount < value)) return { error: 'The discount must be less than the chit value.' };
  if (rules.discount_method === 'none' && discount) return { error: 'This scheme has no discount.' };
  if (rules.discount_method === 'fixed' && discount !== rules.discount_amount) return { error: 'The discount of this scheme is fixed.' };
  if (rules.max_discount_bps && discount * 10_000 > value * rules.max_discount_bps) return { error: 'The discount is above this scheme’s limit.' };
  let each = 0;
  if (rules.dividend_method === 'manual') {
    if (manualDividend === null || manualDividend < 0) return { error: 'Enter the dividend for each member.' };
    each = manualDividend;
  } else if (rules.dividend_method !== 'none' && sharing > 0) {
    const pool = discount - (rules.dividend_method === 'after_commission' ? commission : 0);
    if (pool < 0) return { error: 'The discount is less than the foreman’s commission, so these rules give no dividend. Check the bid or the rules.' };
    each = Math.floor(Math.floor(pool / sharing) / rules.round_to) * rules.round_to;
  }
  const payout = rules.payout_method === 'less_discount' ? value - discount : rules.payout_method === 'less_discount_commission' ? value - discount - commission : manualPayout;
  if (payout === null || payout < 0) return { error: 'Enter the amount paid to the member.' };
  const left = value - payout - commission - each * sharing;
  if (left < 0) return { error: 'Payout, commission and dividends add up to more than the chit value.' };
  return { value, sharing, discount, commission, dividend_each: each, dividend_total: each * sharing, net_payout: payout, left_over: left, rules };
}

/** The months of a group, as made on activation. */
export function planCycles(g: Pick<ChitGroup, 'start_date' | 'months' | 'due_day' | 'auction_day' | 'installment'>): Omit<ChitCycle, 'id' | 'group_id'>[] {
  const first = `${g.start_date.slice(0, 7)}-01`;
  return Array.from({ length: g.months }, (_, i) => {
    const month = addMonthsIso(first, i);
    const on = (d: number) => maxIso(g.start_date, dateInMonth(month.slice(0, 7), d));
    return { month_no: i + 1, month, due_date: on(g.due_day), auction_date: on(g.auction_day), installment: g.installment, selection: 'none', member_id: null };
  });
}

export function endDate(start: IsoDate, months: number): IsoDate {
  return addDaysIso(addMonthsIso(start, months), -1);
}

type Money = Pick<ChitGroup, 'cycles' | 'payments' | 'results'>;

/** Dividend that lowers this member's instalment for this month (published results only). */
export function monthDividend(g: Money, member: string, c: Pick<ChitCycle, 'id' | 'month_no'>): Paise {
  return g.results.reduce((s, r) => {
    if (r.status !== 'published' || !r.dividend_members.includes(member)) return s;
    const from = g.cycles.find((x) => x.id === r.cycle_id)!;
    const use = r.calc.rules.dividend_use;
    return (use === 'same_month' && from.id === c.id) || (use === 'next_month' && from.month_no === c.month_no - 1) ? s + r.dividend_each : s;
  }, 0);
}
export function monthDue(g: Money, member: string, c: ChitCycle): Paise {
  return Math.max(0, c.installment - monthDividend(g, member, c));
}
export function monthPaid(g: Money, member: string, cycle: string): Paise {
  return g.payments.reduce((s, p) => (p.status === 'active' && p.member_id === member && p.cycle_id === cycle ? s + p.amount : s), 0);
}

export type ChitDueState = 'paid' | 'partly' | 'pending' | 'overdue' | 'upcoming';
export const DUE_LABEL: Record<ChitDueState, { label: string; tone: Tone }> = {
  paid: { label: 'Paid', tone: 'ok' }, partly: { label: 'Partly paid', tone: 'warn' }, pending: { label: 'Pending', tone: 'warn' }, overdue: { label: 'Overdue', tone: 'bad' }, upcoming: { label: 'Upcoming', tone: 'off' },
};
/** Overdue only after the grace days. A later month is upcoming until its own calendar month starts. */
export function dueStateOf(due: Paise, paid: Paise, dueDate: IsoDate, today: IsoDate, grace: number): ChitDueState {
  if (paid >= due) return 'paid';
  if (addDaysIso(dueDate, grace) < today) return 'overdue';
  if (paid > 0) return 'partly';
  return dueDate.slice(0, 7) <= today.slice(0, 7) ? 'pending' : 'upcoming';
}

/** Why the member may not ask for ('ask') or be approved for ('approve') the month; null = may. Same as chit_block(). */
export function chitBlock(g: ChitGroup, member: string, cycle: string, purpose: 'ask' | 'approve' | 'confirm', today: IsoDate): string | null {
  const c = g.cycles.find((x) => x.id === cycle)!;
  const r = g.rules;
  const published = g.results.filter((x) => x.status === 'published');
  const month = `${today.slice(0, 7)}-01`;
  if (g.status !== 'active') return 'This chit group is not active.';
  if (published.some((x) => x.cycle_id === c.id)) return 'The result of this month is final.';
  if (c.selection === 'confirmed' && (purpose === 'ask' || (purpose === 'approve' && c.member_id !== member))) return 'This month is already allotted.';
  if (c.month < month) return 'This month is over.';
  if (purpose === 'ask') {
    if (c.month === month && !r.current_month) return 'Requests for the current month are closed.';
    const last = addDaysIso(c.auction_date, -r.cutoff_days);
    if (today > last) return `Requests closed on ${+last.slice(8)} ${monthName(last)}.`;
  }
  if (r.once && published.some((x) => x.member_id === member)) return 'Already lifted in this group.';
  const rows = g.cycles.map((x) => ({ x, due: monthDue(g, member, x), paid: monthPaid(g, member, x.id) }));
  const n = rows.filter((q) => q.paid > 0 && q.paid >= q.due).length;
  if (n < r.min_paid) return `At least ${r.min_paid} instalments must be paid first (${n} paid).`;
  if (r.no_overdue && rows.some((q) => addDaysIso(q.x.due_date, r.grace_days) < today && q.paid < q.due)) return 'Overdue instalments must be paid first.';
  return null;
}

/** Members who share the dividend of a month won by `winner`. */
export function dividendMembers(g: ChitGroup, cycle: ChitCycle, winner: string): string[] {
  if (g.rules.dividend_to === 'all') return g.members.map((m) => m.id);
  const lifted = new Set(g.results.filter((r) => r.status === 'published' && g.cycles.find((c) => c.id === r.cycle_id)!.month_no < cycle.month_no).map((r) => r.member_id));
  return g.members.filter((m) => m.id !== winner && !lifted.has(m.id)).map((m) => m.id);
}

/** What still stops a draft from being activated. Same as chit_activation_blocks(). */
export function activationBlocks(g: ChitGroup): string[] {
  const out: string[] = [];
  if (g.members.length !== g.members_count) out.push(`Add all ${g.members_count} members (${g.members.length} added).`);
  if (g.installment * g.members_count !== g.chit_value && !g.rules.allow_mismatch) out.push('Members × monthly instalment must equal the chit value, or allow a different plan in the rules.');
  if (g.months !== g.members_count && !g.rules.allow_mismatch) out.push('The number of months must equal the number of members, or allow a different plan in the rules.');
  if (g.terms.length < 20) out.push('Write the terms and conditions.');
  if (g.reg_status === 'not_provided') out.push('Record the registration details, or why none are needed.');
  if (g.reg_status === 'registered' && !(g.reg_number && g.reg_authority && g.reg_date)) out.push('Enter the registration number, authority and date.');
  if (g.reg_status === 'exempt' && g.reg_note.length < 10) out.push('Say why this group needs no registration.');
  return out;
}

// ------------------------------------------------------------------ owner: ledgers and reports

export interface ChitDueRow { group: ChitGroup; member: ChitMember; cycle: ChitCycle; dividend: Paise; due: Paise; paid: Paise; left: Paise; state: ChitDueState }

/** Every member × month of a group. Cancelled groups owe nothing more. */
export function dueRows(g: ChitGroup, today: IsoDate): ChitDueRow[] {
  const paid = new Map<string, Paise>();
  for (const p of g.payments) if (p.status === 'active') paid.set(p.member_id + p.cycle_id, (paid.get(p.member_id + p.cycle_id) ?? 0) + p.amount);
  return g.cycles.flatMap((cycle) => g.members.map((member) => {
    const dividend = monthDividend(g, member.id, cycle);
    const due = Math.max(0, cycle.installment - dividend);
    const got = paid.get(member.id + cycle.id) ?? 0;
    return { group: g, member, cycle, dividend, due, paid: got, left: Math.max(0, due - got), state: dueStateOf(due, got, cycle.due_date, today, g.rules.grace_days) };
  }));
}

export interface ChitReport {
  groups: { total: number; active: number; completed: number; draft: number; cancelled: number };
  members: { total: number; active: number };
  collected: Paise; pending: Paise; overdue: Paise;
  months: { month: string; due: Paise; collected: Paise }[];
  rows: ChitDueRow[];
  payments: { group: ChitGroup; member: ChitMember; cycle: ChitCycle; payment: ChitGroupPayment }[];
  lifted: { group: ChitGroup; member: ChitMember; cycle: ChitCycle; result: ChitResult }[];
  requests: { group: ChitGroup; member: ChitMember; cycle: ChitCycle; request: ChitRequest }[];
}

/** Collected = money received in the range. Pending and overdue = instalments due in it, as they stand today. */
export function chitReport(all: readonly ChitGroup[], today: IsoDate, from: IsoDate, to: IsoDate): ChitReport {
  const inside = (d: string) => d >= from && d <= to;
  const live = all.filter((g) => g.status === 'active' || g.status === 'completed');
  const rows = live.flatMap((g) => dueRows(g, today)).filter((r) => inside(r.cycle.due_date));
  const look = (g: ChitGroup) => ({ m: new Map(g.members.map((m) => [m.id, m])), c: new Map(g.cycles.map((c) => [c.id, c])) });
  const payments: ChitReport['payments'] = [], lifted: ChitReport['lifted'] = [], requests: ChitReport['requests'] = [];
  for (const g of all) {
    const { m, c } = look(g);
    const of = (x: { member_id: string; cycle_id: string }) => ({ group: g, member: m.get(x.member_id)!, cycle: c.get(x.cycle_id)! });
    for (const payment of g.payments) if (payment.status === 'active' && inside(payment.paid_on)) payments.push({ ...of(payment), payment });
    for (const result of g.results) if (result.status === 'published' && inside(result.result_date)) lifted.push({ ...of(result), result });
    for (const request of g.requests) if (inside(request.created_at.slice(0, 10))) requests.push({ ...of(request), request });
  }
  const months = new Map<string, { due: Paise; collected: Paise }>();
  const at = (k: string) => months.get(k) ?? months.set(k, { due: 0, collected: 0 }).get(k)!;
  for (const r of rows) at(r.cycle.due_date.slice(0, 7)).due += r.due;
  for (const p of payments) at(p.payment.paid_on.slice(0, 7)).collected += p.payment.amount;
  const n = (s: ChitGroupStatus) => all.filter((g) => g.status === s).length;
  const sum = (l: readonly ChitDueRow[]) => l.reduce((s, r) => s + r.left, 0);
  return {
    groups: { total: all.length, active: n('active'), completed: n('completed'), draft: n('draft'), cancelled: n('cancelled') },
    members: { total: all.reduce((s, g) => s + g.members.length, 0), active: all.filter((g) => g.status === 'active').reduce((s, g) => s + g.members.length, 0) },
    collected: payments.reduce((s, p) => s + p.payment.amount, 0),
    pending: sum(rows.filter((r) => r.state === 'pending' || r.state === 'partly')), overdue: sum(rows.filter((r) => r.state === 'overdue')),
    months: [...months].map(([month, v]) => ({ month, ...v })).sort((a, b) => a.month.localeCompare(b.month)),
    rows, payments: payments.sort((a, b) => b.payment.paid_on.localeCompare(a.payment.paid_on)), lifted: lifted.sort((a, b) => b.result.result_date.localeCompare(a.result.result_date)),
    requests: requests.sort((a, b) => b.request.created_at.localeCompare(a.request.created_at)),
  };
}

/** "Name, mobile" lines or CSV with a header row, for importing members. */
export function parseMembers(text: string): { rows: Record<string, string>[]; error: string | null } {
  const lines = text.split(/\r?\n/).map(splitLine).filter((l) => l.some((c) => c.trim()));
  if (!lines.length) return { rows: [], error: 'Paste or choose a list first.' };
  const keys: Record<string, string> = { name: 'full_name', 'full name': 'full_name', member: 'full_name', mobile: 'mobile', phone: 'mobile', 'mobile number': 'mobile', email: 'email', address: 'address', 'member number': 'member_no', 'member no': 'member_no', 'member id': 'member_code', nominee: 'nominee_name', relation: 'nominee_relation', notes: 'notes' };
  const head = lines[0].map((c) => keys[c.trim().toLowerCase()] ?? '');
  const has = head.includes('full_name');
  const cols = has ? head : ['full_name', 'mobile', 'email'];
  const rows = (has ? lines.slice(1) : lines).map((l) => Object.fromEntries(cols.map((k, i) => [k, (l[i] ?? '').trim()] as const).filter(([k]) => k)));
  const bad = rows.findIndex((r) => !r['full_name']);
  return { rows, error: !rows.length ? 'No members found under the heading row.' : bad >= 0 ? `Line ${bad + (has ? 2 : 1)} has no name.` : null };
}
function splitLine(l: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  return [...out, cur];
}

// ------------------------------------------------------------------ what a member sees

export interface PortalChitResult {
  name: string; member_no: number; mine: boolean; result_date: IsoDate; method: ChitMethod; discount: Paise; dividend_each: Paise; net_payout: Paise; corrected_at: string | null;
  /** Only on the member's own result. */
  commission?: Paise; payout_status?: 'pending' | 'paid'; payout_date?: IsoDate | null; payout_reference?: string;
}
export interface PortalChitCycle {
  id: string; month_no: number; month: IsoDate; due_date: IsoDate; auction_date: IsoDate; installment: Paise; dividend: Paise; due: Paise; paid: Paise;
  selection: 'none' | 'planned' | 'confirmed'; chosen: { name: string; member_no: number; mine: boolean } | null;
  /** Why this month cannot be requested; null = it can. */
  block: string | null;
  result: PortalChitResult | null;
}
export type PortalChitPayment = Pick<ChitGroupPayment, 'id' | 'cycle_id' | 'amount' | 'paid_on' | 'method' | 'reference' | 'status' | 'reversal_reason' | 'created_at'>;
export type PortalChitRequest = Pick<ChitRequest, 'id' | 'cycle_id' | 'alt_cycle_id' | 'reason' | 'remarks' | 'status' | 'admin_remarks' | 'created_at' | 'decided_at' | 'final_result'>;
export interface PortalChit {
  group: Pick<ChitGroup, 'id' | 'name' | 'code' | 'description' | 'chit_value' | 'members_count' | 'installment' | 'months' | 'start_date' | 'end_date' | 'due_day' | 'auction_day' | 'status' | 'rules' | 'terms' | 'foreman_name' | 'reg_status' | 'reg_number' | 'reg_authority' | 'reg_date'>;
  member: Pick<ChitMember, 'id' | 'member_no' | 'member_code' | 'full_name' | 'joined_on' | 'nominee_name' | 'nominee_relation'>;
  cycles: PortalChitCycle[]; payments: PortalChitPayment[]; requests: PortalChitRequest[];
}

export interface ChitView {
  chit: PortalChit;
  months: { c: PortalChitCycle; left: Paise; state: ChitDueState }[];
  paidCount: number; pendingCount: number;
  totalPaid: Paise;
  /** Left to pay for months due up to the end of this month; `overdue` is part of it. */
  pending: Paise; overdue: Paise;
  next: { date: IsoDate; amount: Paise; month_no: number } | null;
  /** Instalments left until the end, before dividends still to come. */
  remaining: Paise;
  lifted: PortalChitCycle | null;
  nextLifting: PortalChitCycle | null;
  /** Months that can be requested now. */
  open: PortalChitCycle[];
}

export function chitView(chit: PortalChit, today: IsoDate): ChitView {
  const live = chit.group.status === 'active' || chit.group.status === 'completed';
  const months = chit.cycles.map((c) => ({ c, left: live ? Math.max(0, c.due - c.paid) : 0, state: dueStateOf(c.due, c.paid, c.due_date, today, chit.group.rules.grace_days) }));
  const unpaid = months.filter((m) => m.left > 0);
  const now = unpaid.filter((m) => m.state !== 'upcoming' && !(m.state === 'partly' && m.c.due_date.slice(0, 7) > today.slice(0, 7)));
  const next = unpaid.find((m) => m.c.due_date >= today) ?? null;
  const sum = (l: typeof months) => l.reduce((s, m) => s + m.left, 0);
  return {
    chit, months, paidCount: months.filter((m) => m.state === 'paid').length, pendingCount: unpaid.length, totalPaid: chit.cycles.reduce((s, c) => s + c.paid, 0),
    pending: sum(now), overdue: sum(unpaid.filter((m) => m.state === 'overdue')), next: next ? { date: next.c.due_date, amount: next.left, month_no: next.c.month_no } : null, remaining: sum(unpaid),
    lifted: chit.cycles.find((c) => c.result?.mine) ?? null, nextLifting: chit.group.status === 'active' ? chit.cycles.find((c) => !c.result && c.auction_date >= today) ?? null : null, open: chit.cycles.filter((c) => !c.block),
  };
}
