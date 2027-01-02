import { InsurancePolicy, IsoDate, Loan, Paise, Reminder, ReminderEntity, Subscription, WarrantyCoverage, WarrantyProduct } from '../models/domain';
import { BillView, isOpen } from './bill-status';
import { addDays, fromIsoDate, toIsoDate } from './dates';
import { reminderDedupeKey } from './dedupe';
import { nextEmiDate } from './loan-math';
import { formatInr } from './money';
import { coverEnd } from './warranty';
import { VaultDeadline } from './personal-vault';

export type ReminderDraft = Omit<Reminder, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'>;

interface Source {
  entity_type: ReminderEntity;
  entity_id: string;
  title: string;
  subtitle: string;
  amount: Paise | null;
  due: IsoDate;
  /** Extra lead days for this item (credit card bills also remind 1 day before). */
  extraLeads?: number[];
  /** This item's own lead days, used instead of the user's general setting (warranties). */
  leads?: readonly number[];
  /** Replaces entity_id in the dedupe key when one record has several dates (a vehicle's insurance and PUC). */
  keyId?: string;
}

/**
 * Builds reminder drafts for every open commitment, one per configured lead time
 * (e.g. 3 days before and on the due date). Each draft carries a dedupe key; the
 * database's unique(user_id, dedupe_key) makes re-running this idempotent.
 */
export function buildReminderDrafts(
  input: {
    bills: readonly BillView[];
    loans: readonly Loan[];
    policies: readonly InsurancePolicy[];
    subscriptions: readonly Subscription[];
    warranties?: readonly WarrantyProduct[];
    warrantyCoverages?: readonly WarrantyCoverage[];
    vaultDeadlines?: readonly VaultDeadline[];
  },
  leadDays: readonly number[],
  today: Date = new Date(),
  remindHour = 9,
): ReminderDraft[] {
  const sources: Source[] = [];

  for (const v of input.bills) {
    if (!isOpen(v.status) || v.bill.status === 'rejected') continue;
    if (v.bill.remind_on === false) continue;
    const card = v.bill.bill_type === 'credit_card';
    const own = v.bill.remind_days;
    const minDue = card && v.bill.min_due && v.paidAmount < v.bill.min_due ? v.bill.min_due - v.paidAmount : null;
    sources.push({
      entity_type: 'bill',
      entity_id: v.bill.id,
      title: card ? `${v.bill.provider} payment due` : v.bill.name || `${v.bill.provider} bill`,
      subtitle: card ? (minDue ? `Total due · minimum ${formatInr(minDue)} to avoid late fee` : 'Credit card bill') : v.bill.amount_estimated ? 'Estimated amount · bill payment' : 'Bill payment',
      amount: v.bill.expected_amount - v.paidAmount,
      due: v.bill.due_date,
      extraLeads: card ? [1] : undefined,
      // "After due date" reminds on the 1st, 3rd and 7th day after it while the bill is unpaid.
      leads: own ? own.flatMap((d) => (d < 0 ? [-1, -3, -7] : [d])) : undefined,
      // A changed amount is a new reminder, so the phone never shows the old one.
      keyId: v.bill.category_id ? `${v.bill.id}:${v.bill.expected_amount - v.paidAmount}` : undefined,
    });
  }
  for (const l of input.loans) {
    const due = nextEmiDate(l, today);
    if (!due || l.status !== 'confirmed') continue;
    sources.push({ entity_type: 'emi', entity_id: l.id, title: `${l.lender} EMI`, subtitle: 'Loan EMI', amount: l.emi_amount, due });
  }
  for (const p of input.policies) {
    const due = p.renewal_date ?? p.expiry_date;
    if (!due || p.status !== 'confirmed') continue;
    sources.push({ entity_type: 'policy', entity_id: p.id, title: `${p.plan_name} renewal`, subtitle: p.insurer, amount: p.premium, due });
  }
  for (const s of input.subscriptions) {
    if (!s.active || s.status !== 'confirmed') continue;
    sources.push({ entity_type: 'subscription', entity_id: s.id, title: `${s.service} renewal`, subtitle: 'Subscription', amount: s.amount, due: s.next_renewal });
  }

  for (const w of input.warranties ?? []) {
    const end = coverEnd(w, input.warrantyCoverages ?? []);
    if (!end || !w.reminders_on || w.deleted_at || !w.reminder_days.length) continue;
    sources.push({ entity_type: 'warranty', entity_id: w.id, title: `${w.name} warranty ends`, subtitle: `Cover ends ${end.split('-').reverse().join('-')}`, amount: null, due: end, leads: w.reminder_days });
  }

  // Personal Vault: no document numbers or names of people in the notification, only the kind.
  for (const v of input.vaultDeadlines ?? []) {
    if (!v.remindersOn || !v.reminderDays.length) continue;
    const id = v.documentId ?? v.entityId;
    if (!id) continue;
    sources.push({ entity_type: 'vault', entity_id: id, title: `${v.kind} expires`, subtitle: `Personal Vault · ${v.date.split('-').reverse().join('-')}`, amount: null, due: v.date, leads: v.reminderDays, keyId: v.key });
  }

  const todayIso = toIsoDate(today);
  const drafts: ReminderDraft[] = [];
  const seen = new Set<string>();
  for (const s of sources) {
    for (const lead of [...new Set([...(s.leads ?? leadDays), ...(s.extraLeads ?? [])])]) {
      const remindDate = addDays(fromIsoDate(s.due), -lead);
      const remindIso = toIsoDate(remindDate);
      if (remindIso < todayIso) continue;
      const key = reminderDedupeKey(s.entity_type, s.keyId ?? s.entity_id, s.due, lead);
      if (seen.has(key)) continue;
      seen.add(key);
      remindDate.setHours(remindHour, 0, 0, 0);
      drafts.push({
        entity_type: s.entity_type,
        entity_id: s.entity_id,
        title: lead < 0 ? `${s.title} is overdue` : s.title,
        subtitle: s.subtitle,
        amount: s.amount,
        remind_at: remindDate.toISOString(),
        due_date: s.due,
        done: false,
        dedupe_key: key,
      });
    }
  }
  return drafts.sort((a, b) => a.remind_at.localeCompare(b.remind_at));
}
