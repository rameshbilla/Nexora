import { computed, inject, Injectable } from '@angular/core';
import { DataStore } from '../../core/state/data-store';
import { dailyHistory, DayRow, interestTotals, InterestTotals } from '../../shared/domain/bank-interest';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { BankInterestEntry, InterestAccount, InterestEntryKind, IsoDate, NewRow, Paise } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';
import { FinanceFilesService } from '../money/shared/finance-files.service';

export interface InterestItem {
  acc: InterestAccount;
  totals: InterestTotals;
}

/** Kinds that can be recorded once per account per day (the database enforces it too). */
const ONE_PER_DAY: InterestEntryKind[] = ['credit', 'accrual', 'balance'];

/** Interest-earning accounts (savings, FD, RD, Slice-style daily credit) and what they earned. */
@Injectable({ providedIn: 'root' })
export class BankInterestService {
  private readonly store = inject(DataStore);
  private readonly calendar = inject(CalendarService);
  private readonly files = inject(FinanceFilesService);

  readonly accounts = computed(() => this.store.interestAccounts.items().filter((a) => !a.deleted_at));
  readonly entries = computed(() => this.store.interestEntries.items().filter((e) => !e.deleted_at));
  readonly loading = computed(() => this.store.interestAccounts.loading());
  /** The user's own bank accounts, for linking an interest account to one. */
  readonly bankAccounts = computed(() => this.store.bankAccounts.items().filter((a) => !a.deleted_at && a.is_own));
  readonly error = this.store.interestAccounts.error;

  private readonly entriesBy = computed(() => {
    const m = new Map<string, BankInterestEntry[]>();
    for (const e of this.entries()) m.set(e.account_id, [...(m.get(e.account_id) ?? []), e]);
    return m;
  });

  readonly items = computed<InterestItem[]>(() => {
    const today = todayIso();
    return this.accounts().map((acc) => ({ acc, totals: interestTotals(acc, this.entriesOf(acc.id), today) }));
  });

  /** All accounts together. */
  readonly combined = computed(() => {
    const t = { balance: 0, today: 0, month: 0, year: 0, creditedThisMonth: 0, creditedThisYear: 0, estimatedThisMonth: 0, estimatedThisYear: 0, credited: 0, pending: 0 };
    for (const { totals: x } of this.items()) {
      t.balance += x.balance;
      t.today += x.todayEstimate;
      t.month += x.monthEstimate;
      t.year += x.yearEstimate;
      t.creditedThisMonth += x.creditedThisMonth;
      t.creditedThisYear += x.creditedThisYear;
      t.estimatedThisMonth += x.estimatedThisMonth;
      t.estimatedThisYear += x.estimatedThisYear;
      t.credited += x.credited;
      t.pending += x.pendingEstimate;
    }
    return t;
  });

  /** Per-institution totals (bank-wise comparison). */
  readonly byBank = computed(() => {
    const m = new Map<string, { bank: string; accounts: number; balance: Paise; year: Paise; creditedThisYear: Paise }>();
    for (const { acc, totals } of this.items()) {
      const key = acc.institution.trim().toLowerCase();
      const b = m.get(key) ?? { bank: acc.institution.trim(), accounts: 0, balance: 0, year: 0, creditedThisYear: 0 };
      b.accounts++;
      b.balance += totals.balance;
      b.year += totals.yearEstimate;
      b.creditedThisYear += totals.creditedThisYear;
      m.set(key, b);
    }
    return [...m.values()].sort((a, b) => b.balance - a.balance);
  });

  load(force = false): Promise<unknown> {
    return Promise.all([this.store.interestAccounts.load(force), this.store.interestEntries.load(force), this.store.bankAccounts.load(), this.files.load()]);
  }

  byId(id: string): InterestItem | undefined {
    return this.items().find((i) => i.acc.id === id);
  }

  entriesOf(id: string): BankInterestEntry[] {
    return this.entriesBy().get(id) ?? [];
  }

  history(acc: InterestAccount, asOf = todayIso()): DayRow[] {
    return dailyHistory(acc, this.entriesOf(acc.id), asOf);
  }

  async create(row: NewRow<'interest_accounts'>): Promise<InterestAccount> {
    const saved = await this.store.interestAccounts.add(row);
    await this.reschedule();
    return saved;
  }

  async update(id: string, patch: Partial<NewRow<'interest_accounts'>>): Promise<InterestAccount> {
    const saved = await this.store.interestAccounts.patch(id, patch);
    await this.reschedule();
    return saved;
  }

  async remove(acc: InterestAccount): Promise<void> {
    const rows = this.entriesOf(acc.id);
    for (const e of rows) await this.store.interestEntries.remove(e.id);
    await this.store.interestAccounts.remove(acc.id);
    await this.files.removeAllOf('interest_entry', rows.map((e) => e.id)).catch(() => undefined);
    await this.reschedule();
  }

  /**
   * Records an entry. Credit, accrual and balance are one per day: a second one for the same
   * day replaces the first. The balance before and after is stored with it as a snapshot.
   */
  async saveEntry(acc: InterestAccount, e: { id?: string; date: IsoDate; kind: InterestEntryKind; amount: Paise; notes: string }): Promise<BankInterestEntry> {
    const existing = e.id ? this.entriesOf(acc.id).find((x) => x.id === e.id) : ONE_PER_DAY.includes(e.kind) ? this.entriesOf(acc.id).find((x) => x.entry_date === e.date && x.kind === e.kind) : undefined;
    const others = this.entriesOf(acc.id).filter((x) => x.id !== existing?.id);
    const before = dailyHistory(acc, others, e.date).at(-1);
    const opening = before ? before.opening : acc.opening_balance;
    const after = dailyHistory(acc, [...others, { entry_date: e.date, kind: e.kind, amount: e.amount }], e.date).at(-1);
    const row = { account_id: acc.id, entry_date: e.date, kind: e.kind, amount: e.amount, opening_balance: opening, closing_balance: after?.closing ?? null, notes: e.notes.trim() };
    return existing ? this.store.interestEntries.patch(existing.id, row) : this.store.interestEntries.add(row);
  }

  /** Records the same daily credit for several days at once (e.g. catching up on a week). */
  async fillCredits(acc: InterestAccount, dates: readonly IsoDate[], amountFor: (d: IsoDate) => Paise): Promise<number> {
    let n = 0;
    for (const d of [...dates].sort()) {
      const amt = amountFor(d);
      if (amt > 0) {
        await this.saveEntry(acc, { date: d, kind: 'credit', amount: amt, notes: '' });
        n++;
      }
    }
    return n;
  }

  async removeEntry(e: BankInterestEntry): Promise<void> {
    await this.store.interestEntries.remove(e.id);
    await this.files.removeAllOf('interest_entry', [e.id]).catch(() => undefined);
  }

  /** Estimated interest for a past day, from the recorded history (used to pre-fill a credit). */
  estimateOn(acc: InterestAccount, date: IsoDate): Paise {
    return this.history(acc, date).at(-1)?.estimated ?? 0;
  }

  yesterday(): IsoDate {
    return addDaysIso(todayIso(), -1);
  }

  private reschedule(): Promise<unknown> {
    return this.calendar.scheduleNotifications().catch(() => 0);
  }
}
