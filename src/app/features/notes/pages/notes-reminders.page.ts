import { ThumbComponent } from '../../../shared/ui/thumb.component';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { isNative } from '../../../core/native/platform';
import { ToastService } from '../../../core/ui/toast.service';
import { displayTitle, fromLocalInput, reminderError, toLocalInput } from '../../../shared/domain/notes';
import { Note } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { NoteWhenPipe } from '../note-actions';
import { NotesService } from '../notes.service';

/** Every note reminder: upcoming and past. Change the time, or clear it. */
@Component({
  selector: 'nx-notes-reminders',
  imports: [ThumbComponent, IonContent, IonIcon, RouterLink, NgTemplateOutlet, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, NoteWhenPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Note reminders" fallback="/notes" />
      <main class="nx-page">
        @if (!native) {
          <div class="nx-banner"><ion-icon name="information-circle-outline"></ion-icon><span>Reminder alerts pop up on your phone through the Nexora app.</span></div>
        }

        @if (svc.loading()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          <div class="nx-section-head"><h2>Upcoming</h2><span class="nx-muted small">{{ upcoming().length }}</span></div>
          <div class="nx-list">
            @for (n of upcoming(); track n.id) {
              <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: n, past: false }" />
            } @empty {
              <nx-empty-state icon="alarm-outline" title="No upcoming reminders" text="Open a note's ⋮ menu, or its details while editing, to set a reminder." />
            }
          </div>

          @if (past().length) {
            <div class="nx-section-head"><h2>Past</h2>
              <button class="link" type="button" (click)="clearPast()" [disabled]="busy()">Clear all</button></div>
            <div class="nx-list">
              @for (n of past(); track n.id) {
                <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: n, past: true }" />
              }
            </div>
          }
        }

        <ng-template #row let-n let-past="past">
          <div class="rem">
            <a class="nx-row" [routerLink]="['/notes', n.id]">
              <nx-thumb [src]="svc.photoOf(n.id)"><span [class]="'nx-tile ' + (past ? 'red' : 'violet')"><ion-icon name="alarm-outline"></ion-icon></span></nx-thumb>
              <span class="body"><span class="title">{{ titleOf(n) }}</span><span class="sub" [class.past]="past">{{ n.reminder_at | noteWhen }}@if (n.is_archived) { · Archived }</span></span>
            </a>
            <div class="acts">
              <button type="button" (click)="startEdit(n)" [attr.aria-label]="'Change reminder for ' + titleOf(n)"><ion-icon name="create-outline"></ion-icon></button>
              <button type="button" class="danger" (click)="clear(n)" [disabled]="busy()" [attr.aria-label]="'Clear reminder for ' + titleOf(n)"><ion-icon name="close-circle-outline"></ion-icon></button>
            </div>
            @if (editId() === n.id) {
              <div class="edit">
                <input type="datetime-local" [value]="when()" [min]="minWhen" (input)="when.set($any($event.target).value); err.set(null)" aria-label="New reminder time" />
                <button class="nx-btn sm" type="button" (click)="save(n)" [disabled]="busy() || !when()">Save</button>
                <button class="nx-btn sm outline" type="button" (click)="editId.set(null)">Cancel</button>
                @if (err()) { <span class="err" role="alert">{{ err() }}</span> }
              </div>
            }
          </div>
        </ng-template>
      </main>
    </ion-content>
  `,
  styles: `
    .small { font-size: 12px; }
    .link { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .rem { display: flex; flex-wrap: wrap; align-items: center; }
    .rem .nx-row { flex: 1; min-width: 0; }
    .sub.past { color: var(--nx-danger); }
    .acts { display: flex; gap: 2px; }
    .acts button { width: 36px; height: 36px; border: 0; border-radius: 50%; background: none; color: var(--nx-muted); display: grid; place-items: center; font-size: 18px; cursor: pointer; }
    .acts .danger { color: var(--nx-danger); }
    .edit { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 4px 12px 12px; }
    .edit input { flex: 1; min-width: 180px; font: 400 14px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 10px; color-scheme: light dark; }
    .err { flex-basis: 100%; color: var(--nx-danger); font-size: 12px; }
  `,
})
export class NotesRemindersPage implements OnInit {
  readonly svc = inject(NotesService);
  private readonly toast = inject(ToastService);

  readonly native = isNative();
  readonly minWhen = toLocalInput(new Date().toISOString());
  readonly editId = signal<string | null>(null);
  readonly when = signal('');
  readonly err = signal<string | null>(null);
  readonly busy = signal(false);
  private readonly now = signal(new Date().toISOString());

  readonly upcoming = computed(() => this.svc.withReminders().filter((n) => n.reminder_at! > this.now()));
  readonly past = computed(() =>
    this.svc
      .withReminders()
      .filter((n) => n.reminder_at! <= this.now())
      .reverse(),
  );

  ngOnInit(): void {
    void this.svc.load();
  }

  ionViewWillEnter(): void {
    this.now.set(new Date().toISOString());
  }

  titleOf(n: Note): string {
    return displayTitle(n);
  }

  startEdit(n: Note): void {
    this.editId.set(n.id);
    this.err.set(null);
    this.when.set(n.reminder_at && n.reminder_at > this.now() ? toLocalInput(n.reminder_at) : '');
  }

  async save(n: Note): Promise<void> {
    const at = fromLocalInput(this.when());
    const e = reminderError(at);
    if (e) return void this.err.set(e);
    this.busy.set(true);
    try {
      await this.svc.setReminder(n, at);
      this.editId.set(null);
      this.now.set(new Date().toISOString());
      await this.toast.show('Reminder updated', 'success');
    } catch (x) {
      await this.toast.error(x);
    } finally {
      this.busy.set(false);
    }
  }

  async clear(n: Note): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.setReminder(n, null);
      await this.toast.show('Reminder cleared', 'success');
    } catch (x) {
      await this.toast.error(x);
    } finally {
      this.busy.set(false);
    }
  }

  async clearPast(): Promise<void> {
    this.busy.set(true);
    try {
      for (const n of this.past()) await this.svc.setReminder(n, null);
      await this.toast.show('Past reminders cleared', 'success');
    } catch (x) {
      await this.toast.error(x);
    } finally {
      this.busy.set(false);
    }
  }
}
