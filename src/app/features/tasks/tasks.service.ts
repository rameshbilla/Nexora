import { computed, inject, Injectable } from '@angular/core';
import { DataStore } from '../../core/state/data-store';
import { todayIso } from '../../shared/domain/day-math';
import { compareTasks, doneOn, groupOf, isOpen, nextDueAfter } from '../../shared/domain/tasks';
import { NewRow, Task, TaskCompletion } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';

export type TaskInput = Omit<NewRow<'tasks'>, 'completed_at'>;

/**
 * Daily Tasks. Rows live in `tasks` / `task_completions` (RLS: owner only) and are cached in
 * the phone's encrypted database like every other table, so the list opens offline.
 * Ticking off a task always adds a history row; history is only removed by "Undo".
 */
@Injectable({ providedIn: 'root' })
export class TasksService {
  private readonly store = inject(DataStore);
  private readonly calendar = inject(CalendarService);

  readonly loading = computed(() => this.store.tasks.loading());
  readonly error = computed(() => this.store.tasks.error() ?? this.store.taskCompletions.error());

  readonly tasks = computed(() => this.store.tasks.items().filter((t) => !t.deleted_at));
  /** Every task, deleted ones too (their history still shows). */
  readonly byId = computed(() => new Map(this.store.tasks.items().map((t) => [t.id, t])));
  readonly open = computed(() => this.tasks().filter(isOpen).sort(compareTasks));
  readonly history = computed(() => this.store.taskCompletions.items().filter((c) => !c.deleted_at));

  readonly groups = computed(() => {
    const today = todayIso();
    const g = { overdue: [] as Task[], today: [] as Task[], upcoming: [] as Task[], someday: [] as Task[] };
    for (const t of this.open()) g[groupOf(t, today)].push(t);
    return g;
  });

  /** Home → Today: overdue and today's open tasks, and what was done today. */
  readonly todayList = computed(() => [...this.groups().overdue, ...this.groups().today]);
  readonly doneToday = computed(() => doneOn(this.history(), todayIso()));

  load(force = false): Promise<unknown> {
    return Promise.all([this.store.tasks.load(force), this.store.taskCompletions.load(force)]);
  }

  task(id: string): Task | undefined {
    return this.store.tasks.byId(id);
  }

  async add(row: TaskInput): Promise<Task> {
    const saved = await this.store.tasks.add({ ...row, completed_at: null });
    void this.reschedule();
    return saved;
  }

  async update(id: string, patch: Partial<TaskInput>): Promise<Task> {
    const saved = await this.store.tasks.patch(id, patch);
    void this.reschedule();
    return saved;
  }

  /** Soft delete: the task leaves the lists; its completed history stays. */
  async remove(id: string): Promise<void> {
    await this.store.tasks.remove(id);
    void this.reschedule();
  }

  /** Ticks off the current date. A repeating task moves to its next date; the last one ends it. */
  async complete(t: Task): Promise<{ next: string | null }> {
    const now = new Date().toISOString();
    await this.store.taskCompletions.add({ task_id: t.id, occurrence_date: t.due_date, title: t.title, completed_at: now });
    const next = nextDueAfter(t, todayIso());
    if (next) await this.store.tasks.patch(t.id, { due_date: next });
    else await this.store.tasks.patch(t.id, { completed_at: now });
    void this.reschedule();
    return { next };
  }

  /** Undoes a tick: removes that history row and puts the task back on that date. */
  async undo(c: TaskCompletion): Promise<void> {
    const t = this.task(c.task_id);
    await this.store.taskCompletions.remove(c.id);
    if (t && !t.deleted_at) await this.store.tasks.patch(t.id, { completed_at: null, ...(c.occurrence_date ? { due_date: c.occurrence_date } : {}) });
    void this.reschedule();
  }

  /** The latest tick of a task (for "Undo" right after ticking). */
  lastCompletion(taskId: string): TaskCompletion | undefined {
    return this.history()
      .filter((c) => c.task_id === taskId)
      .sort((a, b) => b.completed_at.localeCompare(a.completed_at))[0];
  }

  private reschedule(): Promise<number> {
    return this.calendar.scheduleNotifications().catch(() => 0);
  }
}
