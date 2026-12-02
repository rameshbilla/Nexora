/**
 * Unusual spending. Pure.
 *
 *  - Possible duplicate: two debits of the same amount to the same payee within 24 hours.
 *  - Unusually large: a debit over ₹5,000 and more than 4× the user's typical (median) spend
 *    over the last 90 days.
 *  - Category spike: a category's spending in the last 7 days is more than double its weekly
 *    average over the 8 weeks before (and at least ₹1,000 more).
 * Each finding has a stable key so it is announced only once.
 */
import { Paise, Transaction, TransactionCategory } from '../models/domain';
import { payeeKey, samePayee } from './category-rules';
import { formatInr } from './money';
import { countable } from './summary';

export type AnomalyKind = 'duplicate' | 'large' | 'spike';

export interface Anomaly {
  key: string;
  kind: AnomalyKind;
  title: string;
  detail: string;
  amount: Paise;
  at: string;
  /** Transaction to open, when there is one. */
  transactionId: string | null;
}

const DAY = 86_400_000;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function findAnomalies(txns: readonly Transaction[], categories: readonly TransactionCategory[], today: Date = new Date(), lookbackDays = 14): Anomaly[] {
  const now = today.getTime();
  const debits = txns.filter((t) => countable(t) && t.direction === 'debit').sort((a, b) => a.txn_at.localeCompare(b.txn_at));
  const recent = debits.filter((t) => now - new Date(t.txn_at).getTime() <= lookbackDays * DAY && new Date(t.txn_at).getTime() <= now + DAY);
  const out: Anomaly[] = [];

  // Duplicates.
  for (let i = 0; i < recent.length; i++) {
    for (let j = i + 1; j < recent.length; j++) {
      const a = recent[i];
      const b = recent[j];
      const gap = new Date(b.txn_at).getTime() - new Date(a.txn_at).getTime();
      if (gap > DAY) break;
      // Different references mean two real payments only when both have one and they differ.
      if (a.amount !== b.amount || !samePayee(payeeKey(a.counterparty), payeeKey(b.counterparty))) continue;
      if (a.reference && b.reference && a.reference === b.reference) continue;
      out.push({
        key: `dup:${a.id}:${b.id}`,
        kind: 'duplicate',
        title: `Possible double charge: ${b.counterparty ?? 'payment'}`,
        detail: `${formatInr(b.amount)} was paid twice within ${Math.max(1, Math.round(gap / 3_600_000))} hour(s). Check with your bank if you paid only once.`,
        amount: b.amount,
        at: b.txn_at,
        transactionId: b.id,
      });
    }
  }

  // Unusually large.
  const history = debits.filter((t) => {
    const age = now - new Date(t.txn_at).getTime();
    return age > 0 && age <= 90 * DAY;
  });
  if (history.length >= 10) {
    const typical = median(history.map((t) => t.amount));
    for (const t of recent) {
      if (t.amount >= 5_000_00 && t.amount > typical * 4) {
        out.push({
          key: `large:${t.id}`,
          kind: 'large',
          title: `Large payment: ${formatInr(t.amount)}`,
          detail: `To ${t.counterparty ?? 'someone'}. Your usual payment is about ${formatInr(Math.round(typical))}.`,
          amount: t.amount,
          at: t.txn_at,
          transactionId: t.id,
        });
      }
    }
  }

  // Category spikes (last 7 days vs the 8 weeks before).
  const week = debits.filter((t) => t.category_id && now - new Date(t.txn_at).getTime() <= 7 * DAY);
  const base = debits.filter((t) => {
    const age = now - new Date(t.txn_at).getTime();
    return t.category_id && age > 7 * DAY && age <= 63 * DAY;
  });
  const sum = (list: Transaction[], id: string) => list.filter((t) => t.category_id === id).reduce((s, t) => s + t.amount, 0);
  for (const id of new Set(week.map((t) => t.category_id!))) {
    const thisWeek = sum(week, id);
    const avg = sum(base, id) / 8;
    if (avg > 0 && thisWeek > avg * 2 && thisWeek - avg >= 1_000_00) {
      const name = categories.find((c) => c.id === id)?.name ?? 'A category';
      const weekNo = Math.floor(now / (7 * DAY));
      out.push({
        key: `spike:${id}:${weekNo}`,
        kind: 'spike',
        title: `${name} spending is up this week`,
        detail: `${formatInr(thisWeek)} in the last 7 days, about ${Math.round(thisWeek / avg)}× your usual ${formatInr(Math.round(avg))} a week.`,
        amount: thisWeek,
        at: today.toISOString(),
        transactionId: null,
      });
    }
  }

  return out.sort((a, b) => b.at.localeCompare(a.at));
}
