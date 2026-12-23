import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { WEEKDAY_SHORT } from '../../shared/domain/events';
import { dueLabel, REMIND_BEFORE, repeatLabel, TASK_CATEGORIES, TASK_CATEGORY_KEYS, TASK_PRIORITIES, TASK_PRIORITY_KEYS, taskError } from '../../shared/domain/tasks';
import { EventRecurrence, Task, TaskCategory, TaskPriority } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { TaskInput, TasksService } from './tasks.service';

const REPEATS: ReadonlyArray<{ key: EventRecurrence; label: string }> = [
  { key: 'none', label: 'Does not repeat' },
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
];

/** Add or edit a task: title, date and time, priority, category, repeat, reminder, notes. */
@Component({
  selector: 'nx-task-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="existing() ? 'Edit task' : reminderMode() ? 'New reminder' : 'New task'" fallback="/tasks">
        @if (existing()) {
          <button class="nx-icon-btn" type="button" (click)="confirmDelete.set(true)" aria-label="Delete task"><ion-icon name="trash-outline"></ion-icon></button>
        }
      </nx-back-header>

      <main class="nx-page">
        @if (missing()) {
          <p class="nx-muted">This task was deleted.</p>
        } @else {
          <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
            <div class="nx-field">
              <label for="tf-title">{{ reminderMode() ? 'Remind me to…' : 'What needs to be done?' }}</label>
              <input id="tf-title" type="text" maxlength="200" [value]="title()" (input)="title.set($any($event.target).value)" placeholder="e.g. Pay electricity bill" autocomplete="off" />
            </div>

            <fieldset class="group">
              <legend>When</legend>
              <div class="chips" role="radiogroup" aria-label="Due date">
                @for (c of dateChips; track c.label) {
                  <button type="button" role="radio" class="chip" [class.on]="dateChoice() === c.key" [attr.aria-checked]="dateChoice() === c.key" (click)="pickDate(c.key)">{{ c.label }}</button>
                }
              </div>
              @if (dueDate()) {
                <div class="nx-grid-2">
                  <div class="nx-field"><label for="tf-date">Date</label><input id="tf-date" type="date" [value]="dueDate()" (change)="dueDate.set($any($event.target).value || null)" /></div>
                  <div class="nx-field"><label for="tf-time">Time (optional)</label><input id="tf-time" type="time" [value]="dueTime() ?? ''" (change)="dueTime.set($any($event.target).value || null)" /></div>
                </div>
              }
            </fieldset>

            <fieldset class="group">
              <legend>Priority</legend>
              <div class="seg" role="radiogroup" aria-label="Priority">
                @for (k of prioKeys; track k) {
                  <button type="button" role="radio" [class.on]="priority() === k" [class]="'p-' + k" [attr.aria-checked]="priority() === k" (click)="priority.set(k)">
                    @if (k === 'high') { <ion-icon name="flag" aria-hidden="true"></ion-icon> } {{ prios[k].label }}
                  </button>
                }
              </div>
              <div class="nx-field"><label for="tf-cat">Category</label>
                <select id="tf-cat" [value]="category()" (change)="category.set($any($event.target).value)">
                  @for (k of catKeys; track k) { <option [value]="k">{{ cats[k].label }}</option> }
                </select></div>
            </fieldset>

            <fieldset class="group" [disabled]="!dueDate()">
              <legend>Repeat</legend>
              @if (!dueDate()) { <p class="nx-muted small">Pick a date first to repeat a task.</p> }
              <div class="nx-grid-2">
                <div class="nx-field"><label for="tf-rep">Repeats</label>
                  <select id="tf-rep" [value]="recurrence()" (change)="setRecurrence($any($event.target).value)">
                    @for (r of repeats; track r.key) { <option [value]="r.key">{{ r.label }}</option> }
                  </select></div>
                @if (recurrence() !== 'none') {
                  <div class="nx-field"><label for="tf-every">Every</label>
                    <input id="tf-every" type="number" min="1" max="365" inputmode="numeric" [value]="interval()" (input)="interval.set(+$any($event.target).value || 1)" /></div>
                }
              </div>
              @if (recurrence() === 'weekly') {
                <div class="wd" role="group" aria-label="On these days">
                  @for (d of weekdays; track $index) {
                    <button type="button" [class.on]="days().includes($index)" [attr.aria-pressed]="days().includes($index)" (click)="toggleDay($index)">{{ d }}</button>
                  }
                </div>
              }
              @if (recurrence() !== 'none') {
                <div class="nx-field"><label for="tf-until">Ends on (optional)</label><input id="tf-until" type="date" [value]="until() ?? ''" (change)="until.set($any($event.target).value || null)" /></div>
                <p class="nx-muted small">{{ repeatText() }}. When you tick it off, it moves to the next date and the history keeps every time you did it.</p>
              }
            </fieldset>

            <fieldset class="group" [disabled]="!dueDate()">
              <legend>Reminder</legend>
              <label class="check"><input type="checkbox" [checked]="remindersOn()" (change)="remindersOn.set($any($event.target).checked)" /> Remind me on this phone</label>
              @if (remindersOn() && dueDate()) {
                <div class="nx-field"><label for="tf-before">When</label>
                  <select id="tf-before" [value]="before()" (change)="before.set(+$any($event.target).value)">
                    @for (b of beforeOptions; track b.min) { <option [value]="b.min">{{ b.label }}</option> }
                  </select></div>
                @if (!dueTime()) { <p class="nx-muted small">No time set, so the reminder comes at 9:00 AM.</p> }
              }
            </fieldset>

            <div class="nx-field"><label for="tf-notes">Notes (optional)</label>
              <textarea id="tf-notes" rows="3" maxlength="2000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>

            @if (error(); as e) { <p class="err" role="alert">{{ e }}</p> }

            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : existing() ? 'Save changes' : 'Add task' }}</button>
            @if (existing(); as t) {
              @if (!t.completed_at) {
                <button class="nx-btn outline" type="button" (click)="markDone(t)" [disabled]="busy()"><ion-icon name="checkmark-circle-outline"></ion-icon> Mark done</button>
              } @else {
                <p class="nx-muted small center">Completed {{ doneWhen(t) }}. Undo it from Tasks → Completed.</p>
              }
            }
          </form>

          @if (confirmDelete()) {
            <section class="nx-card confirm" role="alertdialog" aria-label="Delete task">
              <p><b>Delete this task?</b><br /><span class="nx-muted small">Times you completed it stay in the history.</span></p>
              <div class="row">
                <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
                <button class="nx-btn danger" type="button" (click)="remove()">Delete</button>
              </div>
            </section>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .group { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; }
    .group[disabled] { opacity: .6; }
    legend { font: 600 14px var(--nx-font-display); margin-bottom: 8px; padding: 0; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; }
    .chip { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 8px 14px; font: 500 13px var(--nx-font-body); cursor: pointer; }
    .chip.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .seg button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; padding: 10px 6px; border-radius: 12px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); font: 500 13.5px var(--nx-font-body); cursor: pointer; }
    .seg button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .seg button.p-high.on { border-color: var(--nx-danger); background: var(--nx-danger-soft); color: var(--nx-danger); }
    .wd { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
    .wd button { padding: 8px 0; border-radius: 10px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); font: 500 12px var(--nx-font-body); cursor: pointer; }
    .wd button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .small { font-size: 12.5px; margin: 0; }
    .center { text-align: center; }
    .err { color: var(--nx-danger); font-size: 13px; margin: 0; }
    .confirm { margin-top: 14px; display: flex; flex-direction: column; gap: 10px; }
    .confirm p { margin: 0; }
    .confirm .row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  `,
})
export class TaskFormPage implements OnInit {
  private readonly svc = inject(TasksService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);

  /** Route param (edit) and query params (new: ?date=YYYY-MM-DD&title=...). */
  readonly id = input<string | undefined>(undefined);
  readonly date = input<string | undefined>(undefined);
  readonly titleParam = input<string | undefined>(undefined, { alias: 'title' });
  /** ?reminder=1 (Quick Add → Reminder): a task with a time, so the phone reminds at that time. */
  readonly reminderParam = input<string | undefined>(undefined, { alias: 'reminder' });
  readonly reminderMode = computed(() => !this.existing() && this.reminderParam() === '1');

  readonly cats = TASK_CATEGORIES;
  readonly catKeys = TASK_CATEGORY_KEYS;
  readonly prios = TASK_PRIORITIES;
  readonly prioKeys = TASK_PRIORITY_KEYS;
  readonly repeats = REPEATS;
  readonly weekdays = WEEKDAY_SHORT;
  readonly beforeOptions = REMIND_BEFORE;
  private readonly today = todayIso();
  readonly dateChips = [
    { key: 'today', label: 'Today' },
    { key: 'tomorrow', label: 'Tomorrow' },
    { key: 'pick', label: 'Pick a date' },
    { key: 'none', label: 'No date' },
  ] as const;

  readonly existing = signal<Task | null>(null);
  readonly missing = signal(false);
  readonly title = signal('');
  readonly notes = signal('');
  readonly priority = signal<TaskPriority>('medium');
  readonly category = signal<TaskCategory>('personal');
  readonly dueDate = signal<string | null>(this.today);
  readonly dueTime = signal<string | null>(null);
  readonly recurrence = signal<EventRecurrence>('none');
  readonly interval = signal(1);
  readonly days = signal<number[]>([]);
  readonly until = signal<string | null>(null);
  readonly remindersOn = signal(true);
  readonly before = signal(0);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);

  readonly dateChoice = computed(() => {
    const d = this.dueDate();
    if (!d) return 'none';
    if (d === this.today) return 'today';
    if (d === addDaysIso(this.today, 1)) return 'tomorrow';
    return 'pick';
  });
  readonly repeatText = computed(() => repeatLabel({ recurrence: this.recurrence(), repeat_interval: this.interval(), repeat_weekdays: this.days() }));

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (id && id !== 'new') {
      await this.svc.load();
      const t = this.svc.task(id);
      if (!t || t.deleted_at) {
        this.missing.set(true);
        return;
      }
      this.existing.set(t);
      this.title.set(t.title);
      this.notes.set(t.notes);
      this.priority.set(t.priority);
      this.category.set(t.category);
      this.dueDate.set(t.due_date);
      this.dueTime.set(t.due_time);
      this.recurrence.set(t.recurrence);
      this.interval.set(t.repeat_interval);
      this.days.set([...t.repeat_weekdays]);
      this.until.set(t.repeat_until);
      this.remindersOn.set(t.reminders_on);
      this.before.set(t.remind_before_min);
      return;
    }
    const d = this.date();
    if (d === 'none') this.dueDate.set(null);
    else if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) this.dueDate.set(d);
    const t = this.titleParam();
    if (t) this.title.set(t.slice(0, 200));
    if (this.reminderMode()) {
      // The next full hour today (tomorrow 09:00 late at night).
      const now = new Date();
      const h = now.getHours() + 1;
      if (h <= 22) this.dueTime.set(`${String(h).padStart(2, '0')}:00`);
      else {
        this.dueDate.set(addDaysIso(this.today, 1));
        this.dueTime.set('09:00');
      }
    }
  }

  pickDate(key: 'today' | 'tomorrow' | 'pick' | 'none'): void {
    if (key === 'today') this.dueDate.set(this.today);
    else if (key === 'tomorrow') this.dueDate.set(addDaysIso(this.today, 1));
    else if (key === 'none') {
      this.dueDate.set(null);
      this.dueTime.set(null);
      this.recurrence.set('none');
    } else if (!this.dueDate() || this.dateChoice() !== 'pick') this.dueDate.set(addDaysIso(this.today, 2));
  }

  setRecurrence(r: EventRecurrence): void {
    this.recurrence.set(r);
    if (r === 'weekly' && !this.days().length && this.dueDate()) this.days.set([new Date(`${this.dueDate()}T00:00:00`).getDay()]);
  }

  toggleDay(d: number): void {
    this.days.update((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort()));
  }

  private row(): TaskInput {
    const rec = this.dueDate() ? this.recurrence() : 'none';
    const prev = this.existing();
    // A repeat keeps its first date when only other fields change; a new rule starts at the due date.
    const ruleSame = prev && prev.recurrence === rec && prev.repeat_interval === this.interval() && prev.repeat_start && prev.repeat_start <= (this.dueDate() ?? '');
    return {
      title: this.title().trim(),
      notes: this.notes().trim(),
      priority: this.priority(),
      category: this.category(),
      due_date: this.dueDate(),
      due_time: this.dueDate() ? this.dueTime() : null,
      recurrence: rec,
      repeat_interval: rec === 'none' ? 1 : Math.min(365, Math.max(1, Math.round(this.interval()))),
      repeat_weekdays: rec === 'weekly' ? this.days() : [],
      repeat_start: rec === 'none' ? null : ruleSame ? prev!.repeat_start : this.dueDate(),
      repeat_until: rec === 'none' ? null : this.until(),
      reminders_on: this.remindersOn(),
      remind_before_min: this.before(),
    };
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    const row = this.row();
    const err = taskError({ ...row, title: row.title });
    this.error.set(err);
    if (err) return;
    this.busy.set(true);
    try {
      const prev = this.existing();
      if (prev) await this.svc.update(prev.id, row);
      else await this.svc.add(row);
      await this.toast.show(prev ? 'Saved' : `Task added${row.due_date ? ' for ' + dueLabel(row.due_date, this.today).toLowerCase() : ''}`, 'success');
      await this.nav.navigateBack('/tasks');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async markDone(t: Task): Promise<void> {
    this.busy.set(true);
    try {
      const { next } = await this.svc.complete(t);
      await this.toast.show(next ? `Done. Next: ${dueLabel(next, this.today)}` : 'Done', 'success');
      await this.nav.navigateBack('/tasks');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    const t = this.existing();
    if (!t) return;
    try {
      await this.svc.remove(t.id);
      await this.toast.show('Task deleted', 'success');
      await this.nav.navigateBack('/tasks');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  doneWhen(t: Task): string {
    return t.completed_at ? new Date(t.completed_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  }
}
