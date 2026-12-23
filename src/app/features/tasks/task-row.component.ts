import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { todayIso } from '../../shared/domain/day-math';
import { dueLabel, TASK_CATEGORIES } from '../../shared/domain/tasks';
import { Task } from '../../shared/models/domain';

/** One task: a round tick button, the title and its date / repeat / category; tap opens it. */
@Component({
  selector: 'nx-task-row',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let t = task();
    <div class="row" [class.done]="done()" [class.high]="t.priority === 'high'">
      <button class="tick" type="button" (click)="toggle.emit(t)" [disabled]="busy()" [attr.aria-pressed]="done()"
        [attr.aria-label]="(done() ? 'Mark not done: ' : 'Mark done: ') + t.title">
        <ion-icon [name]="done() ? 'checkmark-circle' : 'ellipse-outline'" aria-hidden="true"></ion-icon>
      </button>
      <a class="body" [routerLink]="['/tasks', t.id]">
        <span class="title">{{ t.title }}</span>
        <span class="meta">
          @if (t.due_date) { <span [class.late]="late()">{{ due() }}{{ t.due_time ? ' · ' + t.due_time : '' }}</span> }
          @if (t.recurrence !== 'none') { <ion-icon name="repeat-outline" aria-label="Repeats"></ion-icon> }
          <span class="cat">{{ cat().label }}</span>
          @if (t.priority === 'high') { <span class="flag"><ion-icon name="flag" aria-hidden="true"></ion-icon> High</span> }
        </span>
      </a>
    </div>
  `,
  styles: `
    .row { display: flex; align-items: center; gap: 4px; background: var(--nx-surface); border-radius: 16px; padding: 6px 12px 6px 4px; box-shadow: var(--nx-shadow-card, none); border: 1px solid var(--nx-line); }
    .tick { flex: none; width: 44px; height: 44px; display: grid; place-items: center; border: 0; background: none; color: var(--nx-muted); font-size: 24px; cursor: pointer; border-radius: 50%; }
    .row.high .tick { color: var(--nx-danger); }
    .row.done .tick { color: var(--nx-success, #12a150); }
    .tick:disabled { opacity: .5; }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 6px 0; text-decoration: none; color: inherit; }
    .title { font-size: 14.5px; font-weight: 500; overflow-wrap: anywhere; }
    .row.done .title { text-decoration: line-through; color: var(--nx-muted); }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 12px; color: var(--nx-muted); }
    .meta ion-icon { font-size: 13px; }
    .late { color: var(--nx-danger); font-weight: 500; }
    .flag { display: inline-flex; align-items: center; gap: 2px; color: var(--nx-danger); }
  `,
})
export class TaskRowComponent {
  readonly task = input.required<Task>();
  /** Shown ticked (history rows / just done). */
  readonly done = input(false);
  readonly busy = input(false);
  readonly toggle = output<Task>();

  private readonly today = todayIso();
  readonly due = computed(() => dueLabel(this.task().due_date, this.today));
  readonly late = computed(() => !this.done() && !!this.task().due_date && this.task().due_date! < this.today);
  readonly cat = computed(() => TASK_CATEGORIES[this.task().category] ?? TASK_CATEGORIES.other);
}
