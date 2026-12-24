/**
 * Rental Manager rules. Pure, so billing can be tested without a database.
 *
 * Hierarchy: property → units → agreements → tenants (many-to-many) → rent dues → payments.
 * One due per agreement and billing period, keyed by `period_key`, so generating dues again
 * (a retry, a second device) inserts nothing new. Payments reach dues only through allocations:
 *   outstanding = total due − total allocated (a payment is never counted twice).
 * Reference payments (UPI / bank) wait unallocated until the owner verifies them by hand;
 * nothing here claims to check a bank.
 *
 * Dates are ISO 'YYYY-MM-DD' strings handled as UTC calendar days, so time zones never shift them.
 */
import {
  AgreementTenant, IsoDate, Paise, PaymentAllocation, RentDue, RentPayment, RentRevision, RentalAgreement,
} from '../models/domain';

/** Dues are created this many days before their due date. */
export const DUE_HORIZON_DAYS = 10;
/** Safety cap on periods generated in one pass (≈ 50 years monthly). */
const MAX_PERIODS = 600;

// ------------------------------------------------------------------ calendar days

function parts(iso: IsoDate): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return [y, m, d];
}

/** Builds an ISO date; out-of-range months and days roll over (month 13 → next January). */
export function isoOf(y: number, m: number, d: number): IsoDate {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function plusDays(iso: IsoDate, n: number): IsoDate {
  const [y, m, d] = parts(iso);
  return isoOf(y, m, d + n);
}

/** Whole days from a to b (b − a). */
export function dayDiff(a: IsoDate, b: IsoDate): number {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

const minIso = (a: IsoDate, b: IsoDate) => (a < b ? a : b);
const maxIso = (a: IsoDate, b: IsoDate) => (a > b ? a : b);

/**
 * The due date in a month for a due day. When the month is too short (31 in February):
 * `last_day` uses the month's last day, `next_month_first` the 1st of the next month.
 */
export function dueDateFor(y: number, m: number, day: number, fallback: RentalAgreement['month_end_fallback'] = 'last_day'): IsoDate {
  const dim = daysInMonth(y, m);
  if (day <= dim) return isoOf(y, m, day);
  return fallback === 'next_month_first' ? isoOf(y, m + 1, 1) : isoOf(y, m, dim);
}

/** Same day `k` months after an anchor date, clamped to the month's last day (31 Jan → 29 Feb in a leap year). */
function anchoredMonth(anchor: IsoDate, k: number): IsoDate {
  const [y, m, d] = parts(anchor);
  const target = new Date(Date.UTC(y, m - 1 + k, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth() + 1;
  return isoOf(ty, tm, Math.min(d, daysInMonth(ty, tm)));
}

// ------------------------------------------------------------------ billing periods

export interface RentPeriod {
  key: string;
  start: IsoDate;
  end: IsoDate;
  due: IsoDate;
  rent: Paise;
  /** Billed for part of a period (move-in or move-out mid-period, daily proration). */
  partial: boolean;
}

/** The day billing starts: the later of the start date and the first billing date. */
export function billingStart(a: Pick<RentalAgreement, 'start_date' | 'first_billing_date'>): IsoDate {
  return a.first_billing_date ? maxIso(a.start_date, a.first_billing_date) : a.start_date;
}

/** The last day rent is owed: the earlier of the end date and the day the agreement was ended. */
export function billingStop(a: Pick<RentalAgreement, 'end_date' | 'ended_on'>): IsoDate | null {
  if (a.end_date && a.ended_on) return minIso(a.end_date, a.ended_on);
  return a.end_date ?? a.ended_on ?? null;
}

/** Rent for a period that starts on `on`: the latest revision effective by then, else the agreement's rent. */
export function rentOn(a: Pick<RentalAgreement, 'monthly_rent'>, revisions: readonly Pick<RentRevision, 'effective_date' | 'monthly_rent' | 'deleted_at'>[], on: IsoDate): Paise {
  let best: { effective_date: IsoDate; monthly_rent: Paise } | null = null;
  for (const r of revisions) {
    if (r.deleted_at || r.effective_date > on) continue;
    if (!best || r.effective_date >= best.effective_date) best = r;
  }
  return best ? best.monthly_rent : a.monthly_rent;
}

export type BillingTerms = Pick<RentalAgreement,
  'id' | 'status' | 'monthly_rent' | 'billing_frequency' | 'billing_cycle_type' | 'rent_due_day' | 'month_end_fallback'
  | 'start_date' | 'end_date' | 'first_billing_date' | 'proration' | 'ended_on'>;

/**
 * Billing periods whose due date falls on or before `until`, oldest first.
 * - monthly + calendar_month: 1st–last of each month; due on `rent_due_day` (month-end fallback).
 *   A move-in mid-month makes a short first period, never due before it starts.
 * - monthly + move_in_date: periods run from the move-in day each month; due on the period's first day.
 * - weekly: 7-day periods from billing start; due on the period's first day.
 * Partial periods (move-in / move-out) are prorated by days when `proration` is 'daily', else billed in full.
 * Drafts bill nothing.
 */
export function periodsFor(a: BillingTerms, revisions: readonly Pick<RentRevision, 'effective_date' | 'monthly_rent' | 'deleted_at'>[], until: IsoDate): RentPeriod[] {
  if (a.status === 'draft' || a.monthly_rent <= 0) return [];
  const first = billingStart(a);
  const stop = billingStop(a);
  if (stop && stop < first) return [];
  const out: RentPeriod[] = [];

  for (let k = 0; k < MAX_PERIODS; k++) {
    let fullStart: IsoDate;
    let fullEnd: IsoDate;
    let due: IsoDate;
    if (a.billing_frequency === 'weekly') {
      fullStart = plusDays(first, 7 * k);
      fullEnd = plusDays(fullStart, 6);
      due = fullStart;
    } else if (a.billing_cycle_type === 'move_in_date') {
      fullStart = anchoredMonth(first, k);
      fullEnd = plusDays(anchoredMonth(first, k + 1), -1);
      due = fullStart;
    } else {
      const [fy, fm] = parts(first);
      const ms = isoOf(fy, fm + k, 1);
      const [y, m] = parts(ms);
      fullStart = ms;
      fullEnd = isoOf(y, m, daysInMonth(y, m));
      due = dueDateFor(y, m, a.rent_due_day, a.month_end_fallback);
    }
    const start = maxIso(fullStart, first);
    if (stop && start > stop) break;
    const end = stop ? minIso(fullEnd, stop) : fullEnd;
    due = maxIso(due, start);
    if (due > until) break;

    const fullRent = rentOn(a, revisions, start);
    const fullDays = dayDiff(fullStart, fullEnd) + 1;
    const days = dayDiff(start, end) + 1;
    const partial = days < fullDays;
    const rent = partial && a.proration === 'daily' ? Math.round((fullRent * days) / fullDays) : fullRent;
    out.push({ key: periodKey(a.id, start), start, end, due, rent, partial });
  }
  return out;
}

export function periodKey(agreementId: string, start: IsoDate): string {
  return `${agreementId}:${start}`;
}

/** Periods that still need a due row: up to today + horizon, skipping keys that already exist. */
export function missingPeriods(a: BillingTerms, revisions: readonly RentRevision[], existingKeys: ReadonlySet<string>, today: IsoDate, horizonDays = DUE_HORIZON_DAYS): RentPeriod[] {
  if (a.status !== 'active' && a.status !== 'ended') return [];
  return periodsFor(a, revisions, plusDays(today, horizonDays)).filter(p => !existingKeys.has(p.key));
}

// ------------------------------------------------------------------ dues and payments

/** What a due asks for. Waived and cancelled dues ask for nothing. */
export function dueTotal(d: Pick<RentDue, 'rent_amount' | 'late_fee' | 'adjustment' | 'status'>): Paise {
  if (d.status !== 'open') return 0;
  return Math.max(0, d.rent_amount + d.late_fee + d.adjustment);
}

/** Allocations that still count: not reversed, not deleted. */
export function liveAllocations<T extends Pick<PaymentAllocation, 'reversed_at' | 'deleted_at'>>(list: readonly T[]): T[] {
  return list.filter(x => !x.reversed_at && !x.deleted_at);
}

/** Paid towards each due, from live allocations. */
export function paidByDue(allocations: readonly PaymentAllocation[]): Map<string, Paise> {
  const m = new Map<string, Paise>();
  for (const x of liveAllocations(allocations)) m.set(x.due_id, (m.get(x.due_id) ?? 0) + x.amount);
  return m;
}

/** Allocated from each payment, from live allocations. */
export function allocatedByPayment(allocations: readonly PaymentAllocation[]): Map<string, Paise> {
  const m = new Map<string, Paise>();
  for (const x of liveAllocations(allocations)) m.set(x.payment_id, (m.get(x.payment_id) ?? 0) + x.amount);
  return m;
}

export type DueState = 'paid' | 'partial' | 'overdue' | 'due' | 'upcoming' | 'waived';

export function dueState(d: Pick<RentDue, 'rent_amount' | 'late_fee' | 'adjustment' | 'status' | 'due_date'>, paid: Paise, today: IsoDate, graceDays = 0): DueState {
  if (d.status !== 'open') return 'waived';
  const total = dueTotal(d);
  if (paid >= total) return 'paid';
  if (today > plusDays(d.due_date, graceDays)) return 'overdue';
  if (paid > 0) return 'partial';
  return today >= d.due_date ? 'due' : 'upcoming';
}

export const DUE_STATE_LABEL: Record<DueState, string> = {
  paid: 'Paid', partial: 'Part paid', overdue: 'Overdue', due: 'Due', upcoming: 'Upcoming', waived: 'Waived',
};

/**
 * Late fee the terms suggest for an unpaid due. Only shown to the owner, who adds it if they want;
 * the app never adds a late fee by itself.
 */
export function suggestedLateFee(a: Pick<RentalAgreement, 'late_fee_type' | 'late_fee_amount' | 'late_fee_percent_bps' | 'grace_days'>, due: Pick<RentDue, 'due_date'>, outstanding: Paise, today: IsoDate): Paise {
  if (outstanding <= 0 || a.late_fee_type === 'none') return 0;
  const lateDays = dayDiff(plusDays(due.due_date, a.grace_days), today);
  if (lateDays <= 0) return 0;
  switch (a.late_fee_type) {
    case 'flat': return a.late_fee_amount;
    case 'per_day': return a.late_fee_amount * lateDays;
    case 'percent': return Math.round((outstanding * a.late_fee_percent_bps) / 10000);
    default: return 0;
  }
}

export interface OpenDue { id: string; due_date: IsoDate; outstanding: Paise }

/** Oldest due first; whatever is left over stays unallocated (an advance). */
export function allocatePayment(amount: Paise, dues: readonly OpenDue[]): { allocations: { due_id: string; amount: Paise }[]; unallocated: Paise } {
  let left = Math.max(0, amount);
  const allocations: { due_id: string; amount: Paise }[] = [];
  const sorted = [...dues].filter(d => d.outstanding > 0).sort((a, b) => a.due_date.localeCompare(b.due_date));
  for (const d of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, d.outstanding);
    allocations.push({ due_id: d.id, amount: take });
    left -= take;
  }
  return { allocations, unallocated: left };
}

/** A payment counts once it is active and not rejected; reference payments count once verified. */
export function paymentCounts(p: Pick<RentPayment, 'status' | 'verification' | 'deleted_at'>): boolean {
  return !p.deleted_at && p.status === 'active' && p.verification === 'verified';
}

export interface AgreementBalance {
  /** Sum of what the dues ask for. */
  totalDue: Paise;
  /** Sum of live allocations to those dues. */
  allocated: Paise;
  /** totalDue − allocated. */
  outstanding: Paise;
  /** Sum of counted payments. */
  received: Paise;
  /** Received but not yet allocated to a due (advance). */
  unallocated: Paise;
  /** Reference payments waiting for the owner to verify. */
  pending: Paise;
}

export function agreementBalance(dues: readonly RentDue[], allocations: readonly PaymentAllocation[], payments: readonly RentPayment[]): AgreementBalance {
  const live = dues.filter(d => !d.deleted_at);
  const dueIds = new Set(live.map(d => d.id));
  const counted = payments.filter(paymentCounts);
  const countedIds = new Set(counted.map(p => p.id));
  const allocs = liveAllocations(allocations).filter(x => dueIds.has(x.due_id) && countedIds.has(x.payment_id));
  const totalDue = live.reduce((s, d) => s + dueTotal(d), 0);
  const allocated = allocs.reduce((s, x) => s + x.amount, 0);
  const received = counted.reduce((s, p) => s + p.amount, 0);
  const pending = payments.filter(p => !p.deleted_at && p.status === 'active' && p.verification === 'unverified').reduce((s, p) => s + p.amount, 0);
  return { totalDue, allocated, outstanding: Math.max(0, totalDue - allocated), received, unallocated: Math.max(0, received - allocated), pending };
}

// ------------------------------------------------------------------ tenants and shares

export interface TenantShare { tenant_id: string; share: Paise | null }

/** Tenants on the agreement on a day (occupancy covers it). */
export function tenantsOn<T extends Pick<AgreementTenant, 'occupancy_start' | 'occupancy_end' | 'deleted_at'>>(links: readonly T[], on: IsoDate): T[] {
  return links.filter(l => !l.deleted_at && l.occupancy_start <= on && (!l.occupancy_end || l.occupancy_end >= on));
}

/**
 * Each tenant's share of a period's rent. Joint: everyone owes the whole (share null).
 * Equal: split evenly, the remainder going to the primary tenant. Custom: the agreed amount or percentage.
 */
export function splitShares(total: Paise, type: RentalAgreement['responsibility_type'], links: readonly Pick<AgreementTenant, 'tenant_id' | 'is_primary' | 'rent_share_amount' | 'rent_share_bps'>[]): TenantShare[] {
  if (!links.length) return [];
  if (type === 'joint') return links.map(l => ({ tenant_id: l.tenant_id, share: null }));
  if (type === 'equal') {
    const each = Math.floor(total / links.length);
    const rest = total - each * links.length;
    const primary = Math.max(0, links.findIndex(l => l.is_primary));
    return links.map((l, i) => ({ tenant_id: l.tenant_id, share: each + (i === primary ? rest : 0) }));
  }
  return links.map(l => ({
    tenant_id: l.tenant_id,
    share: l.rent_share_bps != null ? Math.round((total * l.rent_share_bps) / 10000) : l.rent_share_amount ?? 0,
  }));
}

/** A custom split must use one kind of share and add up to the whole rent (or 100%). */
export function customSplitError(rent: Paise, links: readonly Pick<AgreementTenant, 'rent_share_amount' | 'rent_share_bps'>[]): string | null {
  if (!links.length) return 'Add at least one tenant.';
  const byBps = links.every(l => l.rent_share_bps != null);
  const byAmount = links.every(l => l.rent_share_amount != null);
  if (byBps) {
    const sum = links.reduce((s, l) => s + (l.rent_share_bps ?? 0), 0);
    return sum === 10000 ? null : `Shares add up to ${sum / 100}%, not 100%.`;
  }
  if (byAmount) {
    const sum = links.reduce((s, l) => s + (l.rent_share_amount ?? 0), 0);
    return sum === rent ? null : 'Share amounts must add up to the monthly rent.';
  }
  return 'Give every tenant a share, all as amounts or all as percentages.';
}

/** Counted payments by tenant (payments without a tenant are left out). */
export function paidByTenant(payments: readonly RentPayment[]): Map<string, Paise> {
  const m = new Map<string, Paise>();
  for (const p of payments) if (paymentCounts(p) && p.tenant_id) m.set(p.tenant_id, (m.get(p.tenant_id) ?? 0) + p.amount);
  return m;
}

// ------------------------------------------------------------------ checks

export function agreementError(a: Pick<RentalAgreement,
  'monthly_rent' | 'rent_due_day' | 'start_date' | 'end_date' | 'first_billing_date' | 'grace_days' | 'late_fee_type' | 'late_fee_amount' | 'late_fee_percent_bps' | 'deposit_amount' | 'deposit_received'>): string | null {
  if (!(a.monthly_rent > 0)) return 'Enter the rent.';
  if (!a.start_date) return 'Choose the start date.';
  if (a.end_date && a.end_date < a.start_date) return 'The end date is before the start date.';
  if (a.first_billing_date && a.first_billing_date < a.start_date) return 'Billing cannot start before the agreement.';
  if (!(a.rent_due_day >= 1 && a.rent_due_day <= 31)) return 'The due day must be 1 to 31.';
  if (!(a.grace_days >= 0 && a.grace_days <= 60)) return 'Grace days must be 0 to 60.';
  if (a.deposit_received > a.deposit_amount && a.deposit_amount > 0) return 'Deposit received is more than the deposit.';
  if (a.late_fee_type === 'percent' && !(a.late_fee_percent_bps > 0)) return 'Enter the late fee percentage.';
  if ((a.late_fee_type === 'flat' || a.late_fee_type === 'per_day') && !(a.late_fee_amount > 0)) return 'Enter the late fee amount.';
  return null;
}

/** A reference payment needs its transaction ID; amounts must be positive. */
export function paymentError(p: Pick<RentPayment, 'amount' | 'entry_type' | 'txn_reference' | 'payment_date'>): string | null {
  if (!(p.amount > 0)) return 'Enter the amount received.';
  if (!p.payment_date) return 'Choose the payment date.';
  if (p.entry_type === 'reference' && !p.txn_reference.trim()) return 'Enter the UPI / bank reference ID.';
  return null;
}

/** Months this agreement has run (for tenure labels). */
export function monthsBetween(from: IsoDate, to: IsoDate): number {
  const [fy, fm, fd] = parts(from);
  const [ty, tm, td] = parts(to);
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
}
