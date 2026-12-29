import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { currentYears, daysAway, EVENT_FILTERS, eventMatches, EventFilter, lastOccurrence, Occurrence, OccurrenceStatus, ordinal, parseSearchDate, CATEGORY_INFO, eventTitle } from '../../shared/domain/events';
import { fromIsoDate } from '../../shared/domain/dates';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { CalendarService } from '../calendar/calendar.service';
import { EventsService } from './events.service';
import { OccurrenceRowComponent } from './occurrence-row.component';
import { EventThumbComponent } from './event-thumb.component';

type Tab = 'upcoming' | 'past' | 'people';
type PastRange = 30 | 90 | 365 | 1825;

/** Events hub: upcoming and past events, birthdays and anniversaries, and search across every year. */
@Component({
  selector: 'nx-events',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe, OccurrenceRowComponent, EventThumbComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content></ion-refresher-content></ion-refresher>
      <nx-back-header title="Events" fallback="/tabs/calendar">
        <a class="nx-icon-btn" routerLink="/tabs/calendar" aria-label="Calendar"><ion-icon name="calendar-outline"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        <div class="nx-field q"><ion-icon name="search-outline" aria-hidden="true"></ion-icon>
          <input type="search" placeholder="Search name, title, place or a date (20 Oct)" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search events" /></div>
        <div class="chips" role="radiogroup" aria-label="Category">
          @for (f of filters; track f.key) { <button type="button" role="radio" [class.on]="filter() === f.key" [attr.aria-checked]="filter() === f.key" (click)="filter.set(f.key)">{{ f.label }}</button> }
        </div>

        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state> }

        @if (query().trim()) {
          @if (dateQuery(); as dq) {
            <div class="nx-section-head"><h2>On {{ dq.label }}</h2></div>
            <div class="nx-list">
              @for (o of dateResults(); track o.key) { <nx-occ-row [occ]="o" [showYear]="true" /> }
              @for (e of dueOnDate(); track e.id) {
                <a class="nx-row" [routerLink]="e.link"><span [class]="'nx-tile ' + e.color"><ion-icon [name]="e.icon"></ion-icon></span>
                  <span class="body"><span class="title">{{ e.title }}</span><span class="sub">{{ e.date | shortDate }} {{ e.date.slice(0, 4) }} · {{ e.status === 'paid' ? 'Paid' : e.subtitle }}</span></span>
                  @if (e.amount !== null) { <span class="trail">{{ e.amount | inr }}</span> }</a>
              }
              @for (m of moneyOnDate(); track m.id) {
                <a class="nx-row" [routerLink]="m.link" [queryParams]="m.queryParams ?? {}"><span [class]="'nx-tile ' + m.color"><ion-icon [name]="m.icon"></ion-icon></span>
                  <span class="body"><span class="title">{{ m.title }}</span><span class="sub">{{ m.date | shortDate }} {{ m.date.slice(0, 4) }} · {{ m.subtitle }}</span></span>
                  <span class="trail" [class.nx-in]="m.direction === 'in'">{{ m.amount | inr }}</span></a>
              }
              @if (!dateResults().length && !dueOnDate().length && !moneyOnDate().length) {
                <nx-empty-state icon="search-outline" title="Nothing on that date" [text]="dq.year ? 'No events, reminders or payments were recorded.' : 'Add the year (e.g. 20 Oct 2025) to also see bills and payments.'" />
              }
            </div>
          } @else {
            <div class="nx-section-head"><h2>{{ textResults().length }} found</h2></div>
            <div class="nx-list">
              @for (r of textResults(); track r.id) {
                <a class="nx-row" [routerLink]="['/events', r.id]" [queryParams]="r.on ? { on: r.on } : {}">
                  <span [class]="'nx-tile ' + r.color"><ion-icon [name]="r.icon"></ion-icon></span>
                  <span class="body"><span class="title">{{ r.title }}</span><span class="sub">{{ r.sub }}</span></span>
                </a>
              } @empty {
                <nx-empty-state icon="search-outline" title="No matching events" text="Search by name, title, category, place, or type a date." />
              }
            </div>
          }
        } @else {
          <div class="tabs" role="tablist">
            @for (t of tabs; track t.key) { <button type="button" role="tab" [class.on]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="setTab(t.key)">{{ t.label }}</button> }
          </div>

          @if (svc.loading()) {
            <nx-skeleton-list [count]="4" />
          } @else if (tab() === 'upcoming') {
            @for (g of upcomingGroups(); track g.label) {
              <div class="nx-section-head"><h2>{{ g.label }}</h2></div>
              <div class="nx-list">@for (o of g.items; track o.key) { <nx-occ-row [occ]="o" /> }</div>
            }
            @if (!upcomingGroups().length) {
              <nx-empty-state icon="calendar-outline" title="Nothing coming up" text="Add birthdays, anniversaries and other events to see them here." />
            }
            @if (filter() === 'all' || filter() === 'financial') {
              <div class="nx-section-head"><h2>Upcoming financial reminders</h2><a routerLink="/tabs/calendar">Calendar <ion-icon name="arrow-forward"></ion-icon></a></div>
              <div class="nx-list">
                @for (e of financeUpcoming(); track e.id) {
                  <a class="nx-row" [routerLink]="e.link"><span [class]="'nx-tile ' + e.color"><ion-icon [name]="e.icon"></ion-icon></span>
                    <span class="body"><span class="title">{{ e.title }}</span><span class="sub">{{ e.date | shortDate }} · {{ away(e.date) }}</span></span>
                    @if (e.amount !== null) { <span class="trail">{{ e.amount | inr }}</span> }</a>
                } @empty { <p class="hint">No bills, EMIs or renewals due soon.</p> }
              </div>
            }
          } @else if (tab() === 'past') {
            <div class="pastbar">
              <select [value]="pastRange()" (change)="setPastRange($any($event.target).value)" aria-label="How far back">
                <option value="30">Last 30 days</option><option value="90">Last 3 months</option><option value="365">Last year</option><option value="1825">Last 5 years</option>
              </select>
              <div class="mini" role="radiogroup" aria-label="Status">
                @for (s of statuses; track s.key) { <button type="button" role="radio" [class.on]="pastStatus() === s.key" [attr.aria-checked]="pastStatus() === s.key" (click)="pastStatus.set(s.key)">{{ s.label }}</button> }
              </div>
            </div>
            @if (filter() !== 'financial') {
              <div class="nx-section-head"><h2>Past events</h2><span class="muted">{{ pastEvents().length }}</span></div>
              <div class="nx-list">
                @for (o of pastEvents().slice(0, pastLimit()); track o.key) { <nx-occ-row [occ]="o" [showYear]="pastRange() > 365" /> }
                @empty { <p class="hint">No past events in this period.</p> }
              </div>
              @if (pastEvents().length > pastLimit()) { <button class="nx-btn ghost sm" type="button" (click)="pastLimit.set(pastLimit() + 50)">Show more</button> }
            }
            @if (filter() === 'all' || filter() === 'financial') {
              <div class="nx-section-head"><h2>Completed financial reminders</h2><span class="muted">{{ financePaid().length }}</span></div>
              <div class="nx-list">
                @for (e of financePaid().slice(0, 60); track e.id) {
                  <a class="nx-row" [routerLink]="e.link"><span [class]="'nx-tile ' + e.color"><ion-icon [name]="e.icon"></ion-icon></span>
                    <span class="body"><span class="title">{{ e.title }}</span><span class="sub">Due {{ e.date | shortDate }} · paid {{ (e.paidOn ?? e.date) | shortDate }}</span></span>
                    @if (e.amount !== null) { <span class="trail">{{ e.amount | inr }}</span> }</a>
                } @empty { <p class="hint">No paid reminders in this period.</p> }
              </div>
              @if (financeMissed().length) {
                <div class="nx-section-head"><h2>Missed or not recorded</h2><span class="muted">{{ financeMissed().length }}</span></div>
                <div class="nx-list">
                  @for (e of financeMissed().slice(0, 40); track e.id) {
                    <a class="nx-row" [routerLink]="e.link"><span [class]="'nx-tile ' + e.color"><ion-icon [name]="e.icon"></ion-icon></span>
                      <span class="body"><span class="title">{{ e.title }}</span><span class="sub">Due {{ e.date | shortDate }} · {{ e.status === 'overdue' ? 'Overdue' : 'Not recorded' }}</span></span>
                      @if (e.amount !== null) { <span class="trail">{{ e.amount | inr }}</span> }</a>
                  }
                </div>
              }
              <div class="nx-section-head"><h2>Previous payments</h2><span class="muted">{{ payments().length }}</span></div>
              <div class="nx-list">
                @for (m of payments().slice(0, 60); track m.id) {
                  <a class="nx-row" [routerLink]="m.link" [queryParams]="m.queryParams ?? {}"><span [class]="'nx-tile ' + m.color"><ion-icon [name]="m.icon"></ion-icon></span>
                    <span class="body"><span class="title">{{ m.title }}</span><span class="sub">{{ m.date | shortDate }} · {{ m.subtitle }}</span></span>
                    <span class="trail" [class.nx-in]="m.direction === 'in'">{{ m.amount | inr }}</span></a>
                } @empty { <p class="hint">No payments recorded in this period.</p> }
              </div>
            }
          } @else {
            <div class="nx-section-head"><h2>Birthdays &amp; anniversaries</h2></div>
            <div class="nx-list">
              @for (p of people(); track p.id) {
                <a class="nx-row" [routerLink]="['/events', p.id]" [queryParams]="p.on ? { on: p.on } : {}">
                  <nx-event-thumb [eventId]="p.id" [icon]="p.icon" [color]="p.color" />
                  <span class="body"><span class="title">{{ p.title }}</span><span class="sub">{{ p.sub }}</span></span>
                  <span class="trail days" [class.soon]="p.days !== null && p.days <= 7">{{ p.days === null ? '' : p.days === 0 ? 'Today' : p.days + 'd' }}</span>
                </a>
              } @empty {
                <nx-empty-state icon="gift-outline" title="No birthdays yet" text="Add birthdays and anniversaries; they repeat every year and remind you before." />
              }
            </div>
          }
        }
      </main>
      <a slot="fixed" class="fab" routerLink="/events/new" [queryParams]="newParams()" aria-label="Add event"><ion-icon name="add"></ion-icon></a>
    </ion-content>
  `,
  styles: `
    main { padding-bottom: 96px; }
    .q { position: relative; }
    .q ion-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); }
    .q input { padding-left: 36px; }
    .chips, .mini { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
    .chips button, .mini button { flex: none; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; white-space: nowrap; }
    .chips button.on, .mini button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .tabs { display: grid; grid-template-columns: repeat(3, 1fr); background: var(--nx-surface-2); border-radius: 14px; padding: 4px; gap: 4px; }
    .tabs button { border: 0; background: transparent; border-radius: 10px; padding: 8px; font: 600 13px var(--nx-font-body); color: var(--nx-muted); cursor: pointer; }
    .tabs button.on { background: var(--nx-surface); color: var(--nx-ink); box-shadow: var(--nx-shadow-card); }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .nx-section-head a { display: inline-flex; gap: 4px; align-items: center; }
    .muted { font-size: 12px; color: var(--nx-muted); }
    .hint { margin: 4px 2px; font-size: 13px; color: var(--nx-muted); }
    .pastbar { display: flex; flex-direction: column; gap: 8px; }
    .pastbar select { border: 1px solid var(--nx-line); border-radius: 10px; padding: 7px 10px; background: var(--nx-surface); color: var(--nx-ink); font: 500 13px var(--nx-font-body); }
    .days { font-weight: 600; color: var(--nx-muted); }
    .days.soon { color: var(--nx-primary); }
    .fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 28px; box-shadow: var(--nx-shadow-hero); text-decoration: none; }
  `,
})
export class EventsPage implements OnInit {
  readonly svc = inject(EventsService);
  private readonly calendar = inject(CalendarService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly today = todayIso();
  readonly filters = EVENT_FILTERS;
  readonly tabs: { key: Tab; label: string }[] = [
    { key: 'upcoming', label: 'Upcoming' },
    { key: 'past', label: 'Past' },
    { key: 'people', label: 'Birthdays' },
  ];
  readonly statuses: { key: OccurrenceStatus | 'all'; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'completed', label: 'Completed' },
    { key: 'missed', label: 'Missed' },
    { key: 'cancelled', label: 'Cancelled' },
  ];
  readonly tab = signal<Tab>('upcoming');
  readonly filter = signal<EventFilter>('all');
  readonly query = signal('');
  readonly pastRange = signal<PastRange>(90);
  readonly pastStatus = signal<OccurrenceStatus | 'all'>('all');
  readonly pastLimit = signal(50);

  private passes(o: Occurrence): boolean {
    const f = this.filter();
    return f === 'all' || o.info.group === f;
  }

  readonly upcomingGroups = computed(() => {
    if (this.filter() === 'financial') return [];
    const t = this.today;
    const occ = this.svc.occurrences(t, addDaysIso(t, 60)).filter((o) => this.passes(o) && o.status !== 'cancelled');
    const groups: { label: string; items: Occurrence[] }[] = [
      { label: 'Today', items: occ.filter((o) => o.date === t) },
      { label: 'Tomorrow', items: occ.filter((o) => o.date === addDaysIso(t, 1)) },
      { label: 'Next 30 days', items: occ.filter((o) => o.date > addDaysIso(t, 1) && o.date <= addDaysIso(t, 30)) },
      { label: 'Later', items: occ.filter((o) => o.date > addDaysIso(t, 30)).slice(0, 20) },
    ];
    return groups.filter((g) => g.items.length);
  });

  readonly financeUpcoming = computed(() => this.calendar.upcomingEvents().filter((e) => e.date >= this.today).slice(0, 8));

  private readonly pastFrom = computed(() => addDaysIso(this.today, -this.pastRange()));
  readonly pastEvents = computed(() => {
    const st = this.pastStatus();
    return this.svc
      .occurrences(this.pastFrom(), addDaysIso(this.today, -1))
      .filter((o) => this.passes(o) && (st === 'all' || o.status === st))
      .reverse();
  });
  private readonly pastDue = computed(() => this.calendar.dueEventsBetween(fromIsoDate(this.pastFrom()), fromIsoDate(addDaysIso(this.today, -1))).filter((e) => e.kind !== 'warranty' && e.kind !== 'document' && e.kind !== 'medicine'));
  readonly financePaid = computed(() => this.pastDue().filter((e) => e.status === 'paid').sort((a, b) => b.date.localeCompare(a.date)));
  readonly financeMissed = computed(() => this.pastDue().filter((e) => e.status === 'overdue' || e.status === 'unknown').sort((a, b) => b.date.localeCompare(a.date)));
  readonly payments = computed(() => this.svc.moneyActivity(this.pastFrom(), this.today));

  readonly people = computed(() => {
    const t = this.today;
    return this.svc
      .events()
      .filter((e) => (e.category === 'birthday' || e.category === 'anniversary') && (this.filter() === 'all' || CATEGORY_INFO[e.category].group === this.filter()))
      .map((e) => {
        const next = this.svc.next(e);
        const yrs = currentYears(e, t);
        const turning = next?.years ?? null;
        const what = e.category === 'birthday' ? (turning ? `turns ${turning}` : 'birthday') : turning ? `${ordinal(turning)} anniversary` : 'anniversary';
        const sub = [e.relationship, next ? `${shortD(next.date)} · ${what} · ${daysAway(next.date, t).toLowerCase()}` : null, yrs !== null && e.category === 'birthday' ? `age ${yrs}` : null].filter(Boolean).join(' · ');
        return {
          id: e.id,
          on: next?.original ?? null,
          title: e.category === 'birthday' ? e.person_name : eventTitle(e),
          sub,
          days: next ? Math.round((Date.parse(next.date) - Date.parse(t)) / 86_400_000) : null,
          icon: CATEGORY_INFO[e.category].icon,
          color: CATEGORY_INFO[e.category].color,
        };
      })
      .sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  });

  // ---------------------------------------------------------------- search

  readonly dateQuery = computed(() => {
    const d = parseSearchDate(this.query());
    if (!d) return null;
    const mm = String(d.month).padStart(2, '0');
    const dd = String(d.day).padStart(2, '0');
    const years = d.year ? [d.year] : Array.from({ length: 7 }, (_, i) => Number(this.today.slice(0, 4)) - 5 + i);
    const dates = years.map((y) => `${y}-${mm}-${dd}`).filter((x) => !Number.isNaN(Date.parse(x)));
    const label = new Date(`2000-${mm}-${dd}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' }) + (d.year ? ` ${d.year}` : ' (every year)');
    return { dates, year: d.year, label };
  });
  readonly dateResults = computed(() => {
    const q = this.dateQuery();
    if (!q) return [];
    return q.dates.flatMap((d) => this.svc.occurrences(d, d)).filter((o) => this.passes(o)).sort((a, b) => b.date.localeCompare(a.date));
  });
  readonly dueOnDate = computed(() => {
    const q = this.dateQuery();
    if (!q?.year || (this.filter() !== 'all' && this.filter() !== 'financial')) return [];
    const d = q.dates[0];
    return this.calendar.dueEventsBetween(fromIsoDate(d), fromIsoDate(d)).filter((e) => e.date === d);
  });
  readonly moneyOnDate = computed(() => {
    const q = this.dateQuery();
    if (!q?.year || (this.filter() !== 'all' && this.filter() !== 'financial')) return [];
    return this.svc.moneyActivity(q.dates[0], q.dates[0]);
  });
  readonly textResults = computed(() => {
    const q = this.query();
    const t = this.today;
    return this.svc
      .events()
      .filter((e) => eventMatches(e, q) && (this.filter() === 'all' || CATEGORY_INFO[e.category].group === this.filter()))
      .map((e) => {
        const next = this.svc.next(e);
        const last = lastOccurrence(e, this.svc.exceptions(), t);
        const o = next ?? last;
        const parts = [CATEGORY_INFO[e.category].label, next ? `next ${shortD(next.date)}` : null, last ? `last ${shortD(last.date)} ${last.date.slice(0, 4)}` : null, e.location || null];
        return { id: e.id, on: o?.original ?? null, title: eventTitle(e), sub: parts.filter(Boolean).join(' · '), icon: CATEGORY_INFO[e.category].icon, color: CATEGORY_INFO[e.category].color };
      });
  });

  readonly newParams = computed(() => {
    const f = this.filter();
    return f === 'birthday' ? { category: 'birthday' } : f === 'anniversary' ? { category: 'anniversary' } : {};
  });

  ngOnInit(): void {
    const t = this.route.snapshot.queryParamMap.get('tab');
    if (t === 'past' || t === 'people' || t === 'upcoming') this.tab.set(t);
    void this.load();
    void this.svc.loadMoney();
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  load(force = false): Promise<unknown> {
    return Promise.all([this.svc.load(force), this.calendar.load(force)]).catch(() => undefined);
  }

  async refresh(ev: Event): Promise<void> {
    await this.load(true);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  setTab(t: Tab): void {
    this.tab.set(t);
    void this.router.navigate([], { queryParams: { tab: t }, replaceUrl: true });
  }

  setPastRange(v: string): void {
    const n = Number(v);
    this.pastRange.set(n === 30 || n === 90 || n === 365 ? n : 1825);
    this.pastLimit.set(50);
  }

  away(d: string): string {
    return daysAway(d, this.today);
  }
}

const shortD = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
