import { computed, inject, Injectable } from '@angular/core';
import { DataStore } from '../../core/state/data-store';
import { chitDashboard, chitSchedule, chitSummary, ChitSummary, ScheduleRow } from '../../shared/domain/chit';
import { todayIso } from '../../shared/domain/day-math';
import { ChitFund, ChitInstallment, IsoDate, NewRow, Paise, PayMode } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';
import { FinanceFilesService } from '../money/shared/finance-files.service';
import { LinkResult, PaymentLinkService, PaySource } from '../money/shared/payment-link.service';

export interface MonthEntry {
  dividend: Paise;
  paid: Paise;
  paidOn: IsoDate | null;
  mode: PayMode | null;
  reference: string;
  notes: string;
  /** Bank account / card id, 'cash', or 'none' (not added to Finance). */
  source: PaySource;
}

/** Chit funds and their monthly instalments (several chits at once). */
@Injectable({ providedIn: 'root' })
export class ChitsService {
  private readonly store = inject(DataStore);
  private readonly calendar = inject(CalendarService);
  private readonly files = inject(FinanceFilesService);
  private readonly links = inject(PaymentLinkService);

  readonly chits = computed(() => this.store.chitFunds.items().filter((c) => !c.deleted_at));
  private readonly liveIds = computed(() => new Set(this.chits().map((c) => c.id)));
  readonly installments = computed(() => this.store.chitInstallments.items().filter((r) => !r.deleted_at && this.liveIds().has(r.chit_id)));
  readonly loading = computed(() => this.store.chitFunds.loading());
  readonly error = this.store.chitFunds.error;
  readonly dashboard = computed(() => chitDashboard(this.chits(), this.installments(), todayIso()));
  readonly summaries = computed(() => {
    const today = todayIso();
    return new Map<string, ChitSummary>(this.chits().map((c) => [c.id, chitSummary(c, this.installments(), today)]));
  });

  load(force = false): Promise<unknown> {
    return Promise.all([this.store.chitFunds.load(force), this.store.chitInstallments.load(force), this.files.load(), this.links.load()]);
  }

  byId(id: string): ChitFund | undefined {
    return this.chits().find((c) => c.id === id);
  }

  schedule(c: ChitFund): ScheduleRow[] {
    return chitSchedule(c, this.installments(), todayIso());
  }

  async create(row: NewRow<'chit_funds'>): Promise<ChitFund> {
    const saved = await this.store.chitFunds.add(row);
    await this.reschedule();
    return saved;
  }

  async update(id: string, patch: Partial<NewRow<'chit_funds'>>): Promise<ChitFund> {
    const saved = await this.store.chitFunds.patch(id, patch);
    await this.reschedule();
    return saved;
  }

  /** Deletes a chit with its month entries and receipts. */
  async remove(c: ChitFund): Promise<void> {
    const rows = this.installments().filter((r) => r.chit_id === c.id);
    for (const r of rows) await this.store.chitInstallments.remove(r.id);
    await this.store.chitFunds.remove(c.id);
    await this.files.removeAllOf('chit_installment', rows.map((r) => r.id)).catch(() => undefined);
    await this.files.removeAllOf('chit_fund', [c.id]).catch(() => undefined);
    await this.reschedule();
  }

  /**
   * Saves what happened in one month (dividend and payment) and keeps its Finance expense in
   * step: added, updated, or removed. Returns the month's row and how Finance was updated.
   */
  async saveMonth(c: ChitFund, row: ScheduleRow, e: MonthEntry): Promise<{ saved: ChitInstallment; link: LinkResult }> {
    const amountDue = Math.max(0, c.installment - e.dividend);
    const link = await this.links.sync(row.record ?? null, {
      source: e.source,
      direction: 'debit',
      amount: e.paid > 0 && e.paidOn ? e.paid : 0,
      date: e.paidOn ?? row.due,
      method: e.mode ?? 'cash',
      title: `${c.name} · chit month ${row.month}`,
      category: 'Chit Payment',
      note: [c.organizer, e.reference.trim()].filter(Boolean).join(' · '),
    });
    const data = {
      chit_id: c.id,
      month_no: row.month,
      due_date: row.due,
      amount_due: amountDue,
      dividend: e.dividend,
      paid_amount: e.paid,
      paid_on: e.paid > 0 ? e.paidOn : null,
      payment_mode: e.paid > 0 ? e.mode : null,
      reference: e.reference.trim() || null,
      notes: e.notes.trim(),
      bank_account_id: e.paid > 0 ? link.bank_account_id : null,
      transaction_id: link.transaction_id,
    };
    const saved = row.record ? await this.store.chitInstallments.patch(row.record.id, data) : await this.store.chitInstallments.add(data);
    await this.reschedule();
    return { saved, link };
  }

  /** Account / card label for a paid month ("HDFC Bank ••4521", "Cash"). */
  paidFrom(r: ChitInstallment | null | undefined): string {
    return this.links.label(r);
  }

  async clearMonth(r: ChitInstallment): Promise<void> {
    await this.store.chitInstallments.remove(r.id);
    await this.links.unlink(r).catch(() => undefined);
    await this.files.removeAllOf('chit_installment', [r.id]).catch(() => undefined);
    await this.reschedule();
  }

  private reschedule(): Promise<unknown> {
    return this.calendar.scheduleNotifications().catch(() => 0);
  }
}
