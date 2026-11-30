import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { debounceTime, Subscription } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { isQueued } from '../../../core/data/data-gateway';
import { BalanceSheet, computeBalances, MemberBalance, suggestSettlements, SuggestedTransfer } from '../../../shared/domain/trip/balances';
import { buildExpense, ExpenseDraft } from '../../../shared/domain/trip/expense-builder';
import { convert, formatMoney } from '../../../shared/domain/trip/money';
import { PaymentMethod, SettlementStatus, Trip, TripActivity, TripBudget, TripCategory, TripExpense, TripMember, TripReceipt } from '../../../shared/models/trips';
import { SettlementWithEvents, TripsRepository, WriteResult } from '../data/trips.repository';

export interface ExpenseForm {
  id?: string;
  baseVersion?: number;
  title: string;
  category: TripCategory;
  notes: string;
  spentAt: string;
  location: string | null;
  reference: string | null;
  draft: Omit<ExpenseDraft, 'baseCurrency'>;
}

export interface SettlementForm {
  fromMemberId: string;
  toMemberId: string;
  amount: number;
  currency: string;
  fxRate: string;
  method: PaymentMethod;
  paidAt: string;
  reference: string | null;
  note: string;
  proofPath: string | null;
  /** Recorder asks for completed; the server keeps it pending unless they may confirm. */
  markReceived: boolean;
  reversesId?: string | null;
}

export type SaveOutcome = { kind: 'saved'; id: string } | { kind: 'queued'; id: string };

/**
 * State for the trip that is open. Loads every record of the trip once, keeps them fresh via
 * Realtime, and derives balances, suggestions and summaries with the pure engine in
 * shared/domain/trip. Components only read these signals and call the actions.
 */
@Injectable({ providedIn: 'root' })
export class TripStore {
  private readonly repo = inject(TripsRepository);
  private readonly auth = inject(AuthService);
  private sub: Subscription | null = null;

  readonly tripId = signal<string | null>(null);
  readonly trip = signal<Trip | null>(null);
  readonly members = signal<TripMember[]>([]);
  readonly expenses = signal<TripExpense[]>([]);
  readonly settlements = signal<SettlementWithEvents[]>([]);
  readonly activity = signal<TripActivity[]>([]);
  readonly budgets = signal<TripBudget[]>([]);
  readonly receipts = signal<TripReceipt[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Writes made offline that are waiting to sync (shown as "Waiting to sync"). */
  readonly pendingIds = signal<Set<string>>(new Set());

  readonly currency = computed(() => this.trip()?.base_currency ?? 'INR');
  readonly activeMembers = computed(() => this.members().filter((m) => m.status !== 'removed'));
  readonly me = computed(() => this.members().find((m) => m.user_id === this.auth.userId()) ?? null);
  readonly myRole = computed(() => this.me()?.role ?? null);
  readonly isAdmin = computed(() => this.myRole() === 'admin');
  readonly canEdit = computed(() => (this.myRole() === 'admin' || this.myRole() === 'member') && this.trip()?.status !== 'archived');
  readonly liveExpenses = computed(() => this.expenses().filter((e) => !e.deleted_at));

  /** Every amount on the trip screens derives from this sheet. */
  readonly sheet = computed<BalanceSheet>(() =>
    computeBalances(
      this.members().map((m) => m.id),
      this.expenses(),
      this.settlements(),
    ),
  );
  readonly suggestions = computed<SuggestedTransfer[]>(() => suggestSettlements(this.sheet().members, this.members().map((m) => m.id)));
  readonly myBalance = computed<MemberBalance | null>(() => this.balanceOf(this.me()?.id ?? ''));
  readonly totalSpent = computed(() => this.liveExpenses().reduce((s, e) => s + e.amount_base, 0));

  constructor() {
    // Queued offline writes are replayed when the connection returns; reload afterwards.
    const online = () => setTimeout(() => void this.reload(), 2500);
    window.addEventListener('online', online);
    inject(DestroyRef).onDestroy(() => {
      this.sub?.unsubscribe();
      window.removeEventListener('online', online);
    });
  }

  async open(tripId: string, force = false): Promise<void> {
    if (this.tripId() !== tripId) {
      this.reset();
      this.tripId.set(tripId);
      this.sub?.unsubscribe();
      this.sub = this.repo
        .watch(tripId)
        .pipe(debounceTime(500))
        .subscribe(() => void this.reload());
      await this.reload(true);
    } else if (force) {
      await this.reload(true);
    }
  }

  async reload(showSpinner = false): Promise<void> {
    const id = this.tripId();
    if (!id) return;
    if (showSpinner) this.loading.set(true);
    this.error.set(null);
    try {
      const [trips, members, expenses, settlements, activity, budgets, receipts] = await Promise.all([
        this.repo.trips(),
        this.repo.members(id),
        this.repo.expenses(id),
        this.repo.settlements(id),
        this.repo.activity(id),
        this.repo.budgets(id),
        this.repo.receipts(id).catch(() => [] as TripReceipt[]),
      ]);
      if (this.tripId() !== id) return;
      this.trip.set(trips.find((t) => t.id === id) ?? null);
      this.members.set(members);
      // Keep optimistic offline rows until the server has them; then drop the local copy.
      // Expenses keep their client-generated id; settlements are matched by idempotency key.
      const pending = this.pendingIds();
      const serverExpenses = new Map(expenses.map((e) => [e.id, e]));
      const serverKeys = new Set(settlements.map((s) => s.idempotency_key));
      const localExpenses = this.expenses().filter((e) => pending.has(e.id) && (!serverExpenses.has(e.id) || serverExpenses.get(e.id)!.version < e.version || (!!e.deleted_at && !serverExpenses.get(e.id)!.deleted_at)));
      const localSettlements = this.settlements().filter((s) => pending.has(s.id) && !serverKeys.has(s.idempotency_key));
      this.expenses.set([...expenses.filter((e) => !localExpenses.some((l) => l.id === e.id)), ...localExpenses]);
      this.settlements.set([...settlements, ...localSettlements]);
      const still = new Set([...localExpenses.map((e) => e.id), ...localSettlements.map((s) => s.id)]);
      if (still.size !== pending.size) this.pendingIds.set(still);
      this.activity.set(activity);
      this.budgets.set(budgets);
      this.receipts.set(receipts);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load this trip.');
    } finally {
      this.loading.set(false);
    }
  }

  reset(): void {
    this.tripId.set(null);
    this.trip.set(null);
    this.members.set([]);
    this.expenses.set([]);
    this.settlements.set([]);
    this.activity.set([]);
    this.budgets.set([]);
    this.receipts.set([]);
    this.error.set(null);
  }

  // ---- lookups ---------------------------------------------------------------------------------

  member(id: string | null | undefined): TripMember | undefined {
    return this.members().find((m) => m.id === id);
  }

  name(id: string | null | undefined): string {
    const m = this.member(id);
    if (!m) return 'Former member';
    return m.id === this.me()?.id ? `${m.display_name} (you)` : m.display_name;
  }

  balanceOf(memberId: string): MemberBalance | null {
    return this.sheet().members.find((b) => b.memberId === memberId) ?? null;
  }

  expense(id: string): TripExpense | undefined {
    return this.expenses().find((e) => e.id === id);
  }

  money(minor: number, currency = this.currency()): string {
    return formatMoney(minor, currency);
  }

  /** Offline trip writes the server refused when they were replayed. */
  syncIssues() {
    return this.repo.syncIssues();
  }

  isPending(id: string): boolean {
    return this.pendingIds().has(id);
  }

  // ---- actions ---------------------------------------------------------------------------------

  /** Validates and saves an expense. Rounding happens once, here, through the engine. */
  async saveExpense(f: ExpenseForm): Promise<SaveOutcome> {
    const trip = this.trip();
    if (!trip) throw new Error('Trip not loaded.');
    const built = buildExpense({ ...f.draft, baseCurrency: trip.base_currency });
    if (!built.ok) throw new Error(built.error);
    const id = f.id ?? crypto.randomUUID();
    const key = crypto.randomUUID();
    const payload = {
      trip_id: trip.id,
      id,
      idempotency_key: key,
      base_version: f.baseVersion ?? null,
      title: f.title.trim(),
      category: f.category,
      notes: f.notes.trim(),
      spent_at: f.spentAt,
      location: f.location?.trim() || null,
      reference: f.reference?.trim() || null,
      currency: f.draft.currency.toUpperCase(),
      split_method: f.draft.splitMethod,
      ...built.expense,
    };
    const r = await this.repo.saveExpense(payload);
    if (isQueued(r)) {
      this.markPending(id);
      const now = new Date().toISOString();
      const local: TripExpense = {
        ...(payload as unknown as TripExpense),
        fx_at: null,
        // One ahead of the server copy, so the local edit is shown until the server catches up.
        version: (f.baseVersion ?? 0) + 1,
        created_by: this.auth.userId() ?? '',
        updated_by: null,
        created_at: now,
        updated_at: now,
        deleted_at: null,
        payers: built.expense.payers.map((p) => ({ ...p, id: crypto.randomUUID(), expense_id: id })),
        splits: built.expense.splits.map((s) => ({ ...s, id: crypto.randomUUID(), expense_id: id })),
      };
      this.expenses.update((list) => [local, ...list.filter((e) => e.id !== id)]);
      return { kind: 'queued', id };
    }
    await this.reload();
    return { kind: 'saved', id: (r as WriteResult).id };
  }

  async deleteExpense(e: TripExpense): Promise<'deleted' | 'queued'> {
    const r = await this.repo.deleteExpense(e.id, e.version || null, crypto.randomUUID());
    if (isQueued(r)) {
      this.markPending(e.id);
      this.expenses.update((list) => list.map((x) => (x.id === e.id ? { ...x, deleted_at: new Date().toISOString() } : x)));
      return 'queued';
    }
    await this.reload();
    return 'deleted';
  }

  async recordSettlement(f: SettlementForm): Promise<SaveOutcome & { status?: SettlementStatus }> {
    const trip = this.trip();
    if (!trip) throw new Error('Trip not loaded.');
    if (f.fromMemberId === f.toMemberId) throw new Error('Payer and receiver must be different people.');
    if (!Number.isSafeInteger(f.amount) || f.amount <= 0) throw new Error('Enter an amount greater than zero.');
    if (!f.paidAt) throw new Error('Enter when the money was paid.');
    const same = f.currency.toUpperCase() === trip.base_currency;
    const rate = same ? '1' : f.fxRate;
    let amountBase: number;
    try {
      amountBase = convert(f.amount, rate, f.currency, trip.base_currency);
    } catch {
      throw new Error('Check the exchange rate.');
    }
    const key = crypto.randomUUID();
    const r = await this.repo.recordSettlement({
      trip_id: trip.id,
      idempotency_key: key,
      from_member_id: f.fromMemberId,
      to_member_id: f.toMemberId,
      currency: f.currency.toUpperCase(),
      amount: f.amount,
      fx_rate: rate,
      amount_base: amountBase,
      method: f.method,
      paid_at: f.paidAt,
      reference: f.reference?.trim() || null,
      note: f.note.trim(),
      proof_path: f.proofPath,
      status: f.markReceived ? 'completed' : 'pending',
      reverses_id: f.reversesId ?? null,
    });
    if (isQueued(r)) {
      const id = crypto.randomUUID();
      this.markPending(id);
      const now = new Date().toISOString();
      // Offline: shown as pending until the server confirms; it never counts before that.
      this.settlements.update((list) => [
        {
          id,
          trip_id: trip.id,
          from_member_id: f.fromMemberId,
          to_member_id: f.toMemberId,
          currency: f.currency,
          amount: f.amount,
          fx_rate: rate,
          amount_base: amountBase,
          method: f.method,
          paid_at: f.paidAt,
          reference: f.reference,
          proof_path: f.proofPath,
          status: 'pending',
          note: f.note,
          reverses_id: f.reversesId ?? null,
          idempotency_key: key,
          created_by: this.auth.userId() ?? '',
          created_at: now,
          updated_at: now,
          events: [],
        },
        ...list,
      ]);
      return { kind: 'queued', id };
    }
    await this.reload();
    const w = r as WriteResult;
    return { kind: 'saved', id: w.id, status: w.status as SettlementStatus };
  }

  async setSettlementStatus(id: string, status: SettlementStatus, note = ''): Promise<void> {
    await this.repo.setSettlementStatus(id, status, note);
    await this.reload();
  }

  async saveMember(p: { id?: string; display_name: string; email?: string | null; phone?: string | null; role: string; invite?: boolean }) {
    const m = await this.repo.saveMember({ trip_id: this.tripId()!, ...p });
    await this.reload();
    return m;
  }

  async removeMember(id: string) {
    const r = await this.repo.removeMember(id);
    await this.reload();
    return r;
  }

  async updateTrip(patch: Parameters<TripsRepository['updateTrip']>[1]) {
    const t = await this.repo.updateTrip(this.tripId()!, patch);
    this.trip.set(t);
    await this.reload();
    return t;
  }

  async addReceipt(file: File, link: { expense_id?: string; settlement_id?: string }) {
    const r = await this.repo.addReceipt(this.tripId()!, file, link);
    this.receipts.update((l) => [...l, r]);
    return r;
  }

  async hideReceipt(id: string) {
    await this.repo.hideReceipt(id);
    this.receipts.update((l) => l.filter((r) => r.id !== id));
  }

  fileUrl(path: string) {
    return this.repo.fileUrl(path);
  }

  uploadProof(file: File) {
    return this.repo.uploadFile(this.tripId()!, file);
  }

  async saveBudget(category: TripCategory | null, amount: number | null) {
    const existing = this.budgets().find((b) => b.category === category);
    if (amount === null || amount <= 0) {
      if (existing) await this.repo.deleteBudget(existing.id);
    } else {
      await this.repo.saveBudget({ id: existing?.id, trip_id: this.tripId()!, category, amount });
    }
    this.budgets.set(await this.repo.budgets(this.tripId()!));
  }

  private markPending(id: string) {
    this.pendingIds.update((s) => new Set([...s, id]));
  }
}
