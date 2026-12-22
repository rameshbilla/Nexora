import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { LINK_SOURCE_KEYS, LINK_SOURCES } from '../../../shared/domain/smart-links';

/** Quick Add: pick what to save, then the matching form opens. */
@Component({
  selector: 'nx-quick-add-sheet',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="back" (click)="closed.emit()" aria-hidden="true"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="Quick add" (keydown.escape)="closed.emit()">
      <div class="grab" aria-hidden="true"></div>
      <header>
        <b>Save to Smart Links</b>
        <button class="nx-icon-btn" type="button" (click)="closed.emit()" aria-label="Close"><ion-icon name="close"></ion-icon></button>
      </header>
      <div class="opts">
        @for (k of keys; track k) {
          <a class="opt" routerLink="/links/new" [queryParams]="{ source: k }" (click)="closed.emit()">
            <span [class]="'nx-tile ' + sources[k].color" aria-hidden="true"><ion-icon [name]="sources[k].icon"></ion-icon></span>
            <span class="t"><b>{{ sources[k].label }}</b><small>{{ sources[k].hint }}</small></span>
            <ion-icon name="chevron-forward" class="chev" aria-hidden="true"></ion-icon>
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
    .opts { display: flex; flex-direction: column; gap: 6px; }
    .opt { display: flex; align-items: center; gap: 12px; padding: 10px 8px; border-radius: 14px; text-decoration: none; color: inherit; }
    .opt:active { background: var(--nx-surface-2); }
    .t { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .t b { font-size: 14.5px; }
    .t small { font-size: 12px; color: var(--nx-muted); }
    .chev { color: var(--nx-muted); }
  `,
})
export class QuickAddSheetComponent {
  readonly closed = output<void>();
  readonly keys = LINK_SOURCE_KEYS;
  readonly sources = LINK_SOURCES;
}
