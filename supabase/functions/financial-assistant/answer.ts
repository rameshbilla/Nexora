/** Deterministic parts of the assistant: periods, formatting and the hallucination guard. */

export interface Item {
  label: string;
  amount: number | null;
  detail: string;
}

export interface Reply {
  answer: string;
  items: Item[];
  total: number | null;
  totalLabel: string | null;
  suggestions: string[];
}

export type Period = 'this_month' | 'last_month' | 'last_3_months' | 'last_6_months' | 'this_year';

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Date range for a period, in IST calendar terms. */
export function periodRange(p: Period | null, now = new Date()): { from: string; to: string; label: string } {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  switch (p ?? 'this_month') {
    case 'last_month':
      return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))), label: 'last month' };
    case 'last_3_months':
      return { from: iso(new Date(Date.UTC(y, m - 2, 1))), to: iso(ist), label: 'the last 3 months' };
    case 'last_6_months':
      return { from: iso(new Date(Date.UTC(y, m - 5, 1))), to: iso(ist), label: 'the last 6 months' };
    case 'this_year':
      return { from: iso(new Date(Date.UTC(y, 0, 1))), to: iso(ist), label: 'this year' };
    default:
      return { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(ist), label: 'this month' };
  }
}

export function inr(paise: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: paise % 100 === 0 ? 0 : 2 }).format(paise / 100);
}

export function dueText(days: number): string {
  if (days < 0) return `Overdue by ${-days} day${days === -1 ? '' : 's'}`;
  if (days === 0) return 'Due today';
  return `Due in ${days} day${days === 1 ? '' : 's'}`;
}

/**
 * True when the model's prose contains a number that does not appear in the computed
 * results. Such replies are discarded in favour of a fixed sentence, so the assistant
 * can never present an invented figure.
 */
export function mentionsUnknownNumbers(answer: string, reply: Omit<Reply, 'answer' | 'suggestions'>): boolean {
  const allowed = new Set<string>();
  const add = (n: number) => {
    allowed.add(String(n));
    allowed.add(String(Math.round(n / 100)));
    allowed.add(inr(n).replace(/[^\d.]/g, ''));
  };
  for (const i of reply.items) {
    if (i.amount !== null) add(i.amount);
    for (const d of i.detail.match(/\d+(?:\.\d+)?/g) ?? []) allowed.add(d);
  }
  if (reply.total !== null) add(reply.total);
  allowed.add(String(reply.items.length));
  const found = answer.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? [];
  return found.some((n) => !allowed.has(n));
}
