import { Injectable } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { formatInr } from '../../shared/domain/money';
import { ReminderDraft } from '../../shared/domain/reminders';
import { isNative } from '../native/platform';

/** Stable 31-bit integer id derived from the reminder's dedupe key (Android needs int ids). */
export function notificationId(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  return Math.abs(h) % 2_147_483_647;
}

/**
 * Schedules on-device reminders. Notifications carry only a title and amount, never
 * message text. Scheduling is idempotent: the same reminder keeps the same id.
 */
@Injectable({ providedIn: 'root' })
export class ReminderSchedulerService {
  async ensurePermission(): Promise<boolean> {
    if (!isNative()) return false;
    const cur = await LocalNotifications.checkPermissions();
    if (cur.display === 'granted') return true;
    const req = await LocalNotifications.requestPermissions();
    return req.display === 'granted';
  }

  async sync(drafts: readonly ReminderDraft[], quiet: { start: string | null; end: string | null }): Promise<number> {
    if (!isNative() || !(await this.ensurePermission())) return 0;
    const pending = await LocalNotifications.getPending();
    const wanted = new Map(drafts.map((d) => [notificationId(d.dedupe_key), d]));
    // Notifications marked `keep` (e.g. the monthly report) are not reminders: leave them alone.
    const stale = pending.notifications.filter((n) => !wanted.has(n.id) && !(n.extra as { keep?: boolean } | undefined)?.keep);
    if (stale.length) await LocalNotifications.cancel({ notifications: stale.map((n) => ({ id: n.id })) });

    const existing = new Set(pending.notifications.map((n) => n.id));
    const toAdd = [...wanted.entries()]
      .filter(([id]) => !existing.has(id))
      .map(([id, d]) => ({
        id,
        title: d.title,
        body: d.amount ? `${formatInr(d.amount)} · ${d.subtitle}` : d.subtitle,
        schedule: { at: shiftOutOfQuietHours(new Date(d.remind_at), quiet), allowWhileIdle: true },
        extra: { link: linkFor(d) },
        smallIcon: 'ic_stat_nexora',
      }));
    if (toAdd.length) await LocalNotifications.schedule({ notifications: toAdd });
    return toAdd.length;
  }

  async cancelAll(): Promise<void> {
    if (!isNative()) return;
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
  }
}

function linkFor(d: ReminderDraft): string {
  switch (d.entity_type) {
    case 'bill':
      return `/finance/bills/${d.entity_id}`; // opens the bill in Bills Manager (or the card bill)
    case 'emi':
      return `/finance/loans/${d.entity_id}`;
    case 'policy':
      return `/finance/policies/${d.entity_id}`;
    case 'warranty':
      return `/warranties/${d.entity_id}`;
    case 'vault':
      // A document id, or a vehicle's id for dates entered on the vehicle (the page redirects).
      return `/vault/doc/${d.entity_id}`;
    case 'note':
      return `/notes/${d.entity_id}`;
    case 'chit':
      return `/chits/${d.entity_id}`;
    case 'lending':
      return `/lending/${d.entity_id}`;
    case 'interest':
      return `/bank-interest/${d.entity_id}`;
    case 'task':
      return `/tasks/${d.entity_id}`;
    case 'medicine':
      return `/medicines/${d.entity_id}`;
    case 'link':
      return `/links/${d.entity_id}`;
    case 'event':
      // entity_id is '<event id>?on=<date>' so the notification opens that occurrence.
      return `/events/${d.entity_id}`;
    default:
      return '/tabs/calendar';
  }
}

/** Moves a reminder that falls inside quiet hours (e.g. 22:00–07:00) to the end of them. */
export function shiftOutOfQuietHours(at: Date, quiet: { start: string | null; end: string | null }): Date {
  if (!quiet.start || !quiet.end) return at;
  const [sh, sm] = quiet.start.split(':').map(Number);
  const [eh, em] = quiet.end.split(':').map(Number);
  const mins = at.getHours() * 60 + at.getMinutes();
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  const inQuiet = start > end ? mins >= start || mins < end : mins >= start && mins < end;
  if (!inQuiet) return at;
  const out = new Date(at);
  if (start > end && mins >= start) out.setDate(out.getDate() + 1);
  out.setHours(eh, em, 0, 0);
  return out;
}
