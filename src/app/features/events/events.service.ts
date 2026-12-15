import { computed, inject, Injectable } from '@angular/core';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { expand, nextOccurrence, Occurrence, occurrenceOf, originalDates } from '../../shared/domain/events';
import { toEntries } from '../../shared/domain/money-manager';
import { CalendarEventException, CalendarEventRow, EventStatus, FinanceAuditEntry, IsoDate, NewRow, Paise, TileColor } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';
import { FinanceFilesService } from '../money/shared/finance-files.service';

export type EditScope = 'occurrence' | 'future' | 'series';

/** Changes that can be made to a single occurrence. */
export type OccurrencePatch = Partial<Pick<CalendarEventException, 'status' | 'moved_to' | 'title' | 'start_time' | 'end_time' | 'location' | 'notes'>>;

/** Money that moved on a day (shown with the calendar's past dates; read-only). */
export interface MoneyActivity {
  id: string;
  date: IsoDate;
  title: string;
  subtitle: string;
  amount: Paise;
  direction: 'in' | 'out';
  icon: string;
  color: TileColor;
  link: string;
  queryParams?: Record<string, string>;
}

/**
 * Birthdays, anniversaries and other calendar events. Only rules and per-occurrence changes are
 * stored; nothing is ever deleted because of its date or status.
 */
@Injectable({ providedIn: 'root' })
export class EventsService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);
  private readonly calendar = inject(CalendarService);
  private readonly files = inject(FinanceFilesService);

  readonly events = computed(() => this.store.calendarEvents.items().filter((e) => !e.deleted_at));
  readonly exceptions = computed(() => this.store.eventExceptions.items().filter((x) => !x.deleted_at));
  readonly loading = computed(() => this.store.calendarEvents.loading());
  readonly error = this.store.calendarEvents.error;

  load(force = false): Promise<unknown> {
    return Promise.all([this.store.calendarEvents.load(force), this.store.eventExceptions.load(force), this.files.load()]);
  }

  /** Chit, lending, bank interest and daily money records, for money activity on past dates. */
  loadMoney(): Promise<unknown> {
    return Promise.all([
      this.store.transactions.load(),
      this.store.expenses.load(),
      this.store.chitFunds.load(),
      this.store.chitInstallments.load(),
      this.store.lendingRecords.load(),
      this.store.lendingPayments.load(),
      this.store.interestAccounts.load(),
      this.store.interestEntries.load(),
    ]).catch(() => undefined);
  }

  byId(id: string): CalendarEventRow | undefined {
    return this.events().find((e) => e.id === id);
  }

  occurrences(from: IsoDate, to: IsoDate): Occurrence[] {
    return expand(this.events(), this.exceptions(), from, to, todayIso());
  }

  occurrence(ev: CalendarEventRow, original: IsoDate): Occurrence | null {
    return occurrenceOf(ev, this.exceptions(), original, todayIso());
  }

  next(ev: CalendarEventRow): Occurrence | null {
    return nextOccurrence(ev, this.exceptions(), todayIso());
  }

  /** Earlier rows of the same series (split by "this and future" edits), oldest first. */
  seriesOf(ev: CalendarEventRow): CalendarEventRow[] {
    const root = this.rootOf(ev);
    return this.store.calendarEvents
      .items()
      .filter((e) => !e.deleted_at && (e.id === root || this.rootOf(e) === root))
      .sort((a, b) => a.start_date.localeCompare(b.start_date));
  }

  private rootOf(ev: CalendarEventRow): string {
    let cur: CalendarEventRow | undefined = ev;
    const seen = new Set<string>();
    while (cur?.series_id && !seen.has(cur.id)) {
      seen.add(cur.id);
      const parent = this.store.calendarEvents.items().find((e) => e.id === cur!.series_id);
      if (!parent) return cur.series_id;
      cur = parent;
    }
    return cur?.id ?? ev.id;
  }

  async create(row: NewRow<'calendar_events'>): Promise<CalendarEventRow> {
    const saved = await this.store.calendarEvents.add(row);
    await this.reschedule();
    return saved;
  }

  /** Edits the whole event / series (every occurrence, past ones included). */
  async updateSeries(id: string, patch: Partial<NewRow<'calendar_events'>>): Promise<CalendarEventRow> {
    const saved = await this.store.calendarEvents.patch(id, patch);
    await this.reschedule();
    return saved;
  }

  /** Changes one occurrence only (creates or updates its exception; never a second row). */
  async updateOccurrence(ev: CalendarEventRow, original: IsoDate, patch: OccurrencePatch): Promise<CalendarEventException> {
    const existing = this.exceptions().find((x) => x.event_id === ev.id && x.occurrence_date === original);
    const saved = existing
      ? await this.store.eventExceptions.patch(existing.id, patch)
      : await this.store.eventExceptions.add({ event_id: ev.id, occurrence_date: original, status: null, moved_to: null, title: null, start_time: null, end_time: null, location: null, notes: null, ...patch });
    await this.reschedule();
    return saved;
  }

  /**
   * "This and future": the series ends the day before `original` and a new series (pointing at
   * it) starts there with the changes. Earlier occurrences keep their details and statuses;
   * changes already made to later occurrences move to the new series.
   */
  async updateFuture(ev: CalendarEventRow, original: IsoDate, patch: Partial<NewRow<'calendar_events'>>): Promise<CalendarEventRow> {
    if (original <= ev.start_date) return this.updateSeries(ev.id, patch);
    const before = originalDates(ev, ev.start_date, addDaysIso(original, -1)).length;
    const { id: _id, user_id: _u, created_at: _c, updated_at: _up, deleted_at: _d, ...rest } = ev;
    const next = await this.store.calendarEvents.add({
      ...rest,
      start_date: original,
      ...patch,
      repeat_count: ev.repeat_count ? Math.max(1, ev.repeat_count - before) : (patch.repeat_count ?? null),
      series_id: ev.id,
      status: null,
    });
    await this.store.calendarEvents.patch(ev.id, { repeat_until: addDaysIso(original, -1), repeat_count: ev.repeat_count ? before : null });
    for (const x of this.exceptions().filter((x) => x.event_id === ev.id && x.occurrence_date >= original)) {
      await this.store.eventExceptions.patch(x.id, { event_id: next.id });
    }
    await this.reschedule();
    return next;
  }

  /** Completed / missed / cancelled (null: back to worked out from the date). */
  async setStatus(o: Occurrence, status: EventStatus | null): Promise<void> {
    if (o.event.recurrence === 'none') await this.updateSeries(o.event.id, { status });
    else await this.updateOccurrence(o.event, o.original, { status });
  }

  /** Deletes an event or series with its occurrence changes and files (only when the user confirms). */
  async remove(ev: CalendarEventRow): Promise<void> {
    for (const x of this.store.eventExceptions.items().filter((x) => x.event_id === ev.id && !x.deleted_at)) await this.store.eventExceptions.remove(x.id);
    await this.store.calendarEvents.remove(ev.id);
    await this.files.removeAllOf('calendar_event', [ev.id]).catch(() => undefined);
    await this.reschedule();
  }

  /** The change history for an event, its series and its occurrence changes (newest first). */
  async audit(ev: CalendarEventRow): Promise<FinanceAuditEntry[]> {
    const rows = this.seriesOf(ev).map((e) => e.id);
    const ids = new Set([...rows, ...this.store.eventExceptions.items().filter((x) => rows.includes(x.event_id)).map((x) => x.id)]);
    const all = await this.gateway.select<FinanceAuditEntry>('finance_audit', { orderBy: 'at', ascending: false, limit: 500 });
    return all.filter((a) => ids.has(a.row_id));
  }

  /**
   * Money that moved between two dates: daily money (one line per day), chit instalments paid,
   * lending payments, and bank interest credited. Read-only; each line opens its record.
   */
  moneyActivity(from: IsoDate, to: IsoDate): MoneyActivity[] {
    const inside = (d: string | null | undefined) => !!d && d >= from && d <= to;
    const out: MoneyActivity[] = [];
    const byDay = new Map<string, { inc: number; exp: number; n: number }>();
    for (const e of toEntries(this.store.transactions.items(), this.store.expenses.items())) {
      if (!inside(e.date) || e.type === 'transfer') continue;
      const d = byDay.get(e.date) ?? { inc: 0, exp: 0, n: 0 };
      d.n++;
      if (e.type === 'income') d.inc += e.amount;
      else d.exp += e.amount;
      byDay.set(e.date, d);
    }
    for (const [date, d] of byDay) {
      const parts = [d.exp ? `spent ${rupees(d.exp)}` : '', d.inc ? `received ${rupees(d.inc)}` : ''].filter(Boolean).join(' · ');
      out.push({ id: `money:${date}`, date, title: `${d.n} ${d.n === 1 ? 'transaction' : 'transactions'}`, subtitle: parts, amount: d.exp || d.inc, direction: d.exp ? 'out' : 'in', icon: 'wallet-outline', color: 'blue', link: '/money', queryParams: { date } });
    }
    const chits = new Map(this.store.chitFunds.items().map((c) => [c.id, c]));
    for (const r of this.store.chitInstallments.items()) {
      const c = chits.get(r.chit_id);
      if (r.deleted_at || !c || c.deleted_at || !r.paid_on || !inside(r.paid_on) || r.paid_amount <= 0) continue;
      out.push({ id: `chit:${r.id}`, date: r.paid_on, title: `${c.name} · month ${r.month_no}`, subtitle: 'Chit instalment paid', amount: r.paid_amount, direction: 'out', icon: 'people-outline', color: 'violet', link: `/chits/${c.id}` });
    }
    const recs = new Map(this.store.lendingRecords.items().map((r) => [r.id, r]));
    for (const p of this.store.lendingPayments.items()) {
      const r = recs.get(p.record_id);
      if (p.deleted_at || !r || r.deleted_at || !inside(p.paid_on)) continue;
      const lent = r.kind === 'lent';
      const given = p.kind === 'disbursement';
      out.push({
        id: `lend:${p.id}`,
        date: p.paid_on,
        title: r.person_name,
        subtitle: given ? (lent ? 'Lent' : 'Borrowed') : `${lent ? 'Received' : 'Repaid'} · interest ${rupees(p.interest_part)}`,
        amount: p.amount,
        direction: lent === given ? 'out' : 'in',
        icon: 'cash-outline',
        color: 'green',
        link: `/lending/${r.id}`,
      });
    }
    const accs = new Map(this.store.interestAccounts.items().map((a) => [a.id, a]));
    for (const e of this.store.interestEntries.items()) {
      const a = accs.get(e.account_id);
      if (e.deleted_at || !a || a.deleted_at || e.kind !== 'credit' || !inside(e.entry_date)) continue;
      out.push({ id: `int:${e.id}`, date: e.entry_date, title: a.nickname || a.institution, subtitle: 'Interest credited', amount: e.amount, direction: 'in', icon: 'business-outline', color: 'teal', link: `/bank-interest/${a.id}` });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  }

  private reschedule(): Promise<unknown> {
    return this.calendar.scheduleNotifications().catch(() => 0);
  }
}

const rupees = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
