import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { dueLabel, filterHistory, filterTasks, NO_TASK_FILTERS, TASK_CATEGORIES, TASK_CATEGORY_KEYS, TASK_PRIORITIES, TASK_PRIORITY_KEYS, TaskFilters } from '../../shared/domain/tasks';
import { Task, TaskCompletion } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { TaskRowComponent } from './task-row.component';
import { TasksService } from './tasks.service';

type View = 'today' | 'upcoming' | 'someday' | 'all' | 'done';
const VIEWS: ReadonlyArray<{ key: View; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'someday', label: 'No date' },
  { key: 'all', label: 'All open' },
  { key: 'done', label: 'Completed' },
];

/**
 * Tasks: Today (overdue + today), Upcoming, No date, All open and the Completed history, with
 * search, category / priority filters and a one-line quick add for today.
 */
@Component({
  selector: 'nx-tasks',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, TaskRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Tasks" fallback="/tabs/home">
        <button class="nx-icon-btn" type="button" (click)="setView('done')" aria-label="Completed history"><ion-icon name="time-outline"></ion-icon></button>
      </nx-back-header>

      <main class="nx-page">
        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load(true)">Retry</button></nx-error-state>
        }

        <form class="quick nx-card" (submit)="$event.preventDefault(); quickAdd()" aria-label="Add a task for today">
          <ion-icon name="add-circle-outline" aria-hidden="true"></ion-icon>
          <input type="text" maxlength="200" placeholder="Add a task for today…" [value]="quickTitle()" (input)="quickTitle.set($any($event.target).value)" enterkeyhint="done" aria-label="New task for today" />
          @if (quickTitle().trim()) { <button class="nx-btn sm" type="submit" [disabled]="busy()">Add</button> }
        </form>

        <div class="search">
          <div class="nx-field q">
            <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
            <input type="search" placeholder="Search tasks…" [value]="filters().query" (input)="set('query', $any($event.target).value)" aria-label="Search tasks" />
          </div>
          <button class="nx-icon-btn filt" type="button" [class.on]="showFilters() || filtered()" (click)="showFilters.set(!showFilters())" [attr.aria-expanded]="showFilters()" aria-label="Task filters"><ion-icon name="options-outline"></ion-icon></button>
        </div>

        @if (showFilters()) {
          <section class="nx-card filters" aria-label="Task filters">
            <div class="nx-grid-2">
              <label class="nx-field"><span class="lbl">Category</span>
                <select [value]="filters().category" (change)="set('category', $any($event.target).value)">
                  <option value="all">All categories</option>
                  @for (k of catKeys; track k) { <option [value]="k">{{ cats[k].label }}</option> }
                </select></label>
              <label class="nx-field"><span class="lbl">Priority</span>
                <select [value]="filters().priority" (change)="set('priority', $any($event.target).value)">
                  <option value="all">Any priority</option>
                  @for (k of prioKeys; track k) { <option [value]="k">{{ prios[k].label }}</option> }
                </select></label>
            </div>
            @if (filtered()) { <button class="link" type="button" (click)="filters.set(noFilters)">Clear filters</button> }
          </section>
        }

        <nav class="views" aria-label="Task lists">
          @for (v of views; track v.key) {
            <button type="button" class="chip" [class.on]="view() === v.key" [attr.aria-current]="view() === v.key ? 'page' : null" (click)="setView(v.key)">
              {{ v.label }}<span class="n">{{ countOf(v.key) }}</span>
            </button>
          }
        </nav>

        @if (svc.loading()) {
          <nx-skeleton-list [count]="5" />
        } @else if (view() === 'done') {
          <div class="list" aria-label="Completed tasks">
            @for (g of historyDays(); track g.day) {
              <h3 class="day">{{ g.label }}</h3>
              @for (c of g.items; track c.id) {
                <div class="hist">
                  <ion-icon name="checkmark-circle" class="ok" aria-hidden="true"></ion-icon>
                  <span class="ht"><b>{{ c.title }}</b><small>Done {{ timeOf(c.completed_at) }}{{ c.occurrence_date && c.occurrence_date !== g.day ? ' · was due ' + due(c.occurrence_date) : '' }}</small></span>
                  @if (canUndo(c)) { <button class="link" type="button" (click)="undo(c)" [attr.aria-label]="'Undo ' + c.title">Undo</button> }
                </div>
              }
            } @empty {
              <nx-empty-state icon="checkmark-done-outline" [title]="filtered() ? 'Nothing matches' : 'Nothing completed yet'" text="Tasks you tick off are kept here, with the date." />
            }
          </div>
        } @else {
          @for (s of sections(); track s.key) {
            @if (s.items.length) {
              <div class="nx-section-head"><h2 [class.late]="s.key === 'overdue'">{{ s.label }}</h2><span class="nx-muted small">{{ s.items.length }}</span></div>
              <div class="list">
                @for (t of s.items; track t.id) { <nx-task-row [task]="t" [busy]="working() === t.id" (toggle)="complete($event)" /> }
              </div>
            }
          }
          @if (!shownCount()) {
            @if (filtered()) {
              <nx-empty-state icon="search-outline" title="Nothing matches" text="Try another word or clear the filters." />
            } @else if (view() === 'today') {
              <nx-empty-state icon="sunny-outline" title="Nothing due today" [text]="svc.doneToday().length ? 'All done for today. Nice work!' : 'Add a task above, or tap + for one with a date, repeat or reminder.'" />
            } @else {
              <nx-empty-state icon="checkbox-outline" title="No tasks here" text="Tap + to add a task with a date, priority, repeat or reminder." />
            }
          }
          @if (view() === 'today' && svc.doneToday().length) {
            <p class="nx-muted small donecount"><ion-icon name="checkmark-done-outline" aria-hidden="true"></ion-icon> {{ svc.doneToday().length }} done today · <button class="link" type="button" (click)="setView('done')">See history</button></p>
          }
        }
      </main>

      <a slot="fixed" class="fab" routerLink="/tasks/new" [queryParams]="view() === 'today' ? { date: today } : {}" aria-label="New task"><ion-icon name="add"></ion-icon></a>
    </ion-content>
  `,
  styles: `
    .quick { display: flex; align-items: center; gap: 8px; padding: 6px 8px 6px 14px; }
    .quick ion-icon { color: var(--nx-primary); font-size: 22px; flex: none; }
    .quick input { flex: 1; min-width: 0; border: 0; background: none; padding: 10px 0; font: 15px var(--nx-font-body); color: var(--nx-ink); outline: none; }
    .search { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; }
    .search .q { position: relative; }
    .search .q ion-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); font-size: 17px; pointer-events: none; }
    .search .q input { padding: 10px 12px 10px 36px; font-size: 14px; }
    .filt.on { color: var(--nx-primary); background: var(--nx-primary-soft); }
    .filters { display: flex; flex-direction: column; gap: 10px; }
    .filters select { padding: 9px 10px; font-size: 13.5px; }
    .lbl { font-size: 12px; font-weight: 600; color: var(--nx-muted); }
    .views { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
    .views::-webkit-scrollbar { display: none; }
    .chip { flex: none; display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .chip.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .chip .n { font-size: 11px; min-width: 18px; padding: 0 5px; border-radius: 999px; background: var(--nx-surface-2); color: var(--nx-muted); text-align: center; }
    .list { display: flex; flex-direction: column; gap: 8px; }
    h2.late { color: var(--nx-danger); }
    .small { font-size: 12px; }
    .day { margin: 8px 0 0; font: 600 13px var(--nx-font-body); color: var(--nx-muted); }
    .hist { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px; background: var(--nx-surface); border: 1px solid var(--nx-line); }
    .hist .ok { color: var(--nx-success); font-size: 22px; flex: none; }
    .ht { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .ht b { font-size: 14px; font-weight: 500; overflow-wrap: anywhere; }
    .ht small { font-size: 12px; color: var(--nx-muted); }
    .link { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .donecount { display: flex; align-items: center; gap: 6px; justify-content: center; }
    .fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 28px; box-shadow: var(--nx-shadow-hero); }
    main { padding-bottom: 110px; }
  `,
})
export class TasksPage implements OnInit {
  readonly svc = inject(TasksService);
  private readonly toast = inject(ToastService);

  /** ?view=upcoming|someday|all|done (from Home or a notification). */
  readonly viewParam = input<string | undefined>(undefined, { alias: 'view' });

  readonly views = VIEWS;
  readonly cats = TASK_CATEGORIES;
  readonly catKeys = TASK_CATEGORY_KEYS;
  readonly prios = TASK_PRIORITIES;
  readonly prioKeys = TASK_PRIORITY_KEYS;
  readonly noFilters = NO_TASK_FILTERS;
  readonly today = todayIso();

  readonly view = signal<View>('today');
  readonly filters = signal<TaskFilters>(NO_TASK_FILTERS);
  readonly showFilters = signal(false);
  readonly quickTitle = signal('');
  readonly busy = signal(false);
  readonly working = signal<string | null>(null);

  readonly filtered = computed(() => {
    const f = this.filters();
    return !!f.query.trim() || f.category !== 'all' || f.priority !== 'all';
  });

  readonly sections = computed(() => {
    const g = this.svc.groups();
    const f = (l: Task[]) => filterTasks(l, this.filters());
    switch (this.view()) {
      case 'today':
        return [
          { key: 'overdue', label: 'Overdue', items: f(g.overdue) },
          { key: 'today', label: 'Today', items: f(g.today) },
        ];
      case 'upcoming':
        return [{ key: 'upcoming', label: 'Upcoming', items: f(g.upcoming) }];
      case 'someday':
        return [{ key: 'someday', label: 'No date', items: f(g.someday) }];
      default:
        return [
          { key: 'overdue', label: 'Overdue', items: f(g.overdue) },
          { key: 'today', label: 'Today', items: f(g.today) },
          { key: 'upcoming', label: 'Upcoming', items: f(g.upcoming) },
          { key: 'someday', label: 'No date', items: f(g.someday) },
        ];
    }
  });
  readonly shownCount = computed(() => this.sections().reduce((s, x) => s + x.items.length, 0));

  readonly historyDays = computed(() => {
    const list = filterHistory(this.svc.history(), this.svc.byId(), this.filters());
    const out: Array<{ day: string; label: string; items: TaskCompletion[] }> = [];
    for (const c of list) {
      const day = localDay(c.completed_at);
      let g = out[out.length - 1];
      if (!g || g.day !== day) out.push((g = { day, label: dueLabel(day, this.today), items: [] }));
      g.items.push(c);
    }
    return out;
  });

  ngOnInit(): void {
    const v = this.viewParam();
    if (v && VIEWS.some((x) => x.key === v)) this.view.set(v as View);
    void this.svc.load();
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.load(true).catch(() => undefined);
    await (ev.target as HTMLIonRefresherElement).complete();
  }

  setView(v: View): void {
    this.view.set(v);
  }

  set<K extends keyof TaskFilters>(key: K, value: TaskFilters[K]): void {
    this.filters.update((f) => ({ ...f, [key]: value }));
  }

  countOf(v: View): number {
    const g = this.svc.groups();
    switch (v) {
      case 'today':
        return g.overdue.length + g.today.length;
      case 'upcoming':
        return g.upcoming.length;
      case 'someday':
        return g.someday.length;
      case 'all':
        return this.svc.open().length;
      case 'done':
        return this.svc.history().length;
    }
  }

  async quickAdd(): Promise<void> {
    const title = this.quickTitle().trim();
    if (!title || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.add(newTask(title, this.today));
      this.quickTitle.set('');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async complete(t: Task): Promise<void> {
    if (this.working()) return;
    this.working.set(t.id);
    try {
      const { next } = await this.svc.complete(t);
      const c = this.svc.lastCompletion(t.id);
      const msg = next ? `Done. Next: ${dueLabel(next, this.today)}` : 'Done';
      if (c) await this.toast.withAction(msg, 'Undo', () => this.svc.undo(c));
      else await this.toast.show(msg, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.working.set(null);
    }
  }

  /** Undo only for a task that still exists and whose latest tick this is. */
  canUndo(c: TaskCompletion): boolean {
    const t = this.svc.byId().get(c.task_id);
    return !!t && !t.deleted_at && this.svc.lastCompletion(c.task_id)?.id === c.id;
  }

  async undo(c: TaskCompletion): Promise<void> {
    try {
      await this.svc.undo(c);
      await this.toast.show('Moved back to your list', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  due(d: string): string {
    return dueLabel(d, this.today);
  }

  timeOf(iso: string): string {
    return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  }
}

/** A plain task for a date: medium priority, no repeat, reminder on at 09:00. */
export function newTask(title: string, date: string | null) {
  return {
    title,
    notes: '',
    priority: 'medium' as const,
    category: 'personal' as const,
    due_date: date,
    due_time: null,
    recurrence: 'none' as const,
    repeat_interval: 1,
    repeat_weekdays: [],
    repeat_start: null,
    repeat_until: null,
    reminders_on: true,
    remind_before_min: 0,
  };
}

function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
