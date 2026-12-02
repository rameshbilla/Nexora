/**
 * Subscription detection from transactions. Pure.
 *
 * Payments to the same payee, of about the same amount, at a regular interval (weekly,
 * monthly, quarterly or yearly) are a subscription: Netflix, Spotify, a mobile recharge,
 * a gym. Well-known services need two payments; anything else needs three, so a couple of
 * coincidental payments are not flagged. Results are suggestions the user confirms.
 */
import { IsoDate, Paise, Subscription, SubscriptionCycle, Transaction } from '../models/domain';
import { payeeKey, samePayee } from './category-rules';
import { addDays, toIsoDate } from './dates';
import { countable } from './summary';

export interface DetectedSubscription {
  service: string;
  key: string;
  amount: Paise;
  cycle: SubscriptionCycle;
  lastPaid: IsoDate;
  nextRenewal: IsoDate;
  payments: number;
  transactionIds: string[];
  /** Cost per year at the latest amount. */
  yearly: Paise;
}

/** Services people subscribe to in India. Two payments are enough for these. */
const KNOWN =
  /netflix|spotify|prime|amazon\s*prime|hotstar|jio\s*cinema|jiocinema|zee5|sonyliv|sony\s*liv|youtube|google\s*(?:one|play|storage)|apple|icloud|microsoft|office\s*365|linkedin|swiggy\s*one|zomato\s*gold|cult|gym|airtel|jio|vodafone|\bvi\b|bsnl|act\s*fibernet|hathway|tata\s*play|dish\s*tv|sun\s*direct|audible|kindle|chatgpt|openai|claude|anthropic|canva|notion|dropbox|adobe/i;

const CYCLES: Array<{ cycle: SubscriptionCycle; min: number; max: number; days: number }> = [
  { cycle: 'weekly', min: 6, max: 8, days: 7 },
  { cycle: 'monthly', min: 26, max: 35, days: 30 },
  { cycle: 'quarterly', min: 84, max: 96, days: 91 },
  { cycle: 'yearly', min: 350, max: 380, days: 365 },
];

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function similarAmount(a: Paise, b: Paise): boolean {
  return Math.abs(a - b) <= Math.max(20_00, Math.round(Math.max(a, b) * 0.1));
}

function nameOf(t: Transaction): string {
  const n = (t.counterparty ?? '').replace(/@.*/, '').replace(/[_.\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return n.length <= 4 ? n.toUpperCase() : n.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function detectSubscriptions(txns: readonly Transaction[], existing: readonly Subscription[] = [], today: Date = new Date()): DetectedSubscription[] {
  const debits = txns.filter((t) => countable(t) && t.direction === 'debit').sort((a, b) => a.txn_at.localeCompare(b.txn_at));
  const groups = new Map<string, Transaction[]>();
  for (const t of debits) {
    const key = payeeKey(t.counterparty);
    if (!key) continue;
    const hit = [...groups.keys()].find((k) => samePayee(k, key));
    const k = hit ?? key;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const known = existing.filter((s) => !s.deleted_at && s.status !== 'rejected').map((s) => payeeKey(s.service));

  const out: DetectedSubscription[] = [];
  for (const [key, list] of groups) {
    if (known.some((k) => samePayee(k, key))) continue;
    // The run of payments that matches the latest amount.
    const latest = list[list.length - 1];
    const series = list.filter((t) => similarAmount(t.amount, latest.amount));
    const isKnown = KNOWN.test(latest.counterparty ?? '') || KNOWN.test(key);
    if (series.length < (isKnown ? 2 : 3)) continue;

    const gaps: number[] = [];
    for (let i = 1; i < series.length; i++) gaps.push((new Date(series[i].txn_at).getTime() - new Date(series[i - 1].txn_at).getTime()) / 86_400_000);
    // Two payments on the same day are a split order, not a cycle.
    if (gaps.some((g) => g < 4)) continue;
    const gap = median(gaps);
    const c = CYCLES.find((x) => gap >= x.min && gap <= x.max);
    if (!c) continue;
    // Most gaps must fit the cycle (one missed month is fine).
    const fitting = gaps.filter((g) => g >= c.min && g <= c.max * 2 + 2).length;
    if (fitting < gaps.length) continue;

    const last = new Date(latest.txn_at);
    // Stopped: no payment for more than two cycles.
    if ((today.getTime() - last.getTime()) / 86_400_000 > c.days * 2 + 5) continue;
    let next = addDays(last, c.days);
    while (next < today) next = addDays(next, c.days);
    const perYear = c.cycle === 'weekly' ? 52 : c.cycle === 'monthly' ? 12 : c.cycle === 'quarterly' ? 4 : 1;
    out.push({
      service: nameOf(latest),
      key,
      amount: latest.amount,
      cycle: c.cycle,
      lastPaid: toIsoDate(last),
      nextRenewal: toIsoDate(next),
      payments: series.length,
      transactionIds: series.map((t) => t.id),
      yearly: latest.amount * perYear,
    });
  }
  return out.sort((a, b) => b.yearly - a.yearly);
}
