import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { addDaysIso, addMonthsIso, todayIso } from '../../shared/domain/day-math';
import { currentYears, daysAway, expand, lastOccurrence, Occurrence, occurrenceOf, RECURRENCE_LABEL, STATUS_LABEL, WEEKDAY_SHORT } from '../../shared/domain/events';
import { CalendarEventRow, EventStatus, FinanceAuditEntry } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { FinanceFilesComponent } from '../money/shared/finance-files.component';
import { FinanceFilesService } from '../money/shared/finance-files.service';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { EditScope, EventsService } from './events.service';
import { OccurrenceRowComponent } from './occurrence-row.component';
import { EventThumbsService } from './event-thumb.component';

/** One event (or one date of a recurring event): details, status, other dates, files and history. */
@Component({
  selector: 'nx-event-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, FinanceFilesComponent, FinSheetComponent, OccurrenceRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="occ()?.info?.label ?? 'Event'" fallback="/events">
        @if (occ()) { <button class="nx-icon-btn" type="button" (click)="edit()" aria-label="Edit"><ion-icon name="create-outline"></ion-icon></button> }
      </nx-back-header>
      <main class="nx-page">
        @if (occ(); as o) {
          @let ev = o.event;
          <section class="nx-card head">
            @if (photo()) { <img class="photo" [src]="photo()" alt="" /> } @else { <span [class]="'nx-tile big ' + o.info.color"><ion-icon [name]="o.info.icon"></ion-icon></span> }
            <div class="htext">
              <h1>{{ o.title }}</h1>
              @if (o.badge) { <span class="badge">{{ o.badge }}</span> }
              <span class="when">{{ long(o.date) }}@if (o.startTime) { · {{ o.startTime }}{{ o.endTime ? '–' + o.endTime : '' }} }</span>
              <span class="rel">{{ away(o.date) }}@if (o.date !== o.original) { · moved from {{ long(o.original) }} }</span>
              <span class="nx-pill" [class.ok]="o.status === 'completed'" [class.bad]="o.status === 'missed'" [class.warn]="o.status === 'cancelled'" [class.info]="o.status === 'upcoming'">{{ statusLabel[o.status] }}</span>
            </div>
          </section>

          <div class="acts" role="group" aria-label="Status">
            @for (s of statuses; track s.key) {
              <button type="button" [class.on]="o.statusSet && o.status === s.key" (click)="setStatus(s.key)" [disabled]="busy()"><ion-icon [name]="s.icon"></ion-icon> {{ s.label }}</button>
            }
            @if (o.statusSet) { <button type="button" (click)="setStatus(null)" [disabled]="busy()"><ion-icon name="refresh-outline"></ion-icon> Reset</button> }
          </div>

          <section class="nx-card facts">
            @if (ev.category === 'birthday') {
              <div><span>Name</span><b>{{ ev.person_name }}</b></div>
              @if (ev.relationship) { <div><span>Relationship</span><b>{{ ev.relationship }}</b></div> }
              <div><span>Date of birth</span><b>{{ ev.year_known ? long(ev.start_date) : dayMonth(ev.start_date) }}</b></div>
              @if (nowYears() !== null) { <div><span>Age now</span><b>{{ nowYears() }}</b></div> }
            } @else if (ev.category === 'anniversary') {
              <div><span>Couple</span><b>{{ ev.person_name }}{{ ev.person2_name ? ' & ' + ev.person2_name : '' }}</b></div>
              <div><span>Married on</span><b>{{ long(ev.start_date) }}</b></div>
              @if (nowYears() !== null) { <div><span>Years completed</span><b>{{ nowYears() }}</b></div> }
            }
            @if (nextOcc(); as n) { @if (n.key !== o.key) { <div><span>Next</span><b><a [routerLink]="['/events', ev.id]" [queryParams]="{ on: n.original }">{{ long(n.date) }} · {{ away(n.date) }}</a></b></div> } }
            @if (ev.end_date && ev.recurrence === 'none') { <div><span>Ends</span><b>{{ long(ev.end_date) }}</b></div> }
            @if (o.location) { <div><span>Location</span><b>{{ o.location }}</b></div> }
            @if (ev.contact_name || ev.contact_phone) {
              <div><span>Contact</span><b>{{ ev.contact_name }}@if (ev.contact_phone) { <a [href]="'tel:' + ev.contact_phone">{{ ev.contact_phone }}</a> }</b></div>
            }
            <div><span>Repeats</span><b>{{ repeatText() }}</b></div>
            <div><span>Reminders</span><b>{{ remindText() }}</b></div>
            @if (ev.description) { <p class="note">{{ ev.description }}</p> }
            @if (o.notes) { <p class="note">{{ o.notes }}</p> }
          </section>

          @if (ev.recurrence !== 'none' && !endlessYearly(ev)) {
            @if (previous().length) {
              <div class="nx-section-head"><h2>Earlier dates</h2></div>
              <div class="nx-list">@for (p of previous(); track p.key) { <nx-occ-row [occ]="p" [showYear]="true" /> }</div>
            }
            @if (upcoming().length) {
              <div class="nx-section-head"><h2>Later dates</h2></div>
              <div class="nx-list">@for (p of upcoming(); track p.key) { <nx-occ-row [occ]="p" [showYear]="true" /> }</div>
            }
          }

          <section class="nx-card"><nx-finance-files type="calendar_event" [entityId]="ev.id" [label]="ev.category === 'birthday' || ev.category === 'anniversary' ? 'Photo & files' : 'Attachments & images'" /></section>

          <p class="meta">Created {{ stamp(ev.created_at) }} · last changed {{ stamp(ev.updated_at) }}</p>

          <div class="nx-section-head"><h2>Change history</h2>@if (audit() === null) { <button class="nx-btn ghost sm" type="button" (click)="loadAudit()" [disabled]="auditBusy()">{{ auditBusy() ? 'Loading…' : 'Show' }}</button> }</div>
          @if (audit(); as a) {
            <div class="nx-list">
              @for (e of a; track e.id) { <div class="nx-row"><span class="body"><span class="title">{{ auditText(e) }}</span><span class="sub">{{ stamp(e.at) }}</span></span></div> }
              @empty { <p class="hint">No changes recorded yet (history is kept on the server once you are online).</p> }
            </div>
          }

          @if (confirm() === 'delete') {
            <div class="nx-card confirm" role="alertdialog" aria-label="Confirm delete">
              <p>{{ ev.recurrence === 'none' ? 'Delete this event' : 'Delete every date of this repeating event (past ones too)' }} with its files? This cannot be undone.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger sm" type="button" (click)="remove()" [disabled]="busy()">Delete</button>
                <button class="nx-btn outline sm" type="button" (click)="confirm.set(null)">Cancel</button>
              </div>
            </div>
          } @else {
            <div class="nx-grid-2 bottom">
              @if (ev.recurrence !== 'none' && o.status !== 'cancelled') {
                <button class="nx-btn outline sm" type="button" (click)="setStatus('cancelled')" [disabled]="busy()">Cancel this date</button>
              }
              <button class="nx-btn ghost sm danger-text" type="button" (click)="confirm.set('delete')"><ion-icon name="trash-outline"></ion-icon> {{ ev.recurrence === 'none' ? 'Delete event' : 'Delete series' }}</button>
            </div>
          }
        } @else if (!svc.loading()) {
          <nx-empty-state icon="calendar-outline" title="Event not found" text="It may have been deleted." />
        }
      </main>

      @if (askScope()) {
        <nx-fin-sheet title="Edit a repeating event" (closed)="askScope.set(false)">
          <button class="nx-btn outline" type="button" (click)="editScope('occurrence')">Only this date ({{ long(occ()!.original) }})</button>
          <button class="nx-btn outline" type="button" (click)="editScope('future')">This and future dates</button>
          <button class="nx-btn outline" type="button" (click)="editScope('series')">The whole series</button>
          <p class="hint">“This and future” keeps every earlier date exactly as it was.</p>
        </nx-fin-sheet>
      }
    </ion-content>
  `,
  styles: `
    .head { display: flex; gap: 14px; align-items: flex-start; }
    .photo { width: 64px; height: 64px; border-radius: 18px; object-fit: cover; flex: none; }
    .nx-tile.big { width: 56px; height: 56px; font-size: 26px; flex: none; }
    .htext { display: flex; flex-direction: column; gap: 3px; min-width: 0; align-items: flex-start; }
    h1 { font: 700 19px var(--nx-font-display); margin: 0; }
    .badge { font-size: 13px; font-weight: 600; color: var(--nx-primary); }
    .when { font-size: 14px; }
    .rel { font-size: 12.5px; color: var(--nx-muted); }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; }
    .acts button { display: inline-flex; gap: 5px; align-items: center; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .acts button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .facts { display: flex; flex-direction: column; gap: 8px; }
    .facts div { display: flex; justify-content: space-between; gap: 12px; font-size: 13.5px; }
    .facts span { color: var(--nx-muted); }
    .facts b { text-align: right; font-weight: 600; display: flex; flex-direction: column; align-items: flex-end; }
    .facts a { color: var(--nx-primary); text-decoration: none; }
    .note { margin: 0; font-size: 13.5px; white-space: pre-wrap; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .meta { margin: 0; font-size: 12px; color: var(--nx-muted); text-align: center; }
    .hint { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    .confirm p { margin: 0 0 10px; font-size: 14px; }
    .danger-text { color: var(--nx-danger); }
  `,
})
export class EventDetailPage implements OnInit {
  readonly svc = inject(EventsService);
  private readonly files = inject(FinanceFilesService);
  private readonly thumbs = inject(EventThumbsService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly on = input<string | undefined>(undefined);

  readonly today = todayIso();
  readonly statusLabel = STATUS_LABEL;
  readonly statuses: { key: EventStatus; label: string; icon: string }[] = [
    { key: 'completed', label: 'Completed', icon: 'checkmark-done-outline' },
    { key: 'missed', label: 'Missed', icon: 'alert-circle-outline' },
    { key: 'cancelled', label: 'Cancelled', icon: 'close-circle-outline' },
  ];
  readonly busy = signal(false);
  readonly confirm = signal<'delete' | null>(null);
  readonly askScope = signal(false);
  readonly audit = signal<FinanceAuditEntry[] | null>(null);
  readonly auditBusy = signal(false);
  readonly photo = signal<string | null>(null);

  readonly event = computed(() => this.svc.byId(this.id()));
  /** The date opened (`?on=`), or the next date, or the latest past one. */
  readonly occ = computed<Occurrence | null>(() => {
    const ev = this.event();
    if (!ev) return null;
    const ex = this.svc.exceptions();
    const on = this.on();
    if (on && /^\d{4}-\d{2}-\d{2}$/.test(on)) {
      const o = occurrenceOf(ev, ex, on, this.today);
      if (o) return o;
    }
    return this.svc.next(ev) ?? lastOccurrence(ev, ex, this.today) ?? occurrenceOf(ev, ex, ev.start_date, this.today);
  });
  readonly nextOcc = computed(() => {
    const ev = this.event();
    return ev ? this.svc.next(ev) : null;
  });
  readonly nowYears = computed(() => {
    const ev = this.event();
    return ev ? currentYears(ev, this.today) : null;
  });
  readonly previous = computed(() => {
    const o = this.occ();
    if (!o) return [];
    const ev = o.event;
    const from = ev.recurrence === 'yearly' ? addMonthsIso(o.original, -12 * 6 * ev.repeat_interval) : ev.recurrence === 'monthly' ? addMonthsIso(o.original, -6 * ev.repeat_interval) : addDaysIso(o.original, -60);
    return expand([ev], this.svc.exceptions(), from < ev.start_date ? ev.start_date : from, addDaysIso(o.original, -1), this.today).reverse().slice(0, 6);
  });
  /** Birthdays and anniversaries that repeat with no end: no earlier/later date lists. */
  endlessYearly(ev: CalendarEventRow): boolean {
    return (ev.category === 'birthday' || ev.category === 'anniversary') && !ev.repeat_until && !ev.repeat_count;
  }
  readonly upcoming = computed(() => {
    const o = this.occ();
    if (!o) return [];
    const ev = o.event;
    const to = ev.recurrence === 'yearly' ? addMonthsIso(o.original, 12 * 3 * ev.repeat_interval) : addMonthsIso(o.original, ev.recurrence === 'monthly' ? 4 * ev.repeat_interval : 2);
    return expand([ev], this.svc.exceptions(), addDaysIso(o.original, 1), to, this.today).slice(0, 3);
  });

  readonly repeatText = computed(() => {
    const ev = this.event();
    if (!ev || ev.recurrence === 'none') return 'Does not repeat';
    const n = ev.repeat_interval;
    const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[ev.recurrence];
    let t = n > 1 ? `Every ${n} ${unit}s` : RECURRENCE_LABEL[ev.recurrence];
    if (ev.recurrence === 'weekly' && ev.repeat_weekdays.length) t += ` on ${ev.repeat_weekdays.map((d) => WEEKDAY_SHORT[d]).join(', ')}`;
    if (ev.repeat_until) t += ` until ${this.long(ev.repeat_until)}`;
    if (ev.repeat_count) t += `, ${ev.repeat_count} times`;
    return t;
  });
  readonly remindText = computed(() => {
    const ev = this.event();
    if (!ev?.reminders_on || !ev.remind_days.length) return 'Off';
    const d = [...ev.remind_days].sort((a, b) => a - b).map((x) => (x === 0 ? 'same day' : x === 1 ? '1 day before' : `${x} days before`));
    return `${d.join(', ')} at ${ev.remind_time}`;
  });

  constructor() {
    // Show the first photo attached to a birthday or anniversary.
    effect(() => {
      const ev = this.event();
      const first = ev ? this.thumbs.firstImage(ev.id) : null;
      const img = first ? { doc: first } : undefined;
      if (!img) {
        this.photo.set(null);
        return;
      }
      void this.files.url(img.doc).then((u) => this.photo.set(u), () => this.photo.set(null));
    });
  }

  ngOnInit(): void {
    void this.svc.load().catch(() => undefined);
  }

  ionViewWillEnter(): void {
    void this.svc.load().catch(() => undefined);
  }

  long(iso: string): string {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  dayMonth(iso: string): string {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
  }

  away(iso: string): string {
    return daysAway(iso, this.today);
  }

  stamp(at: string): string {
    return new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  edit(): void {
    const o = this.occ();
    if (!o) return;
    if (o.event.recurrence === 'none') void this.nav.navigateForward(['/events', o.event.id, 'edit']);
    else this.askScope.set(true);
  }

  editScope(scope: EditScope): void {
    const o = this.occ();
    if (!o) return;
    this.askScope.set(false);
    void this.nav.navigateForward(['/events', o.event.id, 'edit'], { queryParams: { on: o.original, scope } });
  }

  async setStatus(status: EventStatus | null): Promise<void> {
    const o = this.occ();
    if (!o || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.setStatus(o, status);
      await this.toast.show(status ? `Marked ${STATUS_LABEL[status].toLowerCase()}` : 'Status reset', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    const ev = this.event();
    if (!ev || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.remove(ev);
      await this.toast.show('Event deleted');
      await this.nav.navigateBack('/events');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async loadAudit(): Promise<void> {
    const ev = this.event();
    if (!ev) return;
    this.auditBusy.set(true);
    try {
      this.audit.set(await this.svc.audit(ev));
    } catch (e) {
      await this.toast.error(e, 'Could not load the history. Check your connection.');
    } finally {
      this.auditBusy.set(false);
    }
  }

  auditText(e: FinanceAuditEntry): string {
    const row = (e.new_row ?? e.old_row ?? {}) as Record<string, unknown>;
    if (e.table_name === 'calendar_event_exceptions') {
      const d = String(row['occurrence_date'] ?? '');
      if (e.action === 'insert' || e.action === 'update') {
        const st = row['status'] as EventStatus | null;
        if (row['deleted_at']) return `Changes to ${d} removed`;
        if (st) return `${d} marked ${STATUS_LABEL[st].toLowerCase()}`;
        if (row['moved_to']) return `${d} moved to ${row['moved_to']}`;
        return `${d} edited`;
      }
      return `Changes to ${d} removed`;
    }
    if (e.action === 'insert') return row['series_id'] ? `Continued from ${row['start_date']} with changes` : 'Event created';
    const changed = Object.keys(e.new_row ?? {}).filter((k) => k !== 'updated_at' && JSON.stringify(e.new_row?.[k]) !== JSON.stringify(e.old_row?.[k]));
    if (changed.includes('deleted_at')) return 'Event deleted';
    if (changed.includes('repeat_until') && e.new_row?.['repeat_until']) return `Series ended on ${e.new_row['repeat_until']} (later dates continue as a new series)`;
    const names: Record<string, string> = { start_date: 'date', start_time: 'time', end_time: 'end time', person_name: 'name', person2_name: 'name', remind_days: 'reminders', remind_time: 'reminder time', reminders_on: 'reminders', recurrence: 'repeat', repeat_interval: 'repeat', repeat_weekdays: 'repeat days', contact_phone: 'contact number', contact_name: 'contact', year_known: 'birth year' };
    const list = [...new Set(changed.map((k) => names[k] ?? k.replace(/_/g, ' ')))];
    return list.length ? `Changed ${list.join(', ')}` : 'Edited';
  }
}
