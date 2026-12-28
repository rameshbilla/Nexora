import { AppNotification, EventCategory, IsoDate } from '../models/domain';
import { toIsoDate } from './dates';
import { Occurrence } from './events';
import { Holiday, HOLIDAY_LABEL } from './holidays';

/** Which animation a banner plays. */
export type BannerScene = 'birthday' | 'love' | 'flowers';

export interface TodayBanner {
  id: string;
  scene: BannerScene;
  kicker: string;
  title: string;
  sub: string;
  /** The event whose attached photo is shown (null for a holiday). */
  eventId: string | null;
  link: string;
  query: Record<string, string>;
}

/** Cake for birthdays, hearts for anniversaries, weddings and engagements, flowers for the rest. */
export function sceneFor(c: EventCategory): BannerScene {
  if (c === 'birthday') return 'birthday';
  return c === 'anniversary' || c === 'wedding' || c === 'engagement' ? 'love' : 'flowers';
}

/** One banner per event today, then one for the day's holidays together. */
export function bannersFor(events: readonly Occurrence[], holidays: readonly Holiday[]): TodayBanner[] {
  const out = events.map((o): TodayBanner => {
    const c = o.event.category;
    const kicker = c === 'birthday' ? 'Happy birthday!' : c === 'anniversary' ? 'Happy anniversary!' : `Today · ${o.info.label}`;
    const sub = [o.badge, o.startTime, o.location].filter(Boolean).join(' · ');
    return { id: o.key, scene: sceneFor(c), kicker, title: o.title, sub, eventId: o.event.id, link: `/events/${o.event.id}`, query: { on: o.original } };
  });
  if (holidays.length) {
    const kind = holidays.some((h) => h.kind === 'public') ? 'public' : 'optional';
    out.push({ id: 'holiday', scene: 'flowers', kicker: 'Today', title: holidays.map((h) => h.name).join(' · '), sub: HOLIDAY_LABEL[kind], eventId: null, link: '/events/holidays', query: {} });
  }
  return out;
}

/** Unread notifications sent on a local day, newest first. */
export function notificationsOn(items: readonly AppNotification[], day: IsoDate): AppNotification[] {
  const sent = (n: AppNotification) => n.sent_at ?? n.created_at;
  return items.filter((n) => !n.deleted_at && !n.read_at && toIsoDate(new Date(sent(n))) === day).sort((a, b) => sent(b).localeCompare(sent(a)));
}
