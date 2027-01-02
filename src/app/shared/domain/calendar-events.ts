/**
 * Every due date between two dates, built from the user's records, each marked paid / due /
 * overdue / upcoming from the payments linked to it. The calendar shows these; nothing here
 * is stored, so the calendar always reflects the latest bills, loans, policies and payments.
 */
import { Bill, BillCategory, BillPayment, BillTemplate, EmiPayment, InsurancePolicy, IsoDate, Loan, Paise, Reminder, Subscription, TileColor, Transaction, WarrantyCoverage, WarrantyProduct } from '../models/domain';
import { computeBillStatus, nextDueDate } from './bill-status';
import { billTitle, categoryOf, cyclesBetween } from './bills-manager';
import { BILL_TYPES } from './catalog';
import { addDays, addMonths, daysBetween, fromIsoDate, toIsoDate } from './dates';
import { firstEmiDate } from './loan-math';
import { providerTokens } from './payment-matching';
import { premiumSchedule } from './policy-schedule';
import { coverEnd } from './warranty';
import { VaultDeadline } from './personal-vault';

export type DueStatus = 'paid' | 'due' | 'overdue' | 'upcoming' | 'unknown';
export type DueKind = 'bill' | 'emi' | 'premium' | 'renewal' | 'subscription' | 'reminder' | 'warranty' | 'document' | 'lending' | 'chit' | 'medicine';

export interface DueEvent {
  id: string;
  date: IsoDate;
  kind: DueKind;
  entityId: string;
  title: string;
  subtitle: string;
  amount: Paise | null;
  status: DueStatus;
  /** Date of the payment that settled it, when known. */
  paidOn: IsoDate | null;
  icon: string;
  color: TileColor;
  link: string;
}

export interface CalendarInput {
  bills: readonly Bill[];
  billPayments: readonly BillPayment[];
  billCategories?: readonly BillCategory[];
  billTemplates?: readonly BillTemplate[];
  loans: readonly Loan[];
  policies: readonly InsurancePolicy[];
  subscriptions: readonly Subscription[];
  reminders: readonly Reminder[];
  /** EMIs the user marked paid / not paid (Loan screen or calendar). */
  emiPayments?: readonly EmiPayment[];
  transactions: readonly Transaction[];
  warranties?: readonly WarrantyProduct[];
  warrantyCoverages?: readonly WarrantyCoverage[];
  vaultDeadlines?: readonly VaultDeadline[];
}

/** Confirmed, not deleted. Items the app only guessed (status `suggested`, waiting in Review) are not due dates. */
const live = <T extends { deleted_at?: string | null; status?: string }>(rows: readonly T[]) => rows.filter((r) => !r.deleted_at && r.status !== 'rejected' && r.status !== 'suggested');

/** Status of an unpaid due date relative to today. `tracked`: payments for this item are being recorded. */
function openStatus(date: IsoDate, todayIso: IsoDate, tracked: boolean): DueStatus {
  if (date === todayIso) return 'due';
  if (date > todayIso) return 'upcoming';
  return tracked ? 'overdue' : 'unknown';
}

/**
 * Matches due dates to payments one-to-one: each payment settles the closest unmatched due
 * date within `windowDays`. Returns due date → payment date.
 */
export function matchPayments(dueDates: readonly IsoDate[], payments: readonly Transaction[], windowDays: number): Map<IsoDate, IsoDate> {
  const out = new Map<IsoDate, IsoDate>();
  const free = [...payments].sort((a, b) => a.txn_at.localeCompare(b.txn_at));
  for (const due of [...dueDates].sort()) {
    const d = fromIsoDate(due);
    let best = -1;
    let bestGap = Infinity;
    free.forEach((t, i) => {
      const gap = Math.abs(daysBetween(d, new Date(t.txn_at)));
      if (gap <= windowDays && gap < bestGap) {
        best = i;
        bestGap = gap;
      }
    });
    if (best >= 0) {
      out.set(due, toIsoDate(new Date(free[best].txn_at)));
      free.splice(best, 1);
    }
  }
  return out;
}

export function buildDueEvents(input: CalendarInput, from: Date, to: Date, today: Date = new Date()): DueEvent[] {
  const fromIso = toIsoDate(from);
  const toIso = toIsoDate(to);
  const todayIso = toIsoDate(today);
  const inRange = (d: IsoDate) => d >= fromIso && d <= toIso;
  const debits = input.transactions.filter((t) => t.direction === 'debit' && t.status !== 'rejected' && !t.deleted_at);
  const out: DueEvent[] = [];

  // Bills: the current due date with its payment status, plus projected future dates for recurring bills.
  // A paid recurring bill is rolled forward into a new bill row. Only the latest row per
  // provider projects future dates, so next month is never listed twice (once unpaid).
  const bills = live(input.bills).filter((b) => !b.cancelled_at);
  const billKey = (b: Bill) => `${b.bill_type}|${(b.provider ?? '').toLowerCase()}|${b.consumer_ref_last4 ?? ''}`;
  const latestDue = new Map<string, IsoDate>();
  for (const b of bills) if ((latestDue.get(billKey(b)) ?? '') < b.due_date) latestDue.set(billKey(b), b.due_date);
  for (const b of bills) {
    const view = computeBillStatus(b, input.billPayments, today);
    const meta = BILL_TYPES[b.bill_type];
    const color: TileColor = b.bill_type === 'electricity' ? 'red' : meta.color;
    const cat = b.category_id ? categoryOf(b, input.billCategories ?? []) : null;
    const base = { kind: 'bill' as const, entityId: b.id, title: b.name ? billTitle(b) : `${b.provider || meta.label} bill`, icon: cat?.icon ?? meta.icon, color: cat?.color ?? color, link: b.bill_type === 'credit_card' ? `/finance/bills/${b.id}` : `/bills/${b.id}` };
    const what = cat ? `${cat.name} · ` : '';
    if (inRange(b.due_date)) {
      const paid = view.status === 'paid';
      out.push({
        ...base,
        id: `b-${b.id}-${b.due_date}`,
        date: b.due_date,
        subtitle: what + (paid ? 'Paid' : view.status === 'partially_paid' ? 'Partly paid' : 'Bill due'),
        amount: paid ? b.expected_amount : Math.max(0, b.expected_amount - view.paidAmount),
        status: paid ? 'paid' : openStatus(b.due_date, todayIso, true),
        paidOn: null,
      });
    }
    let next = latestDue.get(billKey(b)) === b.due_date ? nextDueDate(b.due_date, b.recurrence) : null;
    for (let i = 0; next && next <= toIso && i < 60; i++, next = nextDueDate(next, b.recurrence)) {
      if (inRange(next)) out.push({ ...base, id: `b-${b.id}-${next}`, date: next, subtitle: 'Expected bill', amount: b.expected_amount, status: openStatus(next, todayIso, false), paidOn: null });
    }
  }

  // Recurring templates: the cycles whose bills are not created yet.
  for (const t of (input.billTemplates ?? []).filter((x) => !x.deleted_at && x.status === 'active')) {
    const cat = (input.billCategories ?? []).find((c) => c.id === t.category_id);
    const near = bills.filter((b) => b.template_id === t.id).map((b) => b.due_date);
    for (const c of cyclesBetween(t, t.generated_until, toIso)) {
      if (!inRange(c.due) || c.due < todayIso || near.includes(c.due)) continue;
      out.push({ id: `bt-${t.id}-${c.due}`, date: c.due, kind: 'bill', entityId: t.id, title: t.name, subtitle: `${cat ? `${cat.name} · ` : ''}Expected bill`, amount: t.amount || null, status: openStatus(c.due, todayIso, false), paidOn: null, icon: cat?.icon ?? 'receipt-outline', color: cat?.color ?? 'blue', link: '/bills/recurring' });
    }
  }

  // Loans: every EMI date of the term in range.
  for (const l of live(input.loans)) {
    const first = fromIsoDate(firstEmiDate(l));
    const dates: IsoDate[] = [];
    for (let i = 0; i < l.tenure_months; i++) {
      // Start from the 1st so a 31st EMI day never overflows into the next month.
      const d = new Date(first.getFullYear(), first.getMonth() + i, 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(l.emi_day, last));
      const iso = toIsoDate(d);
      if (iso > toIso) break;
      dates.push(iso);
    }
    const pays = debits.filter((t) => t.linked_loan_id === l.id);
    const marks = new Map((input.emiPayments ?? []).filter((p) => p.loan_id === l.id && !p.deleted_at).map((p) => [p.installment_no, p.paid] as const));
    const matched = matchPayments(dates.filter((_, i) => !marks.has(i + 1)), pays, 15);
    for (const d of dates.filter(inRange)) {
      const mark = marks.get(dates.indexOf(d) + 1);
      const paid = mark === true || (mark === undefined && matched.has(d));
      const paidOn = mark === true ? null : mark === undefined ? (matched.get(d) ?? null) : null;
      out.push({
        id: `l-${l.id}-${d}`,
        date: d,
        kind: 'emi',
        entityId: l.id,
        title: `${l.lender} EMI`,
        subtitle: paid ? (mark === true ? 'Marked paid' : 'EMI paid') : mark === false ? 'Marked not paid' : 'Loan EMI',
        amount: l.emi_amount,
        status: paid ? 'paid' : openStatus(d, todayIso, pays.length > 0 || mark === false),
        paidOn,
        icon: 'home-outline',
        color: 'amber',
        link: `/finance/loans/${l.id}`,
      });
    }
  }

  // Policies: every premium date (savings plans), else the renewal date (health / vehicle cover).
  for (const p of live(input.policies)) {
    const pays = debits.filter((t) => t.linked_policy_id === p.id);
    const schedule = premiumSchedule(p, pays, today);
    const link = `/finance/policies/${p.id}`;
    if (schedule) {
      const window = p.premium_frequency === 'monthly' ? 12 : 30;
      const matched = matchPayments(schedule.dueDates, pays, window);
      for (const d of schedule.dueDates.filter(inRange)) {
        const paidOn = matched.get(d) ?? null;
        out.push({ id: `p-${p.id}-${d}`, date: d, kind: 'premium', entityId: p.id, title: `${p.plan_name} premium`, subtitle: paidOn ? 'Premium paid' : p.insurer, amount: p.premium, status: paidOn ? 'paid' : openStatus(d, todayIso, pays.length > 0), paidOn, icon: 'shield-checkmark-outline', color: 'violet', link });
      }
      if (schedule.maturity && inRange(schedule.maturity)) {
        out.push({ id: `pm-${p.id}`, date: schedule.maturity, kind: 'renewal', entityId: p.id, title: `${p.plan_name} matures`, subtitle: p.insurer, amount: p.sum_insured, status: schedule.maturity <= todayIso ? 'paid' : 'upcoming', paidOn: null, icon: 'ribbon-outline', color: 'green', link });
      }
    } else if (p.renewal_date && inRange(p.renewal_date)) {
      const renewal = p.renewal_date;
      // A premium paid in the 45 days before the renewal date counts as renewed.
      const paid = pays.find((t) => {
        const gap = daysBetween(new Date(t.txn_at), fromIsoDate(renewal));
        return gap >= -7 && gap <= 45;
      });
      out.push({ id: `pr-${p.id}-${renewal}`, date: renewal, kind: 'renewal', entityId: p.id, title: `${p.plan_name} renewal`, subtitle: paid ? 'Renewed' : p.insurer, amount: p.premium, status: paid ? 'paid' : openStatus(renewal, todayIso, true), paidOn: paid ? toIsoDate(new Date(paid.txn_at)) : null, icon: 'shield-checkmark-outline', color: 'green', link });
    }
  }

  // Subscriptions: each renewal from the next one onward.
  const step: Record<Subscription['cycle'], (d: Date) => Date> = { weekly: (d) => addDays(d, 7), monthly: (d) => addMonths(d, 1), quarterly: (d) => addMonths(d, 3), yearly: (d) => addMonths(d, 12) };
  for (const s of live(input.subscriptions).filter((x) => x.active)) {
    const tokens = providerTokens(s.service);
    for (let d = fromIsoDate(s.next_renewal), i = 0; toIsoDate(d) <= toIso && i < 120; i++, d = step[s.cycle](d)) {
      const iso = toIsoDate(d);
      if (!inRange(iso)) continue;
      const paid = debits.find((t) => Math.abs(daysBetween(d, new Date(t.txn_at))) <= 3 && Math.abs(t.amount - s.amount) <= Math.max(100, s.amount * 0.02) && tokens.some((tok) => `${t.counterparty} ${t.description}`.toLowerCase().includes(tok)));
      out.push({ id: `s-${s.id}-${iso}`, date: iso, kind: 'subscription', entityId: s.id, title: `${s.service} renewal`, subtitle: paid ? 'Renewed' : 'Subscription', amount: s.amount, status: paid ? 'paid' : openStatus(iso, todayIso, false), paidOn: paid ? toIsoDate(new Date(paid.txn_at)) : null, icon: 'repeat-outline', color: 'blue', link: '/finance/policies' });
    }
  }

  // Personal reminders.
  for (const r of input.reminders.filter((x) => x.entity_type === 'personal' && !x.deleted_at && inRange(x.due_date))) {
    out.push({ id: `r-${r.id}`, date: r.due_date, kind: 'reminder', entityId: r.id, title: r.title, subtitle: r.done ? 'Done' : r.subtitle, amount: r.amount, status: r.done ? 'paid' : openStatus(r.due_date, todayIso, true), paidOn: null, icon: 'notifications-outline', color: 'teal', link: '/tabs/calendar' });
  }

  // Warranties: the last day of cover (own warranty or extended / AMC, whichever ends last).
  for (const w of (input.warranties ?? []).filter((x) => !x.deleted_at)) {
    const end = coverEnd(w, input.warrantyCoverages ?? []);
    if (!end || !inRange(end)) continue;
    out.push({ id: `w-${w.id}-${end}`, date: end, kind: 'warranty', entityId: w.id, title: `${w.name} warranty ends`, subtitle: w.warranty_provider || w.brand || 'Warranty', amount: null, status: end === todayIso ? 'due' : end > todayIso ? 'upcoming' : 'unknown', paidOn: null, icon: 'shield-half-outline', color: 'orange', link: `/warranties/${w.id}` });
  }

  // Personal Vault: document expiry dates (passport, licence, PUC, insurance, rent agreement...).
  for (const v of input.vaultDeadlines ?? []) {
    if (!inRange(v.date)) continue;
    out.push({ id: `v-${v.key}-${v.date}`, date: v.date, kind: 'document', entityId: v.documentId ?? v.entityId ?? '', title: `${v.title} expires`, subtitle: v.kind, amount: null, status: v.date === todayIso ? 'due' : v.date > todayIso ? 'upcoming' : 'unknown', paidOn: null, icon: 'document-lock-outline', color: 'violet', link: v.link });
  }

  const order: Record<DueStatus, number> = { overdue: 0, due: 1, upcoming: 2, unknown: 3, paid: 4 };
  return out.sort((a, b) => a.date.localeCompare(b.date) || order[a.status] - order[b.status] || a.title.localeCompare(b.title));
}
