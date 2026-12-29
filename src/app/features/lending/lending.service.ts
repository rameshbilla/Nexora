import { formatInr } from '../../shared/domain/money';
import { computed, inject, Injectable } from '@angular/core';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { todayIso } from '../../shared/domain/day-math';
import { InterestDetail, interestDetail } from '../../shared/domain/lending-interest';
import { ledger, LedgerState, LendingSummary, lendingTotals, personKey, personReports, summarise } from '../../shared/domain/lending';
import { FinanceAuditEntry, IsoDate, LendingKind, LendingPayment, LendingRateChange, LendingRecord, NewRow, Paise, PayMode } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';
import { FinanceFilesService } from '../money/shared/finance-files.service';
import { LinkResult, PaymentLinkService, PaySource } from '../money/shared/payment-link.service';

export interface LendingItem {
  rec: LendingRecord;
  sum: LendingSummary;
  /** Pending interest: finished months, and the running month's days apart. */
  int: InterestDetail;
}

export interface PaymentInput {
  kind: 'payment' | 'disbursement';
  paidOn: IsoDate;
  amount: Paise;
  principal: Paise;
  interest: Paise;
  method: PayMode;
  reference?: string;
  notes: string;
  /** Bank account / card id, 'cash', or 'none' (not added to Finance). */
  source: PaySource;
}

/** Money lent to and borrowed from people, with payments, rate changes and their history. */
@Injectable({ providedIn: 'root' })
export class LendingService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly calendar = inject(CalendarService);
  private readonly files = inject(FinanceFilesService);
  private readonly links = inject(PaymentLinkService);

  readonly records = computed(() => this.store.lendingRecords.items().filter((r) => !r.deleted_at));
  readonly payments = computed(() => this.store.lendingPayments.items().filter((p) => !p.deleted_at));
  readonly rates = computed(() => this.store.lendingRates.items().filter((p) => !p.deleted_at));
  readonly loading = computed(() => this.store.lendingRecords.loading());
  readonly error = this.store.lendingRecords.error;

  private readonly paymentsBy = computed(() => group(this.payments()));
  private readonly ratesBy = computed(() => group(this.rates()));

  readonly items = computed<LendingItem[]>(() => {
    const today = todayIso();
    return this.records().map((rec) => {
      const pays = this.paymentsOf(rec.id);
      const rates = this.ratesOf(rec.id);
      const sum = summarise(rec, pays, rates, today);
      return { rec, sum, int: interestDetail(rec, pays, rates, sum.state) };
    });
  });
  readonly lentTotals = computed(() => lendingTotals(this.items(), 'lent'));
  readonly borrowedTotals = computed(() => lendingTotals(this.items(), 'borrowed'));
  readonly people = computed(() => personReports(this.items()));

  load(force = false): Promise<unknown> {
    return Promise.all([this.store.lendingRecords.load(force), this.store.lendingPayments.load(force), this.store.lendingRates.load(force), this.files.load(), this.links.load()]);
  }

  byId(id: string): LendingItem | undefined {
    return this.items().find((i) => i.rec.id === id);
  }

  paymentsOf(id: string): LendingPayment[] {
    return this.paymentsBy().get(id) ?? [];
  }

  ratesOf(id: string): LendingRateChange[] {
    return (this.ratesBy().get(id) ?? []).slice().sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  }

  /** Records for one person (same name, either kind unless given). */
  ofPerson(key: string, kind?: LendingKind): LendingItem[] {
    return this.items().filter((i) => personKey(i.rec.person_name) === key && (!kind || i.rec.kind === kind));
  }

  /** Balances as of a date, counting only payments made by then. */
  stateOn(rec: LendingRecord, date: IsoDate): LedgerState {
    return ledger(rec, this.paymentsOf(rec.id), this.ratesOf(rec.id), date);
  }

  /** The pending interest in `state`, by finished months and running days. */
  interestOf(rec: LendingRecord, state: LedgerState): InterestDetail {
    return interestDetail(rec, this.paymentsOf(rec.id), this.ratesOf(rec.id), state);
  }

  async create(row: NewRow<'lending_records'>): Promise<LendingRecord> {
    const saved = await this.store.lendingRecords.add(row);
    await this.reschedule();
    return saved;
  }

  async update(id: string, patch: Partial<NewRow<'lending_records'>>): Promise<LendingRecord> {
    const saved = await this.store.lendingRecords.patch(id, patch);
    await this.reschedule();
    return saved;
  }

  async remove(rec: LendingRecord): Promise<void> {
    const pays = this.paymentsOf(rec.id);
    for (const p of pays) await this.store.lendingPayments.remove(p.id);
    for (const r of this.ratesOf(rec.id)) await this.store.lendingRates.remove(r.id);
    await this.store.lendingRecords.remove(rec.id);
    await this.files.removeAllOf('lending_payment', pays.map((p) => p.id)).catch(() => undefined);
    await this.files.removeAllOf('lending_record', [rec.id]).catch(() => undefined);
    await this.reschedule();
  }

  /**
   * Records a payment (or an extra amount given). The balances right after it are stored with
   * the payment as a snapshot, so the history shows what was outstanding at the time.
   */
  /**
   * Records a payment or a further amount given/taken, and the matching money movement in Finance:
   * lent money going out or coming back, borrowed money coming in or being repaid.
   */
  async addPayment(rec: LendingRecord, p: PaymentInput): Promise<{ saved: LendingPayment; link: LinkResult }> {
    const out = (rec.kind === 'lent') === (p.kind === 'disbursement');
    const what = p.kind === 'disbursement' ? (rec.kind === 'lent' ? 'Lent to' : 'Borrowed from') : rec.kind === 'lent' ? 'Received from' : 'Repaid to';
    const link = await this.links.sync(null, {
      source: p.source,
      direction: out ? 'debit' : 'credit',
      amount: p.amount,
      date: p.paidOn,
      method: p.method,
      title: `${what} ${rec.person_name}`,
      category: p.kind === 'payment' && rec.kind === 'lent' && p.interest === p.amount ? 'Interest income' : null,
      note: [p.kind === 'payment' && p.interest ? `interest ${formatInr(p.interest)}` : '', p.notes.trim()].filter(Boolean).join(' · '),
    });
    const draft = {
      record_id: rec.id,
      kind: p.kind,
      paid_on: p.paidOn,
      amount: p.amount,
      principal_part: p.kind === 'disbursement' ? p.amount : p.principal,
      interest_part: p.kind === 'disbursement' ? 0 : p.interest,
      method: p.method,
      ...(p.reference?.trim() ? { reference: p.reference.trim() } : {}),
      notes: p.notes.trim(),
      bank_account_id: link.bank_account_id,
      transaction_id: link.transaction_id,
    };
    const after = ledger(rec, [...this.paymentsOf(rec.id), { ...draft, created_at: new Date().toISOString() }], this.ratesOf(rec.id), p.paidOn);
    let saved: LendingPayment;
    try {
      saved = await this.store.lendingPayments.add({ ...draft, principal_after: after.principalOutstanding, interest_pending_after: after.interestPending });
    } catch (e) {
      await this.links.unlink(link).catch(() => undefined);
      throw e;
    }
    await this.settleIfPaid(rec);
    await this.reschedule();
    return { saved, link };
  }

  /** Account / card label for a payment ("HDFC Bank ••4521", "Cash"). */
  paidFrom(p: LendingPayment | null | undefined): string {
    return this.links.label(p);
  }

  /** Edits a payment's notes or method; amounts are corrected by deleting and re-entering. */
  async updatePayment(id: string, patch: Pick<Partial<LendingPayment>, 'notes' | 'method'>): Promise<void> {
    await this.store.lendingPayments.patch(id, patch);
  }

  async removePayment(rec: LendingRecord, p: LendingPayment): Promise<void> {
    await this.store.lendingPayments.remove(p.id);
    await this.links.unlink(p).catch(() => undefined);
    await this.files.removeAllOf('lending_payment', [p.id]).catch(() => undefined);
    if (rec.closed_on) await this.store.lendingRecords.patch(rec.id, { closed_on: null });
    await this.reschedule();
  }

  /**
   * A new rate from a date onwards. Interest before that date, and payments already recorded,
   * stay exactly as they were.
   */
  async addRateChange(rec: LendingRecord, effective: IsoDate, rate_bps: number, note: string): Promise<void> {
    const same = this.ratesOf(rec.id).find((r) => r.effective_date === effective);
    if (same) await this.store.lendingRates.patch(same.id, { rate_bps, note: note.trim() });
    else await this.store.lendingRates.add({ record_id: rec.id, effective_date: effective, rate_bps, note: note.trim() });
    await this.reschedule();
  }

  async removeRateChange(id: string): Promise<void> {
    await this.store.lendingRates.remove(id);
    await this.reschedule();
  }

  async close(rec: LendingRecord, on: IsoDate | null): Promise<void> {
    await this.store.lendingRecords.patch(rec.id, { closed_on: on });
    await this.reschedule();
  }

  /** The database's change history for a record, its payments and its rate changes (newest first). */
  async audit(rec: LendingRecord): Promise<FinanceAuditEntry[]> {
    const ids = new Set([rec.id, ...this.store.lendingPayments.items().filter((p) => p.record_id === rec.id).map((p) => p.id), ...this.store.lendingRates.items().filter((r) => r.record_id === rec.id).map((r) => r.id)]);
    const rows = await this.gateway.select<FinanceAuditEntry>('finance_audit', { orderBy: 'at', ascending: false, limit: 500 });
    return rows.filter((r) => ids.has(r.row_id));
  }

  private async settleIfPaid(rec: LendingRecord): Promise<void> {
    const s = this.stateOn(rec, todayIso());
    if (!rec.closed_on && s.principalOutstanding <= 0 && s.interestPending <= 0) {
      await this.store.lendingRecords.patch(rec.id, { closed_on: todayIso() }).catch(() => undefined);
    }
  }

  private reschedule(): Promise<unknown> {
    return this.calendar.scheduleNotifications().catch(() => 0);
  }
}

function group<T extends { record_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(r.record_id, [...(m.get(r.record_id) ?? []), r]);
  return m;
}
