import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { AppConfigService } from '../../core/config/app-config.service';
import { TileColor } from '../../shared/models/domain';

interface QuickAction {
  label: string;
  icon: string;
  color: TileColor;
  link: string;
  query?: Record<string, string>;
}

/** Everything you can add, one tap away. Actions for switched-off features are hidden. */
export const QUICK_ACTIONS: readonly QuickAction[] = [
  { label: 'Expense', icon: 'arrow-up-circle-outline', color: 'red', link: '/money/new' },
  { label: 'Income', icon: 'arrow-down-circle-outline', color: 'green', link: '/money/new', query: { type: 'income' } },
  { label: 'Bill', icon: 'receipt-outline', color: 'orange', link: '/bills/new' },
  { label: 'Task', icon: 'checkbox-outline', color: 'blue', link: '/tasks/new' },
  { label: 'Note', icon: 'create-outline', color: 'amber', link: '/notes/new' },
  { label: 'Event', icon: 'calendar-outline', color: 'violet', link: '/events/new' },
  { label: 'Reminder', icon: 'alarm-outline', color: 'orange', link: '/tasks/new', query: { reminder: '1' } },
  { label: 'Document', icon: 'document-lock-outline', color: 'teal', link: '/vault/doc/new' },
  { label: 'Smart Link', icon: 'bookmarks-outline', color: 'violet', link: '/links/new' },
  { label: 'Loan payment', icon: 'cash-outline', color: 'green', link: '/lending' },
];

@Component({
  selector: 'nx-quick-add',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="back" (click)="closed.emit()" aria-hidden="true"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="Quick add" (keydown.escape)="closed.emit()">
      <div class="grab" aria-hidden="true"></div>
      <header>
        <b>Quick add</b>
        <button class="nx-icon-btn" type="button" (click)="closed.emit()" aria-label="Close"><ion-icon name="close"></ion-icon></button>
      </header>
      <div class="grid">
        @for (a of actions(); track a.label) {
          <a class="opt" [routerLink]="a.link" [queryParams]="a.query ?? {}" (click)="closed.emit()">
            <span [class]="'nx-tile ' + a.color" aria-hidden="true"><ion-icon [name]="a.icon"></ion-icon></span>
            <span class="t">{{ a.label }}</span>
          </a>
        }
      </div>
    </section>
  `,
  styles: `
    :host { position: fixed; inset: 0; z-index: 900; display: flex; flex-direction: column; justify-content: flex-end; }
    .back { position: absolute; inset: 0; background: rgba(12, 10, 30, .45); animation: fade .15s ease-out; }
    .sheet { position: relative; max-height: 88vh; overflow-y: auto; background: var(--nx-surface); color: var(--nx-ink); border-radius: 22px 22px 0 0; padding: 8px 16px calc(18px + env(safe-area-inset-bottom, 0px)); display: flex; flex-direction: column; gap: 12px; animation: up .2s ease-out; width: 100%; max-width: 640px; margin: 0 auto; }
    @keyframes up { from { transform: translateY(40px); opacity: .4; } }
    @keyframes fade { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .sheet, .back { animation: none; } }
    .grab { width: 40px; height: 4px; border-radius: 2px; background: var(--nx-line); margin: 2px auto 0; }
    header { display: flex; align-items: center; gap: 8px; }
    header b { flex: 1; font: 600 16px var(--nx-font-display); }
    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .opt { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 14px 6px; border-radius: 16px; text-decoration: none; color: inherit; background: var(--nx-surface-2); min-height: 92px; justify-content: center; }
    .opt:active { transform: scale(.97); }
    .t { font-size: 13px; font-weight: 500; text-align: center; }
  `,
})
export class QuickAddComponent {
  readonly closed = output<void>();
  private readonly config = inject(AppConfigService);
  readonly actions = computed(() => QUICK_ACTIONS.filter((a) => this.config.isAvailable(a.link)));
}
