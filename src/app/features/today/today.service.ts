import { computed, inject, Injectable, signal } from '@angular/core';
import { AppConfigService } from '../../core/config/app-config.service';
import { DataStore } from '../../core/state/data-store';
import { TourService } from '../../core/ui/tour.service';
import { todayIso } from '../../shared/domain/day-math';
import { HOLIDAY_LABEL, holidaysOn } from '../../shared/domain/holidays';
import { bannersFor, notificationsOn } from '../../shared/domain/today';
import { dueLabel } from '../../shared/domain/tasks';
import { AppNotification, Paise, TileColor } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';
import { EventsService } from '../events/events.service';
import { TasksService } from '../tasks/tasks.service';

/** The day the user chose "Don't show again today". */
const MUTED_KEY = 'nx.today.muted';

export interface TodayItem {
  id: string;
  title: string;
  sub: string;
  icon: string;
  color: TileColor;
  amount: Paise | null;
  link: string;
  query: Record<string, string>;
  notification?: AppNotification;
}

export interface TodayGroup {
  label: string;
  items: TodayItem[];
}

/** What today holds: the Home banners, and the popup shown when the app opens. */
@Injectable({ providedIn: 'root' })
export class TodayService {
  private readonly store = inject(DataStore);
  private readonly calendar = inject(CalendarService);
  private readonly events = inject(EventsService);
  private readonly tasks = inject(TasksService);
  private readonly config = inject(AppConfigService);
  private readonly tour = inject(TourService);

  /** Today's date; moves on when the app is brought back on another day. */
  readonly today = signal(todayIso());
  private readonly ready = signal(false);
  private readonly closedOn = signal<string | null>(null);

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.checkDay();
    });
  }

  checkDay(): void {
    this.today.set(todayIso());
  }

  /** Home calls this once its data is in (after a moment, so a first-visit tour goes first). */
  dataReady(): void {
    if (!this.ready()) setTimeout(() => this.ready.set(true), 1200);
  }

  private readonly occurrences = computed(() => this.events.occurrences(this.today(), this.today()).filter((o) => o.status !== 'cancelled'));
  readonly banners = computed(() => bannersFor(this.occurrences(), holidaysOn(this.today())));

  readonly groups = computed<TodayGroup[]>(() => {
    const day = this.today();
    const base = { amount: null, query: {} };
    const tasks = this.config.isAvailable('/tasks') ? this.tasks.todayList() : [];
    return [
      {
        label: 'Today',
        items: [
          ...holidaysOn(day).map((h): TodayItem => ({ ...base, id: `h-${h.name}`, title: h.name, sub: HOLIDAY_LABEL[h.kind], icon: 'sunny-outline', color: 'amber', link: '/events/holidays' })),
          ...this.occurrences().map((o): TodayItem => ({ ...base, id: o.key, title: o.title, sub: [o.badge ?? o.info.label, o.startTime, o.location].filter(Boolean).join(' · '), icon: o.info.icon, color: o.info.color, link: `/events/${o.event.id}`, query: { on: o.original } })),
        ],
      },
      {
        label: 'Due today',
        items: this.calendar
          .shown()
          .filter((e) => e.date === day && e.status !== 'paid' && e.status !== 'unknown')
          .map((e): TodayItem => ({ ...base, id: e.id, title: e.title, sub: e.subtitle, icon: e.icon, color: e.color, amount: e.amount, link: e.link })),
      },
      {
        label: 'Tasks',
        items: tasks.map((t): TodayItem => ({ ...base, id: t.id, title: t.title, sub: dueLabel(t.due_date, day), icon: 'checkbox-outline', color: 'blue', link: `/tasks/${t.id}` })),
      },
      {
        label: 'Notifications',
        items: notificationsOn(this.store.notifications.items(), day).map((n): TodayItem => ({ ...base, id: n.id, title: n.title, sub: n.body, icon: 'notifications-outline', color: 'violet', link: n.link || `/notifications/${n.id}`, notification: n })),
      },
    ].filter((g) => g.items.length);
  });

  /** Once each time the app is opened, and again when it is brought back on a new day. */
  readonly popupOpen = computed(() => {
    const day = this.today();
    return this.ready() && this.closedOn() !== day && !this.tour.active() && this.groups().length > 0 && localStorage.getItem(MUTED_KEY) !== day;
  });

  close(muteToday = false): void {
    if (muteToday) localStorage.setItem(MUTED_KEY, this.today());
    this.closedOn.set(this.today());
  }

  async markRead(n: AppNotification): Promise<void> {
    if (!n.read_at) await this.store.notifications.patch(n.id, { read_at: new Date().toISOString() }).catch(() => undefined);
  }
}
