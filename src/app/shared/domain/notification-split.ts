/**
 * The bell list keeps unread notifications and those read in the last day; older read ones move
 * to the history (Profile → Notifications), where they stay until the user deletes them. Pure.
 */
import { AppNotification } from '../models/domain';

export const KEEP_READ_MS = 24 * 60 * 60 * 1000;

export interface NotificationSplit {
  /** Bell list: unread, or read within the last day. Newest first. */
  recent: AppNotification[];
  /** Read more than a day ago. Newest first. */
  history: AppNotification[];
}

const sent = (n: AppNotification) => n.sent_at ?? n.created_at;

export function splitNotifications(items: readonly AppNotification[], now: Date = new Date()): NotificationSplit {
  const cut = now.getTime() - KEEP_READ_MS;
  const live = items.filter((n) => !n.deleted_at).sort((a, b) => sent(b).localeCompare(sent(a)));
  const old = (n: AppNotification) => !!n.read_at && new Date(n.read_at).getTime() <= cut;
  return { recent: live.filter((n) => !old(n)), history: live.filter(old) };
}

/** History grouped by the day it was sent ("Today", "Yesterday", "12 Dec 2026"). */
export function byDay(items: readonly AppNotification[], now: Date = new Date()): Array<{ label: string; items: AppNotification[] }> {
  const fmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const today = key(now);
  const yesterday = key(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups = new Map<string, { label: string; items: AppNotification[] }>();
  for (const n of items) {
    const d = new Date(sent(n));
    const k = key(d);
    const g = groups.get(k) ?? { label: k === today ? 'Today' : k === yesterday ? 'Yesterday' : fmt.format(d), items: [] };
    g.items.push(n);
    groups.set(k, g);
  }
  return [...groups.values()];
}
