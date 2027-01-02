/**
 * Customer portal rules: what a tenant, borrower or chit member sees, their statements and their reminders.
 * Pure, and built on the same rent and interest rules the owner's screens use, so both sides
 * always show the same balance. The reminder job runs this file too (see
 * scripts/build-portal-rules.mjs), so it must not import anything from Angular or Capacitor.
 */
import {
  IsoDate, LendingPayment, LendingRateChange, LendingRecord, Paise, RentalAgreement, RentalPropertyType, RentDue, RentPayment, RentRevision,
} from '../models/domain';
import { emiSchedule, ledger, LedgerRow, LendingSummary, periodsFrom, summarise } from './lending';
import { ChitView, chitView, PortalChit } from './chit-group';
import { addMonthsIso } from './day-math';
import { dayDiff, DueState, dueState, dueTotal, missingPeriods, periodsFor, plusDays, rentOn, RentPeriod, splitShares } from './rentals';

export type CustomerRole = 'tenant' | 'borrower' | 'chit';
export type CustomerStatus = 'invited' | 'active' | 'suspended' | 'deactivated';
export type ReceiptKind = 'rent' | 'loan' | 'chit';
export type ReceiptStatus = 'valid' | 'void' | 'replaced';

export interface OwnerContact { name: string; phone: string; address: string; signature: string }

export type PortalDue = Pick<RentDue, 'id' | 'period_start' | 'period_end' | 'due_date' | 'rent_amount' | 'late_fee' | 'adjustment' | 'status'> & {
  /** Paid by everyone on the agreement. */
  paid: Paise;
};

export type PortalRentPayment = Pick<RentPayment, 'id' | 'payment_date' | 'amount' | 'payment_mode' | 'txn_reference' | 'bank_name' | 'upi_app' | 'verification' | 'status' | 'reversal_reason' | 'created_at'> & {
  remarks: string;
  allocations: { due_id: string; amount: Paise }[];
};

export interface PortalAgreement {
  agreement: Pick<RentalAgreement, 'id' | 'status' | 'monthly_rent' | 'deposit_amount' | 'deposit_received' | 'billing_frequency' | 'billing_cycle_type' | 'rent_due_day' | 'month_end_fallback'
    | 'start_date' | 'end_date' | 'first_billing_date' | 'grace_days' | 'late_fee_type' | 'late_fee_amount' | 'late_fee_percent_bps' | 'proration' | 'responsibility_type' | 'ended_on'>;
  property: { name: string; type: RentalPropertyType; address: string };
  unit: { code: string; house_number: string; floor: number | null; bedrooms: number | null; bathrooms: number | null; area_sqft: number | null };
  stay: { from: IsoDate; to: IsoDate | null; primary: boolean; share_amount: Paise | null; share_bps: number | null; tenants: number };
  revisions: Pick<RentRevision, 'effective_date' | 'monthly_rent' | 'deleted_at'>[];
  dues: PortalDue[];
  payments: PortalRentPayment[];
}

export type PortalLoanPayment = Pick<LendingPayment, 'id' | 'kind' | 'paid_on' | 'amount' | 'principal_part' | 'interest_part' | 'method' | 'reference' | 'created_at'> & { remarks: string };

export interface PortalLoan {
  record: Pick<LendingRecord, 'id' | 'kind' | 'principal' | 'rate_bps' | 'method' | 'frequency' | 'start_date' | 'due_date' | 'schedule' | 'tenure_months' | 'closed_on'>;
  rates: Pick<LendingRateChange, 'effective_date' | 'rate_bps'>[];
  payments: PortalLoanPayment[];
}

export interface PortalReceiptRow {
  id: string; kind: ReceiptKind; payment_id: string; receipt_no: string; status: ReceiptStatus; status_reason: string; issued_at: string; amount: Paise; date: IsoDate;
}

export interface PortalCustomer {
  id: string; code: string; name: string; mobile: string; email: string; username: string;
  roles: CustomerRole[]; status: CustomerStatus;
  prefs: { rent: boolean; loan: boolean; payments: boolean; chit?: boolean };
  owner: OwnerContact;
  agreements: PortalAgreement[];
  loans: PortalLoan[];
  /** Missing from a server that does not have chit groups yet. */
  chits?: PortalChit[];
  receipts: PortalReceiptRow[];
}

// ------------------------------------------------------------------ rent

export interface PortalDueView { due: PortalDue; total: Paise; paid: Paise; outstanding: Paise; state: DueState }

export interface RentView {
  ag: PortalAgreement;
  place: string;
  /** Rent per month (or week) today. */
  rent: Paise;
  /** This tenant's part of it; null when the rent is owed jointly or by them alone. */
  share: Paise | null;
  /** Newest month first. */
  dues: PortalDueView[];
  /** Fallen due and not paid. */
  pending: Paise;
  /** The part of `pending` past its grace days. */
  overdue: Paise;
  paid: Paise;
  next: { date: IsoDate; amount: Paise } | null;
}

export function placeOf(a: PortalAgreement): string {
  return `${a.property.name} · ${a.unit.code}`;
}

export function rentView(ag: PortalAgreement, today: IsoDate): RentView {
  const a = ag.agreement;
  const dues = ag.dues
    .map((due) => {
      const total = dueTotal(due);
      return { due, total, paid: due.paid, outstanding: Math.max(0, total - due.paid), state: dueState(due, due.paid, today, a.grace_days) };
    })
    .sort((x, y) => y.due.period_start.localeCompare(x.due.period_start));
  const fallen = dues.filter((d) => d.due.due_date <= today);
  const rent = rentOn(a, ag.revisions, today);
  const left = !!ag.stay.to && ag.stay.to < today;
  // The next month may not have a due yet (they are made 10 days ahead): work it out.
  const ahead = [...dues].reverse().find((d) => d.due.due_date > today && d.outstanding > 0);
  const known = new Set(ag.dues.map((d) => d.period_start));
  const planned = left || a.status !== 'active' ? undefined : periodsFor(a, ag.revisions, plusDays(today, 62)).find((p) => p.due > today && !known.has(p.start) && (!ag.stay.to || p.start <= ag.stay.to));
  return {
    ag, place: placeOf(ag), rent, share: shareOf(ag, rent), dues,
    pending: sum(fallen, (d) => d.outstanding),
    overdue: sum(fallen.filter((d) => d.state === 'overdue'), (d) => d.outstanding),
    paid: sum(dues, (d) => Math.min(d.paid, d.total)),
    next: ahead ? { date: ahead.due.due_date, amount: ahead.outstanding } : planned ? { date: planned.due, amount: planned.rent } : null,
  };
}

function shareOf(ag: PortalAgreement, rent: Paise): Paise | null {
  const type = ag.agreement.responsibility_type;
  const n = Math.max(1, ag.stay.tenants);
  if (type === 'joint' || n === 1) return null;
  const me = { tenant_id: 'me', is_primary: ag.stay.primary, rent_share_amount: ag.stay.share_amount, rent_share_bps: ag.stay.share_bps };
  if (type === 'custom') return splitShares(rent, 'custom', [me])[0].share;
  // Equal split: the remainder goes to the primary tenant, whoever that is.
  const others = Array.from({ length: n - 1 }, (_, i) => ({ tenant_id: String(i), is_primary: !me.is_primary && i === 0, rent_share_amount: null, rent_share_bps: null }));
  return splitShares(rent, 'equal', [me, ...others])[0].share;
}

// ------------------------------------------------------------------ loans

export interface LoanView {
  loan: PortalLoan;
  sum: LendingSummary;
  /** Principal repaid, 0–100. */
  progress: number;
  last: PortalLoanPayment | null;
}

export function loanSummary(loan: PortalLoan, today: IsoDate): LendingSummary {
  return summarise(loan.record as LendingRecord, loan.payments, loan.rates, today);
}

export function loanView(loan: PortalLoan, today: IsoDate): LoanView {
  const s = loanSummary(loan, today);
  const given = Math.max(1, s.state.disbursed);
  return {
    loan, sum: s, progress: s.status === 'settled' ? 100 : Math.min(100, Math.floor((s.state.principalReceived / given) * 100)),
    last: loan.payments.filter((p) => p.kind === 'payment').sort((a, b) => b.paid_on.localeCompare(a.paid_on) || b.created_at.localeCompare(a.created_at))[0] ?? null,
  };
}

/** The latest repayment date that has come (≤ today), from the loan's schedule. */
export function lastLoanDue(rec: PortalLoan['record'], today: IsoDate): IsoDate | null {
  let last: IsoDate | null = null;
  const take = (d: IsoDate | null) => { if (d && d <= today && (!last || d > last)) last = d; };
  if (rec.schedule === 'emi') emiSchedule(rec as LendingRecord).forEach((r) => take(r.due));
  if (rec.schedule === 'monthly_interest') {
    const months = Math.floor(periodsFrom(rec.start_date, today, 'monthly') + 1e-9);
    if (months > 0) take(addMonthsIso(rec.start_date, months));
  }
  take(rec.due_date);
  return last;
}

// ------------------------------------------------------------------ dashboard

export interface Upcoming { kind: ReceiptKind; title: string; date: IsoDate; amount: Paise; link: string }
export interface RecentPayment { kind: ReceiptKind; id: string; title: string; date: IsoDate; amount: Paise; counts: boolean; status: 'paid' | 'checking' | 'rejected' | 'reversed' }

export interface PortalOverview {
  tenant: boolean;
  borrower: boolean;
  chitMember: boolean;
  rents: RentView[];
  loans: LoanView[];
  chits: ChitView[];
  monthlyRent: Paise;
  pendingRent: Paise;
  overdueRent: Paise;
  rentPaid: Paise;
  nextRent: { date: IsoDate; amount: Paise } | null;
  originalLoan: Paise;
  outstandingLoan: Paise;
  pendingInterest: Paise;
  overdueLoan: Paise;
  nextLoan: { date: IsoDate; amount: Paise } | null;
  upcoming: Upcoming[];
  recent: RecentPayment[];
}

export function paymentStatus(p: Pick<RentPayment, 'status' | 'verification'>): RecentPayment['status'] {
  if (p.status === 'reversed') return 'reversed';
  return p.verification === 'verified' ? 'paid' : p.verification === 'rejected' ? 'rejected' : 'checking';
}

export function portalOverview(customers: readonly PortalCustomer[], today: IsoDate): PortalOverview {
  const rents = customers.flatMap((c) => c.agreements).map((a) => rentView(a, today));
  const loans = customers.flatMap((c) => c.loans).map((l) => loanView(l, today));
  const chits = customers.flatMap((c) => c.chits ?? []).map((c) => chitView(c, today));
  const current = rents.filter((r) => r.ag.agreement.status === 'active' && (!r.ag.stay.to || r.ag.stay.to >= today));
  const open = loans.filter((l) => l.sum.status !== 'settled');
  const upcoming: Upcoming[] = [
    ...current.filter((r) => r.next).map((r) => ({ kind: 'rent' as const, title: `Rent · ${r.place}`, date: r.next!.date, amount: r.next!.amount, link: `/portal/rent/${r.ag.agreement.id}` })),
    ...open.filter((l) => l.sum.nextDue && l.sum.nextDue >= today).map((l) => ({ kind: 'loan' as const, title: 'Loan repayment', date: l.sum.nextDue!, amount: l.sum.nextAmount, link: `/portal/loans/${l.loan.record.id}` })),
    ...chits.filter((v) => v.next).map((v) => ({ kind: 'chit' as const, title: `Chit · ${v.chit.group.name}`, date: v.next!.date, amount: v.next!.amount, link: `/portal/chits/${v.chit.group.id}` })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const recent: RecentPayment[] = [
    ...rents.flatMap((r) => r.ag.payments.map((p) => ({ kind: 'rent' as const, id: p.id, title: r.place, date: p.payment_date, amount: p.amount, counts: paymentStatus(p) === 'paid', status: paymentStatus(p) }))),
    ...loans.flatMap((l) => l.loan.payments.filter((p) => p.kind === 'payment').map((p) => ({ kind: 'loan' as const, id: p.id, title: 'Loan repayment', date: p.paid_on, amount: p.amount, counts: true, status: 'paid' as const }))),
    ...chits.flatMap((v) => v.chit.payments.map((p) => ({ kind: 'chit' as const, id: p.id, title: v.chit.group.name, date: p.paid_on, amount: p.amount, counts: p.status === 'active', status: p.status === 'active' ? ('paid' as const) : ('reversed' as const) }))),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const first = (k: ReceiptKind) => upcoming.find((u) => u.kind === k) ?? null;
  return {
    tenant: customers.some((c) => c.roles.includes('tenant')), borrower: customers.some((c) => c.roles.includes('borrower')), chitMember: customers.some((c) => c.roles.includes('chit')), rents, loans, chits,
    monthlyRent: sum(current, (r) => r.rent), pendingRent: sum(rents, (r) => r.pending), overdueRent: sum(rents, (r) => r.overdue), rentPaid: sum(rents, (r) => r.paid), nextRent: first('rent'),
    originalLoan: sum(open, (l) => l.sum.state.disbursed), outstandingLoan: sum(open, (l) => l.sum.state.principalOutstanding), pendingInterest: sum(open, (l) => l.sum.state.interestPending),
    overdueLoan: sum(open, (l) => l.sum.overdueAmount), nextLoan: first('loan'), upcoming, recent,
  };
}

// ------------------------------------------------------------------ statements

export interface RentStatement {
  from: IsoDate; to: IsoDate; opening: Paise; charged: Paise; paid: Paise;
  /** Paid by other tenants on the same agreement towards the months in the range. */
  others: Paise;
  /** Negative = paid in advance. */
  closing: Paise;
  overdue: Paise;
  months: PortalDueView[];
  payments: PortalRentPayment[];
}

/** Rent that fell due and payments received in a date range; closing = opening + rent − paid. */
export function rentStatement(ag: PortalAgreement, from: IsoDate, to: IsoDate): RentStatement {
  const mine = new Map<string, Paise>();
  const counted = ag.payments.filter((p) => paymentStatus(p) === 'paid');
  for (const p of counted) for (const x of p.allocations) mine.set(x.due_id, (mine.get(x.due_id) ?? 0) + x.amount);
  const othersOn = (d: PortalDue) => Math.max(0, d.paid - (mine.get(d.id) ?? 0));
  const before = ag.dues.filter((d) => d.due_date < from);
  const within = ag.dues.filter((d) => d.due_date >= from && d.due_date <= to);
  const opening = sum(before, (d) => dueTotal(d) - othersOn(d)) - sum(counted.filter((p) => p.payment_date < from), (p) => p.amount);
  const payments = counted.filter((p) => p.payment_date >= from && p.payment_date <= to).sort((a, b) => a.payment_date.localeCompare(b.payment_date));
  const charged = sum(within, dueTotal);
  const paid = sum(payments, (p) => p.amount);
  const others = sum(within, othersOn);
  // Month states as they are today: what was paid later has been paid.
  const months = within.map((due) => ({ due, total: dueTotal(due), paid: due.paid, outstanding: Math.max(0, dueTotal(due) - due.paid), state: dueState(due, due.paid, to, ag.agreement.grace_days) }))
    .sort((a, b) => a.due.due_date.localeCompare(b.due.due_date));
  return { from, to, opening, charged, paid, others, closing: opening + charged - paid - others, overdue: sum(months.filter((m) => m.state === 'overdue'), (m) => m.outstanding), months, payments };
}

export interface LoanStatement {
  from: IsoDate; to: IsoDate; original: Paise; openingPrincipal: Paise; openingInterest: Paise;
  given: Paise; principalRepaid: Paise; interestCharged: Paise; interestPaid: Paise;
  principal: Paise; interestPending: Paise; closing: Paise; rows: LedgerRow[];
}

/** One loan over a date range, from the same day-by-day ledger as the owner's screens. */
export function loanStatement(loan: PortalLoan, from: IsoDate, to: IsoDate): LoanStatement {
  const rec = loan.record as LendingRecord;
  const started = from > rec.start_date;
  const open = started ? ledger(rec, loan.payments, loan.rates, plusDays(from, -1)) : null;
  const end = ledger(rec, loan.payments, loan.rates, to);
  return {
    from, to, original: rec.principal,
    openingPrincipal: open?.principalOutstanding ?? 0, openingInterest: open?.interestPending ?? 0,
    given: end.disbursed - (open?.disbursed ?? 0), principalRepaid: end.principalReceived - (open?.principalReceived ?? 0),
    interestCharged: end.interestAccrued - (open?.interestAccrued ?? 0), interestPaid: end.interestReceived - (open?.interestReceived ?? 0),
    principal: end.principalOutstanding, interestPending: end.interestPending, closing: end.totalDue,
    rows: end.rows.filter((r) => r.date >= from && r.date <= to),
  };
}

// ------------------------------------------------------------------ reminders

export interface ReminderSettings { days_before: number[]; on_due_day: boolean; overdue_every: number }
export interface PlannedNotice { kind: 'rent_upcoming' | 'rent_due' | 'rent_overdue' | 'loan_upcoming' | 'loan_due' | 'loan_overdue' | 'chit_upcoming' | 'chit_due' | 'chit_overdue' | 'chit_lifting'; key: string; title: string; body: string; link: string }

/** Overdue reminders stop after this many. */
export const MAX_OVERDUE_NOTICES = 10;
const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayLabel = (d: IsoDate) => DAY.format(new Date(`${d}T00:00:00Z`));

/**
 * The reminders due for one customer today. Each has a key made of the due and the stage, so
 * running again (an hour later, or twice at once) adds nothing, and a missed day is caught up.
 * Texts carry no amounts: they appear on lock screens.
 */
export function remindersFor(c: Pick<PortalCustomer, 'id' | 'agreements' | 'loans' | 'chits'>, s: ReminderSettings, today: IsoDate): PlannedNotice[] {
  const out: PlannedNotice[] = [];
  const add = (kind: ReceiptKind, ref: string, due: IsoDate, graceDays: number, partly: boolean, what: string, link: string) => {
    const days = dayDiff(today, due);
    const tail = `${partly ? 'Part of it is paid; the rest is due' : 'Due'} ${dayLabel(due)}. Open Nexora to see the amount.`;
    const name = kind === 'rent' ? 'Rent' : kind === 'chit' ? 'Chit instalment' : 'Loan repayment';
    if (days > 0) {
      const stage = [...s.days_before].sort((a, b) => a - b).find((n) => n >= days);
      if (stage) out.push({ kind: `${kind}_upcoming`, key: `${c.id}:${ref}:before:${stage}`, title: `${name} due ${days === 1 ? 'tomorrow' : `in ${days} days`}`, body: `${what}. ${tail}`, link });
      return;
    }
    if (days === 0) {
      if (s.on_due_day) out.push({ kind: `${kind}_due`, key: `${c.id}:${ref}:today`, title: `${name} due today`, body: `${what}. ${tail}`, link });
      return;
    }
    const late = -days - graceDays;
    if (late <= 0 || s.overdue_every <= 0) return;
    const nth = Math.floor((late - 1) / s.overdue_every);
    if (nth < MAX_OVERDUE_NOTICES) out.push({ kind: `${kind}_overdue`, key: `${c.id}:${ref}:late:${nth}`, title: `${name} overdue`, body: `${what}. ${tail}`, link });
  };

  for (const ag of c.agreements) {
    const v = rentView(ag, today);
    const unpaid = v.dues.filter((d) => d.outstanding > 0 && d.due.status === 'open').reverse();
    // Several late months make one reminder, for the newest: an old debt whose reminders have
    // stopped must not silence the months after it.
    const late = unpaid.filter((d) => d.state === 'overdue').at(-1);
    for (const d of unpaid) if (d.state !== 'overdue' || d === late) add('rent', `rent:${d.due.id}`, d.due.due_date, ag.agreement.grace_days, d.paid > 0, v.place, `/portal/rent/${ag.agreement.id}`);
  }
  for (const loan of c.loans) {
    const sm = loanSummary(loan, today);
    if (sm.status === 'settled') continue;
    const link = `/portal/loans/${loan.record.id}`;
    const last = lastLoanDue(loan.record, today);
    if (last && (sm.overdueAmount > 0 || sm.nextDue === last)) add('loan', `loan:${loan.record.id}:${last}`, last, 0, false, 'Your loan', link);
    if (sm.nextDue && sm.nextDue > today) add('loan', `loan:${loan.record.id}:${sm.nextDue}`, sm.nextDue, 0, false, 'Your loan', link);
  }
  for (const chit of c.chits ?? []) {
    if (chit.group.status !== 'active' && chit.group.status !== 'completed') continue;
    const v = chitView(chit, today);
    const link = `/portal/chits/${chit.group.id}`;
    const unpaid = v.months.filter((m) => m.left > 0);
    const late = unpaid.filter((m) => m.state === 'overdue').at(-1);
    for (const m of unpaid) if (m.state !== 'overdue' || m === late) add('chit', `chit:${chit.member.id}:${m.c.id}`, m.c.due_date, chit.group.rules.grace_days, m.c.paid > 0, chit.group.name, `${link}?tab=payments`);
    const l = v.nextLifting;
    const days = l ? dayDiff(today, l.auction_date) : 0;
    const stage = l && [0, ...s.days_before].sort((a, b) => a - b).find((n) => n >= days);
    if (l && stage !== undefined) out.push({ kind: 'chit_lifting', key: `${c.id}:chitlift:${l.id}:${stage}`, title: `Lifting date ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`, body: `${chit.group.name}, ${dayLabel(l.auction_date)}. Open Nexora for the schedule.`, link: `${link}?tab=upcoming` });
  }
  return out;
}

/** Months the owner's app has not billed yet (it may not have been opened): same rule as the app. */
export function periodsToBill(ag: PortalAgreement, today: IsoDate): RentPeriod[] {
  const id = ag.agreement.id;
  return missingPeriods(ag.agreement, ag.revisions as RentRevision[], new Set(ag.dues.map((d) => `${id}:${d.period_start}`)), today);
}

function sum<T>(list: readonly T[], f: (x: T) => number): number {
  return list.reduce((s, x) => s + f(x), 0);
}
