import { computed, inject, Injectable } from '@angular/core';
import { DataError, DataGateway } from '../../../core/data/data-gateway';
import { DataStore } from '../../../core/state/data-store';
import { BillView, computeBillStatus, isOpen } from '../../../shared/domain/bill-status';
import {
  billTitle, billTotals, categoryOf, createUntil, cycleAmount, cycleKey, cyclesBetween, dailyMonths, defaultCategoryRows, entryAmount, frequencyLabel, isOverdue, missingCycles, missingDays,
  moneyCategoryFor, monthEnd, monthOf, monthStart, payModeOf, pendingOf, typeForCategory,
} from '../../../shared/domain/bills-manager';
import { atNowOn, monthLabel, fromIsoDate } from '../../../shared/domain/dates';
import { addDaysIso, maxIso, todayIso } from '../../../shared/domain/day-math';
import { formatInr } from '../../../shared/domain/money';
import { canAutoMatch } from '../../../shared/domain/payment-matching';
import { Bill, BillCategory, BillDailyEntry, BillPayment, BillPayMethod, BillTemplate, FinanceAuditEntry, IsoDate, NewRow, Paise, Transaction, Uuid } from '../../../shared/models/domain';
import { CalendarService } from '../../calendar/calendar.service';
import { FinanceFilesService } from '../../money/shared/finance-files.service';
import { LinkResult, PAY_CASH, PaymentLinkService, PaySource } from '../../money/shared/payment-link.service';
import { BillsService } from '../bills.service';
import { seriesKey } from '../consumer-numbers.service';

export interface BillPaymentInput {
  amount: Paise;
  paidOn: IsoDate;
  method: BillPayMethod;
  /** Bank account id, cash, or not recorded in Daily Money. */
  source: PaySource;
  reference: string;
  notes: string;
  /** A transaction already in Daily Money that is this payment: linked, never added again. */
  transaction?: Transaction | null;
  /** The real bill amount, when the bill only had an estimate. */
  billAmount?: Paise | null;
  dailyEntryId?: Uuid | null;
}

export interface EntryInput {
  date: IsoDate;
  quantity: number;
  unitPrice: Paise;
  vendor: string;
  notes: string;
}

export interface PaymentRow {
  payment: BillPayment;
  view: BillView;
}

const invalid = (m: string) => new DataError(m, 'validation');

/**
 * Bills Manager: household bills, recurring templates, daily items and payments. Bills and
 * payments are the app's existing ones (calendar, reminders, SMS reading and AI chat use the same
 * rows). Every payment is linked to one expense in Daily Money. Nothing is marked paid by itself:
 * a bill is paid only when the payments recorded on it add up to its amount.
 */
@Injectable({ providedIn: 'root' })
export class BillsManagerService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly bills = inject(BillsService);
  private readonly links = inject(PaymentLinkService);
  private readonly files = inject(FinanceFilesService);
  private readonly calendar = inject(CalendarService);

  readonly loading = computed(() => this.store.bills.loading() || this.store.billCategories.loading());
  readonly error = computed(() => this.store.bills.error() ?? this.store.billPayments.error() ?? this.store.billCategories.error() ?? this.store.billTemplates.error());

  readonly categories = computed(() => this.store.billCategories.items().filter((c) => !c.deleted_at));
  readonly activeCategories = computed(() => this.categories().filter((c) => c.active));
  readonly templates = computed(() => this.store.billTemplates.items().filter((t) => !t.deleted_at));
  readonly dailyTemplates = computed(() => this.templates().filter((t) => t.frequency === 'daily'));

  /** Household bills. Card statements stay in Cards: what was bought is already counted as spending. */
  readonly views = computed<BillView[]>(() => this.all().filter((v) => v.bill.bill_type !== 'credit_card'));
  readonly cardViews = computed<BillView[]>(() => this.all().filter((v) => v.bill.bill_type === 'credit_card'));
  private readonly all = computed<BillView[]>(() => {
    const pays = new Map<string, BillPayment[]>();
    for (const p of this.store.billPayments.items()) pays.set(p.bill_id, [...(pays.get(p.bill_id) ?? []), p]);
    const now = new Date();
    return this.store.bills
      .items()
      .filter((b) => !b.deleted_at && b.status === 'confirmed')
      .map((b) => computeBillStatus(b, pays.get(b.id) ?? [], now))
      .sort((a, b) => a.bill.due_date.localeCompare(b.bill.due_date));
  });

  readonly overdue = computed(() => this.views().filter(isOverdue));
  readonly upcoming = computed(() => this.views().filter((v) => isOpen(v.status) && v.daysToDue >= 0));
  /** Bills from before Bills Manager that repeat on their own when paid. */
  readonly simpleRepeating = computed(() => {
    const latest = new Map<string, Bill>();
    for (const { bill: b } of this.views()) if (b.recurrence !== 'none' && !b.template_id && !b.cancelled_at) latest.set(seriesKey(b), b);
    return [...latest.values()];
  });
  /** Confirmed payments of bills that still exist, newest first. */
  readonly payments = computed<PaymentRow[]>(() => {
    const byId = new Map(this.views().map((v) => [v.bill.id, v]));
    return this.store.billPayments
      .items()
      .filter((p) => !p.deleted_at && p.confirmed && byId.has(p.bill_id))
      .map((payment) => ({ payment, view: byId.get(payment.bill_id)! }))
      .sort((a, b) => b.payment.paid_at.localeCompare(a.payment.paid_at));
  });

  async load(force = false): Promise<void> {
    await Promise.all([
      this.bills.load(force), this.store.billCategories.load(force), this.store.billTemplates.load(force), this.store.billEntries.load(force),
      this.store.categories.load(), this.links.load(), this.files.load().catch(() => undefined),
    ]);
    await this.ensureCategories();
  }

  /** Opens the module: loads everything, then adds the bills and days that are due. */
  async open(force = false): Promise<void> {
    await this.load(force);
    await this.run().catch(() => 0);
  }

  // ---------------------------------------------------------------- reading

  view(id: string): BillView | undefined {
    return this.all().find((v) => v.bill.id === id);
  }
  template(id: string | null | undefined): BillTemplate | undefined {
    return id ? this.templates().find((t) => t.id === id) : undefined;
  }
  category(b: Pick<Bill, 'category_id' | 'bill_type'>): BillCategory | null {
    return categoryOf(b, this.categories());
  }
  paymentsOf(billId: string): BillPayment[] {
    return this.store.billPayments
      .items()
      .filter((p) => p.bill_id === billId && !p.deleted_at)
      .sort((a, b) => b.paid_at.localeCompare(a.paid_at));
  }
  month(ym: string): BillView[] {
    return this.views().filter((v) => monthOf(v.bill.due_date) === ym);
  }
  totals(ym: string) {
    return billTotals(this.month(ym));
  }
  providers(): string[] {
    return [...new Set(this.views().map((v) => v.bill.provider).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }

  /** "January 2027", or the cycle's dates for weekly and custom bills. */
  period(b: Bill): string {
    const t = this.template(b.template_id);
    const from = b.billing_date ?? b.due_date;
    if (t && t.frequency !== 'daily' && t.frequency !== 'monthly') return `${frequencyLabel(t)} · from ${from.split('-').reverse().join('-')}`;
    return monthLabel(fromIsoDate(from));
  }

  /** The database's change history of a bill and its payments (also deleted ones), newest first. */
  async audit(billId: string): Promise<FinanceAuditEntry[]> {
    const opts = { orderBy: 'at', ascending: false, limit: 500 };
    const [own, pays] = await Promise.all([
      this.gateway.select<FinanceAuditEntry>('finance_audit', { ...opts, eq: { table_name: 'bills', row_id: billId } }),
      this.gateway.select<FinanceAuditEntry>('finance_audit', { ...opts, eq: { table_name: 'bill_payments' } }),
    ]);
    return [...own, ...pays.filter((r) => (r.new_row ?? r.old_row)?.['bill_id'] === billId)].sort((a, b) => b.at.localeCompare(a.at));
  }

  // ---------------------------------------------------------------- categories

  private seeding: Promise<void> | null = null;

  /** One at a time: start-up and the Bills screen can both ask at the same moment. */
  private ensureCategories(): Promise<void> {
    return (this.seeding ??= this.addDefaults().finally(() => (this.seeding = null)));
  }

  private async addDefaults(): Promise<void> {
    if (this.store.billCategories.status() !== 'ready') return;
    const have = new Set(this.store.billCategories.items().map((c) => c.slug));
    const missing = defaultCategoryRows().filter((c) => !have.has(c.slug));
    if (!missing.length) return;
    try {
      const added = await this.gateway.insertMany('bill_categories', missing, 'user_id,slug');
      this.store.billCategories.addSaved(added);
      // Another phone added some of them first.
      if (added.length < missing.length) await this.store.billCategories.load(true);
    } catch {
      /* offline: added next time */
    }
  }

  private checkName(name: string, except?: string): string {
    const n = name.trim();
    if (!n) throw invalid('Enter a category name.');
    if (this.categories().some((c) => c.id !== except && c.name.toLowerCase() === n.toLowerCase())) throw invalid(`You already have a category called "${n}".`);
    return n;
  }

  async saveCategory(id: string | null, v: Pick<BillCategory, 'name' | 'icon' | 'color' | 'description' | 'active'>): Promise<BillCategory> {
    const row = { ...v, name: this.checkName(v.name, id ?? undefined), description: v.description.trim() };
    return id ? this.store.billCategories.patch(id, row) : this.store.billCategories.add({ ...row, slug: null, sort_order: 100 + this.categories().length });
  }

  categoryUse(id: string): number {
    return this.views().filter((v) => v.bill.category_id === id).length + this.templates().filter((t) => t.category_id === id).length;
  }

  /** Own categories only; their bills move to "Other Bills". */
  async removeCategory(c: BillCategory): Promise<void> {
    if (c.slug) throw invalid('Built-in categories can be switched off, not deleted.');
    const other = this.categories().find((x) => x.slug === 'other')?.id ?? null;
    for (const t of this.templates().filter((x) => x.category_id === c.id)) await this.store.billTemplates.patch(t.id, { category_id: other });
    for (const v of this.views().filter((x) => x.bill.category_id === c.id)) await this.store.bills.patch(v.bill.id, { category_id: other });
    await this.store.billCategories.remove(c.id);
  }

  // ---------------------------------------------------------------- bills

  async addBill(row: NewRow<'bills'>): Promise<Bill> {
    const b = await this.store.bills.add(row);
    void this.reschedule();
    return b;
  }

  /** Changes this bill only, never its template. */
  async updateBill(bill: Bill, patch: Partial<NewRow<'bills'>>): Promise<void> {
    const paid = this.view(bill.id)?.paidAmount ?? 0;
    if (patch.expected_amount !== undefined && patch.expected_amount < paid) throw invalid(`${formatInr(paid)} is already paid on this bill. Change or delete a payment before lowering the amount below it.`);
    await this.store.bills.patch(bill.id, patch);
    void this.reschedule();
  }

  async setCancelled(bill: Bill, on: boolean): Promise<void> {
    await this.store.bills.patch(bill.id, { cancelled_at: on ? new Date().toISOString() : null });
    void this.reschedule();
  }

  /** Deletes the bill and its own files. Expenses already in Daily Money stay there. */
  async removeBill(bill: Bill): Promise<void> {
    if (this.store.billEntries.items().some((e) => e.bill_id === bill.id && !e.deleted_at)) throw invalid('This bill is the total of your daily entries. Delete those days instead.');
    await this.store.bills.remove(bill.id);
    await this.files.removeAllOf('bill', [bill.id]).catch(() => undefined);
    void this.reschedule();
  }

  // ---------------------------------------------------------------- payments

  private async link(current: Partial<BillPayment> | null, bill: Bill, v: BillPaymentInput): Promise<LinkResult> {
    if (v.transaction) return { bank_account_id: v.transaction.bank_account_id, transaction_id: v.transaction.id, adopted: true };
    return this.links.sync(current ? { bank_account_id: current.bank_account_id, transaction_id: current.transaction_id } : null, {
      source: v.source,
      direction: 'debit',
      amount: v.amount,
      date: v.paidOn,
      method: payModeOf(v.method),
      title: billTitle(bill),
      category: moneyCategoryFor(this.category(bill), this.store.categories.items().filter((c) => c.kind === 'expense').map((c) => c.name)),
      note: v.notes,
    });
  }

  private check(view: BillView, v: BillPaymentInput, already: Paise): void {
    if (view.status === 'cancelled') throw invalid('This bill is cancelled. Restore it before adding a payment.');
    if (!Number.isInteger(v.amount) || v.amount <= 0) throw invalid('Enter the amount paid.');
    if (v.paidOn > todayIso()) throw invalid('The payment date cannot be in the future.');
    const total = v.billAmount ?? view.bill.expected_amount;
    if (total <= 0) throw invalid('Enter the bill amount first.');
    const left = total - (view.paidAmount - already);
    if (v.amount > left) throw invalid(left > 0 ? `Only ${formatInr(left)} is pending on this bill. If you paid more, correct the bill amount first.` : 'This bill is already fully paid.');
  }

  /** Records a payment and its expense. The bill turns paid only when the full amount is covered. */
  async addPayment(billId: string, v: BillPaymentInput): Promise<BillPayment> {
    const view = this.view(billId);
    if (!view) throw invalid('This bill was deleted.');
    this.check(view, v, 0);
    await this.store.billPayments.load();
    if (v.billAmount && (v.billAmount !== view.bill.expected_amount || view.bill.amount_estimated)) await this.store.bills.patch(billId, { expected_amount: v.billAmount, amount_estimated: false });
    const link = await this.link(null, view.bill, v);
    let saved: BillPayment;
    try {
      saved = await this.store.billPayments.add({
        bill_id: billId,
        paid_amount: v.amount,
        paid_at: v.transaction?.txn_at ?? atNowOn(v.paidOn),
        reference: v.reference.trim() || v.transaction?.reference || null,
        match_method: v.transaction ? 'deterministic' : 'user',
        confirmed: true,
        transaction_id: link.transaction_id,
        bank_account_id: link.bank_account_id,
        method: v.method,
        notes: v.notes.trim(),
        daily_entry_id: v.dailyEntryId ?? null,
      });
    } catch (e) {
      // The payment was not saved: take back the expense added for it.
      if (!link.adopted) await this.links.unlink(link).catch(() => undefined);
      throw e;
    }
    await this.bills.rollForwardIfPaid(billId);
    void this.reschedule();
    return saved;
  }

  /** Corrects a payment; its expense follows. The old values stay in the change history. */
  async updatePayment(p: BillPayment, v: BillPaymentInput): Promise<void> {
    const view = this.view(p.bill_id);
    if (!view) throw invalid('This bill was deleted.');
    this.check(view, v, p.paid_amount);
    const link = await this.link(p, view.bill, v);
    await this.store.billPayments.patch(p.id, {
      paid_amount: v.amount,
      paid_at: localDay(p.paid_at) === v.paidOn ? p.paid_at : atNowOn(v.paidOn),
      reference: v.reference.trim() || null,
      transaction_id: link.transaction_id,
      bank_account_id: link.bank_account_id,
      method: v.method,
      notes: v.notes.trim(),
    });
    await this.bills.rollForwardIfPaid(p.bill_id);
    void this.reschedule();
  }

  /** Deletes a payment and the expense the app added for it (the bank's own record stays). */
  async removePayment(p: BillPayment): Promise<void> {
    // Free the transaction first: a transaction can belong to one payment only.
    if (p.transaction_id) await this.store.billPayments.patch(p.id, { transaction_id: null });
    await this.store.billPayments.remove(p.id);
    await this.links.unlink({ bank_account_id: p.bank_account_id, transaction_id: p.transaction_id });
    await this.files.removeAllOf('bill_payment', [p.id]).catch(() => undefined);
    void this.reschedule();
  }

  /** "Mark paid" on the calendar: everything still pending, from the account used last. */
  async payInFull(billId: string): Promise<void> {
    const v = this.view(billId);
    if (!v) throw invalid('This bill was deleted.');
    const source = this.links.lastSource();
    // Already in Daily Money from the bank's message: link it, so the money is not counted twice.
    const best = this.bills.candidates(v.bill)[0];
    const transaction = best && best.transaction.amount === pendingOf(v) && canAutoMatch(v.bill, best) ? best.transaction : null;
    await this.addPayment(billId, {
      transaction,
      amount: pendingOf(v), paidOn: todayIso(), source, method: v.bill.payment_method ?? (source === PAY_CASH ? 'cash' : 'upi'), reference: '', notes: '',
      billAmount: v.bill.amount_estimated ? v.bill.expected_amount : null,
    });
  }

  // ---------------------------------------------------------------- recurring templates

  /**
   * Saves a repeating bill. `first` is its first bill, as entered (not for daily items, whose
   * monthly bill appears with the first entry). Returns that bill.
   */
  async addTemplate(row: NewRow<'recurring_bill_templates'>, first: Partial<NewRow<'bills'>> | null): Promise<{ template: BillTemplate; bill: Bill | null }> {
    const template = await this.store.billTemplates.add({ ...row, status: 'active', generated_until: first ? row.start_date : null });
    let bill: Bill | null = null;
    if (first) bill = await this.store.bills.add({ ...this.billRow(template, row.start_date, row.first_due_date, { amount: row.amount, estimated: false }), ...first });
    await this.rerun();
    void this.reschedule();
    return { template, bill };
  }

  /** Changes what future bills look like. Bills already created keep their values. */
  async updateTemplate(t: BillTemplate, patch: Partial<NewRow<'recurring_bill_templates'>>): Promise<void> {
    await this.store.billTemplates.patch(t.id, patch);
    await this.rerun();
    void this.reschedule();
  }

  /** Cycles (or days) that pass while paused are not added later. */
  async setTemplateStatus(t: BillTemplate, status: BillTemplate['status']): Promise<void> {
    const yesterday = addDaysIso(todayIso(), -1);
    const resume = status === 'active' && t.status !== 'active';
    await this.store.billTemplates.patch(t.id, { status, ...(resume ? { generated_until: t.generated_until ? maxIso(t.generated_until, yesterday) : yesterday } : {}) });
    if (resume) await this.rerun();
    void this.reschedule();
  }

  /** Removes the template; every bill it created stays. */
  async removeTemplate(t: BillTemplate): Promise<void> {
    await this.store.billTemplates.remove(t.id);
    void this.reschedule();
  }

  /** Turns an older repeating bill into a template, keeping its past bills. */
  async convert(bill: Bill): Promise<BillTemplate> {
    const key = seriesKey(bill);
    const rows = this.views().map((v) => v.bill).filter((b) => seriesKey(b) === key && !b.template_id);
    const freq = bill.recurrence === 'none' ? 'monthly' : bill.recurrence;
    const t = await this.store.billTemplates.add({
      name: billTitle(bill).slice(0, 80), category_id: this.category(bill)?.id ?? null, bill_type: bill.bill_type, provider: bill.provider, consumer_ref_last4: bill.consumer_ref_last4,
      frequency: freq, interval_count: 1, interval_unit: 'month', start_date: bill.due_date, first_due_date: bill.due_date, end_date: null,
      amount_type: 'variable', amount: bill.expected_amount, payment_method: bill.payment_method ?? null, autopay: bill.autopay, notes: '', status: 'active',
      remind_on: true, remind_days: bill.remind_days ?? [3, 1, 0, -1], unit: '', default_qty: null, unit_price: null, auto_entries: false, due_after_days: 5, generated_until: bill.due_date,
    });
    for (const b of rows) await this.store.bills.patch(b.id, { template_id: t.id, recurrence: 'none', category_id: b.category_id ?? t.category_id, name: b.name || t.name });
    await this.rerun();
    void this.reschedule();
    return t;
  }

  private billRow(t: BillTemplate, billing: IsoDate, due: IsoDate, a: { amount: Paise; estimated: boolean }): NewRow<'bills'> {
    return {
      name: t.name, category_id: t.category_id, bill_type: t.bill_type, provider: t.provider || t.name, consumer_ref_last4: t.consumer_ref_last4, expected_amount: a.amount, amount_estimated: a.estimated,
      billing_date: billing, due_date: due, recurrence: 'none', autopay: t.autopay, status: 'confirmed', template_id: t.id, dedupe_key: cycleKey(t.id, billing),
      payment_method: t.payment_method, notes: '', remind_on: t.remind_on, remind_days: t.remind_days,
    };
  }

  private running: Promise<number> | null = null;

  /**
   * Adds the bills and daily entries that are due. Safe to call any time and from several phones:
   * every cycle has a key the database accepts only once. Returns how many bills were added.
   */
  run(): Promise<number> {
    this.running ??= this.generate().finally(() => (this.running = null));
    return this.running;
  }

  /** After a template changed: a run already under way may have read the old one. */
  private async rerun(): Promise<void> {
    await this.running?.catch(() => 0);
    await this.run();
  }

  private async generate(): Promise<number> {
    await Promise.all([this.store.billTemplates.load(), this.store.bills.load(), this.store.billEntries.load(), this.store.billPayments.load()]);
    if (this.store.billTemplates.status() !== 'ready' || this.store.bills.status() !== 'ready' || this.store.billEntries.status() !== 'ready') return 0;
    const today = todayIso();
    const created: Bill[] = [];
    for (const t of this.templates()) {
      if (t.frequency === 'daily') {
        await this.fillDays(t, today);
        continue;
      }
      if (t.status !== 'active') continue;
      const due = cyclesBetween(t, t.generated_until, createUntil(today));
      if (!due.length) continue;
      const rows = missingCycles(t, this.store.bills.items(), today).map((c) => this.billRow(t, c.billing, c.due, cycleAmount(t, this.store.bills.items())));
      if (rows.length) {
        const saved = await this.gateway.insertMany('bills', rows, 'user_id,dedupe_key');
        this.store.bills.addSaved(saved);
        if (t.remind_on) created.push(...saved);
      }
      await this.store.billTemplates.patch(t.id, { generated_until: due[due.length - 1].billing });
    }
    if (created.length) await this.announce(created).catch(() => undefined);
    return created.length;
  }

  /** One notification (bell and phone) for the bills just created. */
  private async announce(bills: readonly Bill[]): Promise<void> {
    const one = bills.length === 1 ? bills[0] : null;
    await this.store.notifications.add({
      title: one ? `New bill: ${billTitle(one)}` : `${bills.length} new bills added`,
      body: one ? `${one.amount_estimated ? 'Enter the amount when the bill arrives' : formatInr(one.expected_amount)} · due ${one.due_date.split('-').reverse().join('-')}` : bills.slice(0, 4).map(billTitle).join(', '),
      sent_at: new Date().toISOString(),
      read_at: null,
      link: one ? `/bills/${one.id}` : '/bills/all',
    });
  }

  // ---------------------------------------------------------------- daily items

  entriesOf(templateId: string, ym?: string): BillDailyEntry[] {
    return this.store.billEntries
      .items()
      .filter((e) => e.template_id === templateId && !e.deleted_at && (!ym || monthOf(e.entry_date) === ym))
      .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at));
  }
  monthsOf(templateId: string) {
    return dailyMonths(this.entriesOf(templateId));
  }
  monthBill(templateId: string, ym: string): BillView | undefined {
    return this.views().find((v) => v.bill.template_id === templateId && v.bill.billing_date === monthStart(ym));
  }
  entryPayment(e: BillDailyEntry): BillPayment | undefined {
    return this.store.billPayments.items().find((p) => p.daily_entry_id === e.id && !p.deleted_at);
  }
  entryPaid(e: BillDailyEntry): boolean {
    return !!this.entryPayment(e) || this.monthBill(e.template_id, monthOf(e.entry_date))?.status === 'paid';
  }

  async addEntry(t: BillTemplate, v: EntryInput): Promise<BillDailyEntry> {
    const ym = monthOf(v.date);
    const bill = await this.ensureMonthBill(t, ym);
    const e = await this.store.billEntries.add({ template_id: t.id, bill_id: bill.id, ...this.entryRow(v), dedupe_key: null });
    await this.syncMonth(t, ym);
    void this.reschedule();
    return e;
  }

  private entryRow(v: EntryInput) {
    return { entry_date: v.date, quantity: v.quantity, unit_price: v.unitPrice, amount: entryAmount(v.quantity, v.unitPrice), vendor: v.vendor.trim(), notes: v.notes.trim() };
  }

  async updateEntry(t: BillTemplate, e: BillDailyEntry, v: EntryInput): Promise<void> {
    const row = this.entryRow(v);
    if (this.entryPayment(e) && (row.amount !== e.amount || monthOf(row.entry_date) !== monthOf(e.entry_date))) throw invalid('This day is already paid. Delete its payment first, then change the amount.');
    const bill = await this.ensureMonthBill(t, monthOf(v.date));
    await this.store.billEntries.patch(e.id, { ...row, bill_id: bill.id });
    await this.syncMonth(t, monthOf(v.date));
    if (monthOf(v.date) !== monthOf(e.entry_date)) await this.syncMonth(t, monthOf(e.entry_date));
    void this.reschedule();
  }

  async removeEntry(t: BillTemplate, e: BillDailyEntry): Promise<void> {
    if (this.entryPayment(e)) throw invalid('This day is already paid. Delete its payment first.');
    await this.store.billEntries.remove(e.id);
    await this.syncMonth(t, monthOf(e.entry_date));
    void this.reschedule();
  }

  private async fillDays(t: BillTemplate, today: IsoDate): Promise<void> {
    const days = missingDays(t, today);
    const months = new Set(days.map(monthOf));
    if (days.length && t.default_qty && t.unit_price) {
      const have = new Set(this.entriesOf(t.id).map((e) => e.entry_date));
      const rows: NewRow<'bill_daily_entries'>[] = [];
      const bills = new Map<string, Bill>();
      for (const ym of months) bills.set(ym, await this.ensureMonthBill(t, ym));
      for (const d of days) {
        if (have.has(d)) continue;
        rows.push({ template_id: t.id, bill_id: bills.get(monthOf(d))!.id, ...this.entryRow({ date: d, quantity: t.default_qty, unitPrice: t.unit_price, vendor: '', notes: '' }), dedupe_key: `day:${t.id}:${d}` });
      }
      if (rows.length) this.store.billEntries.addSaved(await this.gateway.insertMany('bill_daily_entries', rows, 'user_id,dedupe_key'));
      await this.store.billTemplates.patch(t.id, { generated_until: days[days.length - 1] });
    }
    // Also corrects a total left behind by another phone.
    for (const m of this.monthsOf(t.id).slice(0, 2)) months.add(m.ym);
    for (const ym of months) await this.syncMonth(t, ym);
  }

  private async ensureMonthBill(t: BillTemplate, ym: string): Promise<Bill> {
    const found = this.monthBill(t.id, ym);
    if (found) return found.bill;
    const row = this.billRow(t, monthStart(ym), addDaysIso(monthEnd(ym), t.due_after_days), { amount: 0, estimated: false });
    const saved = await this.gateway.insertMany('bills', [row], 'user_id,dedupe_key');
    if (saved.length) {
      this.store.bills.addSaved(saved);
      return saved[0];
    }
    // Another phone added it, or it was deleted earlier when its last day was removed.
    await this.store.bills.load(true);
    return this.monthBill(t.id, ym)?.bill ?? this.store.bills.add({ ...row, dedupe_key: `${row.dedupe_key}:${Date.now()}` });
  }

  /** The month's bill is the sum of its days. */
  private async syncMonth(t: BillTemplate, ym: string): Promise<void> {
    const v = this.monthBill(t.id, ym);
    if (!v) return;
    const entries = this.entriesOf(t.id, ym);
    const sum = entries.reduce((s, e) => s + e.amount, 0);
    if (!entries.length && !this.paymentsOf(v.bill.id).length) await this.store.bills.remove(v.bill.id);
    else if (v.bill.expected_amount !== sum) await this.store.bills.patch(v.bill.id, { expected_amount: sum });
  }

  // ----------------------------------------------------------------

  typeFor(categoryId: string | null) {
    return typeForCategory(this.categories().find((c) => c.id === categoryId));
  }

  private reschedule(): Promise<unknown> {
    return this.calendar.scheduleNotifications().catch(() => 0);
  }
}

function localDay(at: string): IsoDate {
  return todayIso(new Date(at));
}
