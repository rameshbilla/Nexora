/** Trip reporting helpers: category, member and daily totals, budgets and duplicate checks. */
import { TripCategory } from '../../models/trips';
import { BalanceExpense, isExpenseFullyPaid } from './balances';

export interface ReportExpense extends BalanceExpense {
  title: string;
  category: TripCategory;
  spent_at: string;
}

export interface ReportFilter {
  from?: Date | null;
  to?: Date | null;
  /** Only expenses this member paid for or shares in. */
  memberId?: string | null;
  /** Include recorded-but-unpaid expenses (default true for reports). */
  includeUnpaid?: boolean;
}

export function filterExpenses<T extends ReportExpense>(list: readonly T[], f: ReportFilter = {}): T[] {
  return list.filter((e) => {
    if (e.deleted_at) return false;
    if (f.includeUnpaid === false && !isExpenseFullyPaid(e)) return false;
    const at = new Date(e.spent_at);
    if (f.from && at < f.from) return false;
    if (f.to && at > f.to) return false;
    if (f.memberId && !e.payers.some((p) => p.member_id === f.memberId) && !e.splits.some((s) => s.member_id === f.memberId)) return false;
    return true;
  });
}

export interface Slice<K extends string = string> {
  key: K;
  amount: number;
  count: number;
}

export function byCategory(list: readonly ReportExpense[], memberId?: string | null): Slice<TripCategory>[] {
  const m = new Map<TripCategory, Slice<TripCategory>>();
  for (const e of list) {
    const amount = memberId ? e.splits.filter((s) => s.member_id === memberId).reduce((s, x) => s + x.share_base, 0) : e.amount_base;
    if (!amount) continue;
    const s = m.get(e.category) ?? { key: e.category, amount: 0, count: 0 };
    s.amount += amount;
    s.count++;
    m.set(e.category, s);
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key));
}

/** Per member: what they paid and their share, over the given expenses. */
export function byMember(list: readonly ReportExpense[], memberIds: readonly string[]): { memberId: string; paid: number; share: number }[] {
  const rows = new Map(memberIds.map((id) => [id, { memberId: id, paid: 0, share: 0 }]));
  for (const e of list) {
    for (const p of e.payers) if (p.status === 'paid') (rows.get(p.member_id) ?? rows.set(p.member_id, { memberId: p.member_id, paid: 0, share: 0 }).get(p.member_id)!).paid += p.amount_base;
    for (const s of e.splits) (rows.get(s.member_id) ?? rows.set(s.member_id, { memberId: s.member_id, paid: 0, share: 0 }).get(s.member_id)!).share += s.share_base;
  }
  return [...rows.values()];
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Daily totals (local dates) from `from` to `to` inclusive, including zero days. */
export function daily(list: readonly ReportExpense[], from: Date, to: Date): { day: string; amount: number }[] {
  const totals = new Map<string, number>();
  for (const e of list) {
    const k = dayKey(new Date(e.spent_at));
    totals.set(k, (totals.get(k) ?? 0) + e.amount_base);
  }
  const out: { day: string; amount: number }[] = [];
  const cur = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  for (let guard = 0; cur <= end && guard < 400; guard++) {
    const k = dayKey(cur);
    out.push({ day: k, amount: totals.get(k) ?? 0 });
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

export interface BudgetLine {
  category: TripCategory | null;
  budget: number;
  actual: number;
  remaining: number;
  usedPct: number;
}

export function budgetVsActual(list: readonly ReportExpense[], budgets: ReadonlyArray<{ category: TripCategory | null; amount: number }>, tripBudget: number | null): BudgetLine[] {
  const live = list.filter((e) => !e.deleted_at);
  const lines: BudgetLine[] = [];
  const total = tripBudget ?? budgets.find((b) => b.category === null)?.amount ?? null;
  const line = (category: TripCategory | null, budget: number) => {
    const actual = live.filter((e) => category === null || e.category === category).reduce((s, e) => s + e.amount_base, 0);
    return { category, budget, actual, remaining: budget - actual, usedPct: budget > 0 ? Math.round((actual / budget) * 100) : 0 };
  };
  if (total !== null) lines.push(line(null, total));
  for (const b of budgets) if (b.category) lines.push(line(b.category, b.amount));
  return lines;
}

export interface DuplicateCandidate {
  title: string;
  amount_base: number;
  spent_at: string;
  payerIds: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Likely duplicates of a new expense: same amount, same day, overlapping payer and a similar
 * title. Used to warn before saving; the server separately rejects double submissions.
 */
export function findDuplicates<T extends ReportExpense>(c: DuplicateCandidate, list: readonly T[], ignoreId?: string): T[] {
  const day = dayKey(new Date(c.spent_at));
  const words = new Set(norm(c.title).split(' ').filter((w) => w.length > 2));
  return list.filter((e) => {
    if (e.deleted_at || e.id === ignoreId) return false;
    if (e.amount_base !== c.amount_base || dayKey(new Date(e.spent_at)) !== day) return false;
    if (!e.payers.some((p) => c.payerIds.includes(p.member_id))) return false;
    const other = norm(e.title);
    return !words.size || other === norm(c.title) || [...words].some((w) => other.includes(w));
  });
}
