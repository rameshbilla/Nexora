import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { addDaysIso, addMonthsIso, todayIso } from '../../shared/domain/day-math';
import { CATEGORY_INFO, EVENT_CATEGORIES, eventError, eventTitle, occurrenceOf, REMIND_DAY_OPTIONS, WEEKDAY_SHORT, YEARLY_BY_DEFAULT } from '../../shared/domain/events';
import { CalendarEventRow, EventCategory, EventRecurrence, NewRow } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { FinanceFilesComponent } from '../money/shared/finance-files.component';
import { EditScope, EventsService } from './events.service';

type Repeat = EventRecurrence | 'custom';
type Unit = Exclude<EventRecurrence, 'none'>;
type Ends = 'never' | 'for' | 'on' | 'after';
type Span = 'days' | 'weeks' | 'months' | 'years';

const UNIT_LABEL: Record<Unit, string> = { daily: 'days', weekly: 'weeks', monthly: 'months', yearly: 'years' };

/** Add or edit an event, a birthday or an anniversary (one occurrence, this and future, or the whole series). */
@Component({
  selector: 'nx-event-form',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, FinanceFilesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="heading()" [fallback]="id ? '/events/' + id : '/events'" />
      <main class="nx-page">
        @if (scope() !== 'series' && id) {
          <p class="nx-banner info scope">{{ scope() === 'occurrence' ? 'Changes apply to ' + onLabel() + ' only. Other dates stay as they are.' : 'Changes apply from ' + onLabel() + ' onwards. Earlier dates keep their details.' }}</p>
        }
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          @if (!id) {
            <div class="cats" role="radiogroup" aria-label="Category">
              @for (c of categories; track c.key) {
                <button type="button" role="radio" [class.on]="v().category === c.key" [attr.aria-checked]="v().category === c.key" (click)="setCategory(c.key)">
                  <span [class]="'nx-tile ' + c.color"><ion-icon [name]="c.icon"></ion-icon></span>{{ c.label }}
                </button>
              }
            </div>
          }

          @if (scope() === 'occurrence') {
            <div class="nx-field"><label for="ef-title">Title</label><input id="ef-title" formControlName="title" maxlength="120" /></div>
            <div class="nx-field"><label for="ef-date">Date (move this occurrence)</label><input id="ef-date" type="date" formControlName="date" /></div>
          } @else if (v().category === 'birthday') {
            <div class="nx-grid-2">
              <div class="nx-field"><label for="ef-person">Person’s name</label><input id="ef-person" formControlName="person" maxlength="80" autocomplete="off" /></div>
              <div class="nx-field"><label for="ef-rel">Relationship</label><input id="ef-rel" formControlName="relationship" maxlength="40" list="ef-rels" placeholder="e.g. Sister" /></div>
            </div>
            <datalist id="ef-rels">@for (r of relationships; track r) { <option [value]="r"></option> }</datalist>
            <div class="nx-field"><label for="ef-date">Date of birth</label><input id="ef-date" type="date" formControlName="date" [max]="today" /></div>
            <label class="check"><input type="checkbox" [checked]="!v().yearKnown" (change)="form.controls.yearKnown.setValue(!$any($event.target).checked)" /> I don’t know the year (no age shown)</label>
            @if (fromCalendar() && !v().yearKnown) { <p class="hint">Shows on this day every year. To see the age, enter the real date of birth and untick the box.</p> }
            @if (age() !== null) { <p class="hint">Age {{ age() }} today.</p> }
            <div class="nx-field"><label for="ef-phone">Mobile number</label><input id="ef-phone" formControlName="contactPhone" inputmode="tel" maxlength="16" /></div>
          } @else if (v().category === 'anniversary') {
            <div class="nx-grid-2">
              <div class="nx-field"><label for="ef-person">Person 1</label><input id="ef-person" formControlName="person" maxlength="80" /></div>
              <div class="nx-field"><label for="ef-person2">Person 2</label><input id="ef-person2" formControlName="person2" maxlength="80" /></div>
            </div>
            <div class="nx-field"><label for="ef-date">Marriage date</label><input id="ef-date" type="date" formControlName="date" [max]="today" /></div>
            @if (age() !== null) { <p class="hint">{{ age() }} {{ age() === 1 ? 'year' : 'years' }} completed.</p> }
            <div class="nx-field"><label for="ef-loc">Location</label><input id="ef-loc" formControlName="location" maxlength="200" /></div>
          } @else {
            <div class="nx-field"><label for="ef-title">Event title</label><input id="ef-title" formControlName="title" maxlength="120" [placeholder]="info().label" /></div>
            @if (id) {
              <div class="nx-field"><label for="ef-cat">Category</label>
                <select id="ef-cat" formControlName="category">@for (c of categories; track c.key) { <option [value]="c.key">{{ c.label }}</option> }</select></div>
            }
            <div class="nx-grid-2">
              <div class="nx-field"><label for="ef-date">Date</label><input id="ef-date" type="date" formControlName="date" /></div>
              <div class="nx-field"><label for="ef-end">End date (optional)</label><input id="ef-end" type="date" formControlName="endDate" [min]="v().date" /></div>
            </div>
          }

          @if (v().category !== 'birthday' && v().category !== 'anniversary' || scope() === 'occurrence') {
            <label class="check"><input type="checkbox" formControlName="allDay" /> All day</label>
            @if (!v().allDay) {
              <div class="nx-grid-2">
                <div class="nx-field"><label for="ef-st">Start time</label><input id="ef-st" type="time" formControlName="startTime" /></div>
                <div class="nx-field"><label for="ef-et">End time</label><input id="ef-et" type="time" formControlName="endTime" /></div>
              </div>
            }
          }

          @if (scope() === 'occurrence') {
            <div class="nx-field"><label for="ef-loc">Location</label><input id="ef-loc" formControlName="location" maxlength="200" /></div>
            <div class="nx-field"><label for="ef-notes">Notes</label><textarea id="ef-notes" formControlName="notes" rows="3" maxlength="4000"></textarea></div>
          } @else {
            @if (v().category !== 'birthday' && v().category !== 'anniversary') {
              <div class="nx-field"><label for="ef-desc">Description</label><textarea id="ef-desc" formControlName="description" rows="2" maxlength="4000"></textarea></div>
              <div class="nx-field"><label for="ef-loc">Location</label><input id="ef-loc" formControlName="location" maxlength="200" /></div>
              <div class="nx-grid-2">
                <div class="nx-field"><label for="ef-cn">Contact name</label><input id="ef-cn" formControlName="contactName" maxlength="80" /></div>
                <div class="nx-field"><label for="ef-phone">Contact number</label><input id="ef-phone" formControlName="contactPhone" inputmode="tel" maxlength="16" /></div>
              </div>
            }

            <fieldset class="nx-card group">
              <legend>Repeat</legend>
              <select formControlName="repeat" aria-label="Repeat">
                <option value="none">Does not repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option>
                <option value="monthly">Every month</option><option value="yearly">Every year</option><option value="custom">Custom…</option>
              </select>
              @if (v().repeat === 'custom') {
                <div class="row">Every <input class="num" formControlName="interval" inputmode="numeric" aria-label="Repeat every" />
                  <select formControlName="unit" aria-label="Unit">@for (u of units; track u) { <option [value]="u">{{ unitLabel[u] }}</option> }</select></div>
              }
              @if (v().repeat === 'weekly' || (v().repeat === 'custom' && v().unit === 'weekly')) {
                <div class="wd" role="group" aria-label="Days of the week">
                  @for (d of weekdays; track $index) { <button type="button" [class.on]="days().includes($index)" [attr.aria-pressed]="days().includes($index)" (click)="toggleDay($index)">{{ d }}</button> }
                </div>
              }
              @if (v().repeat !== 'none') {
                <div class="ends" role="radiogroup" aria-label="Ends">
                  <label><input type="radio" formControlName="ends" value="never" /> Forever (no end)</label>
                  <label class="for"><input type="radio" formControlName="ends" value="for" /> For the next <input class="num" formControlName="forN" inputmode="numeric" aria-label="How long" (focus)="form.controls.ends.setValue('for')" />
                    <select formControlName="forUnit" aria-label="Days, weeks, months or years" (focus)="form.controls.ends.setValue('for')"><option value="days">days</option><option value="weeks">weeks</option><option value="months">months</option><option value="years">years</option></select></label>
                  <label><input type="radio" formControlName="ends" value="on" /> Until <input type="date" formControlName="until" [min]="v().date" aria-label="Repeat until" /></label>
                  <label><input type="radio" formControlName="ends" value="after" /> After <input class="num" formControlName="count" inputmode="numeric" aria-label="Number of times" /> times</label>
                </div>
                <p class="hint">{{ repeatSummary() }}</p>
              }
              @if (scope() === 'series' && id && repeatChanged()) {
                <p class="hint warn">Changing the dates or repeat of the whole series also changes its past dates. To keep the past as it was, choose “This and future” instead.</p>
              }
            </fieldset>

            <fieldset class="nx-card group">
              <legend>Reminders</legend>
              <label class="check"><input type="checkbox" formControlName="remindersOn" /> Remind me</label>
              @if (v().remindersOn) {
                <div class="wd lead" role="group" aria-label="When">
                  @for (d of leadOptions; track d) { <button type="button" [class.on]="lead().includes(d)" [attr.aria-pressed]="lead().includes(d)" (click)="toggleLead(d)">{{ d === 0 ? 'Same day' : d === 1 ? '1 day before' : d + ' days before' }}</button> }
                </div>
                <div class="nx-field"><label for="ef-rt">At</label><input id="ef-rt" type="time" formControlName="remindTime" /></div>
              }
            </fieldset>

            <div class="nx-field"><label for="ef-notes">Notes</label><textarea id="ef-notes" formControlName="notes" rows="3" maxlength="4000"></textarea></div>
          }

          @if (problem()) { <p class="err" role="alert">{{ problem() }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
        </form>

        @if (scope() !== 'occurrence') {
          <section class="nx-card">
            <nx-finance-files type="calendar_event" [entityId]="savedId()" [ensure]="ensure" [label]="v().category === 'birthday' || v().category === 'anniversary' ? 'Photo & files' : 'Attachments & images'" />
          </section>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .scope { margin: 0; font-size: 13px; }
    .cats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .cats button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 4px; border: 1.5px solid var(--nx-line); border-radius: 12px; background: var(--nx-surface); color: var(--nx-ink); font: 500 11.5px var(--nx-font-body); cursor: pointer; text-align: center; }
    .cats button .nx-tile { width: 34px; height: 34px; font-size: 17px; }
    .cats button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .group { border: 0; display: flex; flex-direction: column; gap: 10px; margin: 0; }
    legend { font: 600 14px var(--nx-font-display); padding: 0; margin-bottom: 6px; float: left; width: 100%; }
    select { border: 1px solid var(--nx-line); border-radius: 10px; padding: 9px 10px; background: var(--nx-surface); color: var(--nx-ink); font: 500 14px var(--nx-font-body); }
    .row { display: flex; gap: 8px; align-items: center; font-size: 14px; }
    .num { width: 64px; border: 1px solid var(--nx-line); border-radius: 10px; padding: 8px; background: var(--nx-surface); color: var(--nx-ink); font: 500 14px var(--nx-font-body); }
    .wd { display: flex; flex-wrap: wrap; gap: 6px; }
    .wd button { border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 11px; font: 600 12.5px var(--nx-font-body); cursor: pointer; }
    .wd button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .ends { display: flex; flex-direction: column; gap: 8px; font-size: 14px; }
    .ends label { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .ends select { border: 1px solid var(--nx-line); border-radius: 10px; padding: 6px 8px; background: var(--nx-surface); color: var(--nx-ink); font: inherit; }
    .ends input[type='date'] { border: 1px solid var(--nx-line); border-radius: 10px; padding: 6px 8px; background: var(--nx-surface); color: var(--nx-ink); }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .hint { margin: -4px 0 0; font-size: 12.5px; color: var(--nx-muted); }
    .warn { color: var(--nx-warning); margin: 0; }
    .err { color: var(--nx-danger); font-size: 13px; margin: 0; }
  `,
})
export class EventFormPage implements OnInit {
  private readonly svc = inject(EventsService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly route = inject(ActivatedRoute);
  readonly id = this.route.snapshot.paramMap.get('id');
  private readonly on = this.route.snapshot.queryParamMap.get('on');
  readonly today = todayIso();
  readonly categories = EVENT_CATEGORIES;
  readonly weekdays = WEEKDAY_SHORT;
  readonly units: Unit[] = ['daily', 'weekly', 'monthly', 'yearly'];
  readonly unitLabel = UNIT_LABEL;
  readonly leadOptions = REMIND_DAY_OPTIONS;
  readonly relationships = ['Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Brother', 'Sister', 'Grandparent', 'Uncle', 'Aunt', 'Cousin', 'Friend', 'Colleague'];

  readonly scope = signal<EditScope>('series');
  readonly days = signal<number[]>([]);
  readonly lead = signal<number[]>([0, 1]);
  readonly busy = signal(false);
  readonly problem = signal<string | null>(null);
  /** Set once the event exists (editing, or saved to attach a file). */
  readonly savedId = signal<string | null>(this.id);
  private original: CalendarEventRow | null = null;
  private repeatTouched = false;
  /** The date came from the calendar (or the user typed one), so switching category keeps it. */
  private datePicked = false;
  /** A birthday / anniversary started from a day on the calendar (year not known yet). */
  readonly fromCalendar = signal(false);

  readonly form = inject(NonNullableFormBuilder).group({
    category: ['personal' as EventCategory],
    title: [''],
    person: [''],
    person2: [''],
    relationship: [''],
    yearKnown: [true],
    date: [todayIso()],
    endDate: [''],
    allDay: [true],
    startTime: [''],
    endTime: [''],
    description: [''],
    location: [''],
    contactName: [''],
    contactPhone: [''],
    notes: [''],
    repeat: ['none' as Repeat],
    interval: ['2'],
    unit: ['weekly' as Unit],
    ends: ['never' as Ends],
    until: [''],
    count: ['10'],
    forN: ['1'],
    forUnit: ['years' as Span],
    remindersOn: [true],
    remindTime: ['09:00'],
  });
  private readonly tick = toSignal(this.form.valueChanges, { initialValue: null });
  readonly v = computed(() => (this.tick(), this.form.getRawValue()));
  readonly info = computed(() => CATEGORY_INFO[this.v().category]);

  readonly heading = computed(() => {
    if (!this.id) return `New ${this.info().label.toLowerCase()}`;
    return this.scope() === 'occurrence' ? 'Edit this date' : this.scope() === 'future' ? 'Edit this and future' : 'Edit event';
  });
  readonly onLabel = computed(() => (this.on ? new Date(`${this.on}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''));
  readonly age = computed(() => {
    const v = this.v();
    if ((v.category !== 'birthday' && v.category !== 'anniversary') || !v.yearKnown || !v.date || v.date > this.today) return null;
    const y = Number(this.today.slice(0, 4)) - Number(v.date.slice(0, 4));
    return this.today.slice(5) >= v.date.slice(5) ? y : y - 1;
  });
  readonly repeatChanged = computed(() => {
    const o = this.original;
    if (!o) return false;
    const r = this.rule();
    return o.start_date !== this.v().date || o.recurrence !== r.recurrence || o.repeat_interval !== r.repeat_interval;
  });

  async ngOnInit(): Promise<void> {
    const q = this.route.snapshot.queryParamMap;
    const s = q.get('scope');
    if (s === 'occurrence' || s === 'future') this.scope.set(s);
    this.form.controls.repeat.valueChanges.subscribe(() => (this.repeatTouched = true));
    await this.svc.load().catch(() => undefined);
    if (!this.id) {
      const cat = q.get('category') as EventCategory | null;
      const date = q.get('date');
      const category = cat && CATEGORY_INFO[cat] ? cat : 'personal';
      if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
        if (category === 'birthday' || category === 'anniversary') {
          // A day picked on the calendar is the day it falls on, not the year of birth / marriage:
          // keep the day, use this year (or last year, so it is not in the future) and hide the age.
          let d = `${this.today.slice(0, 4)}${date.slice(4)}`;
          if (d > this.today) d = `${Number(this.today.slice(0, 4)) - 1}${date.slice(4)}`;
          if (date.slice(5) === '02-29' && !occursFeb29(d)) d = `${d.slice(0, 8)}28`;
          this.form.controls.date.setValue(d);
          this.form.controls.yearKnown.setValue(false);
          this.fromCalendar.set(true);
        } else this.form.controls.date.setValue(date);
        this.datePicked = true;
      }
      this.setCategory(category);
      this.repeatTouched = false;
      return;
    }
    const ev = this.svc.byId(this.id);
    if (!ev) return;
    this.original = ev;
    const occ = this.on ? occurrenceOf(ev, this.svc.exceptions(), this.on, this.today) : null;
    const custom = ev.recurrence !== 'none' && (ev.repeat_interval > 1);
    this.form.setValue({
      category: ev.category,
      title: this.scope() === 'occurrence' && occ ? occ.title : ev.title,
      person: ev.person_name,
      person2: ev.person2_name,
      relationship: ev.relationship,
      yearKnown: ev.year_known,
      date: this.scope() === 'occurrence' && occ ? occ.date : this.scope() === 'future' && this.on ? this.on : ev.start_date,
      endDate: ev.end_date ?? '',
      allDay: ev.all_day,
      startTime: (this.scope() === 'occurrence' ? occ?.startTime : ev.start_time) ?? ev.start_time ?? '',
      endTime: (this.scope() === 'occurrence' ? occ?.endTime : ev.end_time) ?? ev.end_time ?? '',
      description: ev.description,
      location: this.scope() === 'occurrence' && occ ? occ.location : ev.location,
      contactName: ev.contact_name,
      contactPhone: ev.contact_phone ?? '',
      notes: this.scope() === 'occurrence' && occ ? occ.notes : ev.notes,
      repeat: custom ? 'custom' : ev.recurrence,
      interval: String(ev.repeat_interval),
      unit: ev.recurrence === 'none' ? 'weekly' : ev.recurrence,
      ends: ev.repeat_until ? 'on' : ev.repeat_count ? 'after' : 'never',
      until: ev.repeat_until ?? '',
      count: ev.repeat_count ? String(ev.repeat_count) : '10',
      forN: '1',
      forUnit: 'years',
      remindersOn: ev.reminders_on,
      remindTime: ev.remind_time,
    });
    this.days.set([...ev.repeat_weekdays]);
    this.lead.set([...ev.remind_days]);
    this.repeatTouched = true;
  }

  setCategory(c: EventCategory): void {
    this.form.controls.category.setValue(c);
    // A new birthday / anniversary needs the real date (today would mean "born today").
    if (!this.id && !this.datePicked) {
      const special = c === 'birthday' || c === 'anniversary';
      const date = this.form.controls.date.value;
      if (special && date === this.today) this.form.controls.date.setValue('');
      else if (!special && !date) this.form.controls.date.setValue(this.today);
    }
    if (!this.repeatTouched) this.form.controls.repeat.setValue(YEARLY_BY_DEFAULT.includes(c) ? 'yearly' : 'none', { emitEvent: false });
    if (c === 'birthday' || c === 'anniversary') this.form.controls.allDay.setValue(true);
    this.form.updateValueAndValidity();
  }

  toggleDay(d: number): void {
    this.days.update((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d].sort()));
  }

  toggleLead(d: number): void {
    this.lead.update((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d].sort((a, b) => a - b)));
  }

  /** "For the next N …": counted from today, or from the start date when that is later. Null if N is not valid. */
  private forUntil(): string | null {
    const v = this.v();
    const n = Number(v.forN);
    if (!Number.isInteger(n) || n < 1 || n > 999) return null;
    const base = v.date > this.today ? v.date : this.today;
    const end = v.forUnit === 'days' ? addDaysIso(base, n) : v.forUnit === 'weeks' ? addDaysIso(base, 7 * n) : addMonthsIso(base, v.forUnit === 'months' ? n : 12 * n);
    return addDaysIso(end, -1);
  }

  /** Plain-language summary of the repeat ("Every year, forever" / "Every month until 14 Jun 2027"). */
  readonly repeatSummary = computed(() => {
    const v = this.v();
    const r = this.rule();
    if (r.recurrence === 'none') return '';
    const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[r.recurrence];
    const every = r.repeat_interval > 1 ? `Every ${r.repeat_interval} ${unit}s` : `Every ${unit}`;
    const d = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    if (v.ends === 'never') return `${every}, forever. Past dates stay in the calendar.`;
    if (v.ends === 'after') return r.repeat_count ? `${every}, ${r.repeat_count} times in all.` : '';
    if (!r.repeat_until) return v.ends === 'for' ? 'Enter a number from 1 to 999.' : 'Choose the last date.';
    return `${every} until ${d(r.repeat_until)}, then it stops. Past dates stay in the calendar.`;
  });

  private rule() {
    const v = this.v();
    const recurrence: EventRecurrence = v.repeat === 'custom' ? v.unit : v.repeat;
    const n = Number(v.interval);
    return {
      recurrence,
      repeat_interval: v.repeat === 'custom' ? (Number.isInteger(n) ? n : 0) : 1,
      repeat_weekdays: recurrence === 'weekly' ? this.days() : [],
      repeat_until: recurrence === 'none' ? null : v.ends === 'on' ? v.until || null : v.ends === 'for' ? this.forUntil() : null,
      repeat_count: recurrence !== 'none' && v.ends === 'after' ? (/^\d+$/.test(v.count) ? Number(v.count) : 0) : null,
    };
  }

  private row(): NewRow<'calendar_events'> {
    const v = this.form.getRawValue();
    const special = v.category === 'birthday' || v.category === 'anniversary';
    return {
      category: v.category,
      title: special ? '' : v.title.trim(),
      start_date: v.date,
      end_date: special ? null : v.endDate || null,
      all_day: special ? true : v.allDay,
      start_time: special || v.allDay ? null : v.startTime || null,
      end_time: special || v.allDay ? null : v.endTime || null,
      description: special ? '' : v.description.trim(),
      location: v.category === 'birthday' ? '' : v.location.trim(),
      contact_name: special ? '' : v.contactName.trim(),
      contact_phone: v.category === 'anniversary' ? null : v.contactPhone.replace(/[\s-]/g, '') || null,
      notes: v.notes.trim(),
      person_name: special ? v.person.trim() : '',
      person2_name: v.category === 'anniversary' ? v.person2.trim() : '',
      relationship: v.category === 'birthday' ? v.relationship.trim() : '',
      year_known: v.category === 'birthday' ? v.yearKnown : true,
      ...this.rule(),
      status: this.original?.status ?? null,
      reminders_on: v.remindersOn && this.lead().length > 0,
      remind_days: this.lead(),
      remind_time: /^\d{2}:\d{2}$/.test(v.remindTime) ? v.remindTime : '09:00',
      series_id: this.original?.series_id ?? null,
    };
  }

  private check(): string | null {
    const v = this.form.getRawValue();
    const r = this.row();
    if (this.scope() === 'occurrence') {
      if (!v.date) return 'Enter the date.';
      if (!v.allDay && !v.startTime) return 'Enter the start time, or choose All day.';
      if (!v.allDay && v.endTime && v.endTime < v.startTime) return 'The end time must be after the start time.';
      return null;
    }
    return eventError({ ...r, title: r.title, person_name: r.person_name, contact_phone: r.contact_phone ?? '' }) ?? (r.repeat_count === 0 ? 'Enter how many times it repeats.' : null) ?? (r.recurrence !== 'none' && v.ends === 'for' && !r.repeat_until ? 'Enter how long it repeats (1 to 999).' : null) ?? (r.recurrence !== 'none' && v.ends === 'on' && !r.repeat_until ? 'Choose the date it repeats until.' : null);
  }

  /** Saves and returns the event id (used before attaching a file to a new event). */
  private async persist(): Promise<string | null> {
    const problem = this.check();
    this.problem.set(problem);
    if (problem) return null;
    const id = this.savedId();
    if (this.scope() === 'occurrence' && this.original && this.on) {
      const ev = this.original;
      const v = this.form.getRawValue();
      const base = occurrenceOf(ev, [], this.on, this.today)!;
      await this.svc.updateOccurrence(ev, this.on, {
        title: v.title.trim() && v.title.trim() !== eventTitle(ev) ? v.title.trim() : null,
        moved_to: v.date !== this.on ? v.date : null,
        start_time: !v.allDay && v.startTime && v.startTime !== base.startTime ? v.startTime : null,
        end_time: !v.allDay && v.endTime && v.endTime !== base.endTime ? v.endTime : null,
        location: v.location.trim() !== ev.location ? v.location.trim() : null,
        notes: v.notes.trim() !== ev.notes ? v.notes.trim() : null,
      });
      return ev.id;
    }
    if (this.scope() === 'future' && this.original && this.on) {
      const next = await this.svc.updateFuture(this.original, this.on, { ...this.row(), series_id: this.original.id });
      return next.id;
    }
    if (id) {
      await this.svc.updateSeries(id, this.row());
      return id;
    }
    const saved = await this.svc.create(this.row());
    this.savedId.set(saved.id);
    this.original = saved;
    return saved.id;
  }

  readonly ensure = async (): Promise<string | null> => {
    try {
      return await this.persist();
    } catch (e) {
      await this.toast.error(e);
      return null;
    }
  };

  async save(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const wasNew = !this.id;
      const id = await this.persist();
      if (!id) return;
      await this.toast.show(wasNew ? 'Event added' : 'Saved', 'success');
      const on = this.scope() === 'occurrence' || this.scope() === 'future' ? this.on : null;
      if (wasNew) await this.nav.navigateForward(['/events', id], { replaceUrl: true });
      else await this.nav.navigateBack(['/events', id], { queryParams: on ? { on } : {} });
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}

/** Whether the date's year has 29 February. */
function occursFeb29(iso: string): boolean {
  const y = Number(iso.slice(0, 4));
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}
