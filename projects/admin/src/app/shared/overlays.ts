import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Dialogs, Toasts } from '../core/ui';

/** Renders the open dialog and toasts. Placed once, in the app root. */
@Component({
  selector: 'ax-overlays',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (dialogs.current(); as d) {
      <div class="backdrop" (click)="dialogs.close(null)"></div>
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title" (keydown.escape)="dialogs.close(null)">
        <h2 id="dlg-title">{{ d.title }}</h2>
        <p class="msg">{{ d.message }}</p>
        @if (d.input; as inp) {
          <label class="field">
            <span>{{ inp.label }}</span>
            @if (inp.multiline) {
              <textarea #field rows="3" maxlength="1000" [placeholder]="inp.placeholder ?? ''" (input)="text.set($any($event.target).value)"></textarea>
            } @else {
              <input #field maxlength="254" [placeholder]="inp.placeholder ?? ''" (input)="text.set($any($event.target).value)" (keydown.enter)="ok()" />
            }
          </label>
        }
        @if (d.typeToConfirm) {
          <label class="field">
            <span>Type <b>{{ d.typeToConfirm }}</b> to confirm</span>
            <input #field autocomplete="off" spellcheck="false" (input)="typed.set($any($event.target).value)" />
          </label>
        }
        <div class="actions">
          <button type="button" class="btn ghost" (click)="dialogs.close(null)">Cancel</button>
          <button type="button" class="btn" [class.danger]="d.danger" [disabled]="!canConfirm()" (click)="ok()">{{ d.confirmLabel ?? 'Confirm' }}</button>
        </div>
      </div>
    }
    <div class="toasts" aria-live="polite">
      @for (t of toasts.items(); track t.id) {
        <div class="toast" [class]="'toast ' + t.kind" role="status"><span>{{ t.text }}</span><button type="button" aria-label="Dismiss" (click)="toasts.dismiss(t.id)">×</button></div>
      }
    </div>
  `,
  styles: `
    .backdrop { position: fixed; inset: 0; background: rgba(15, 13, 31, .45); z-index: 50; }
    .dialog { position: fixed; z-index: 51; left: 50%; top: 18vh; transform: translateX(-50%); width: min(460px, calc(100vw - 32px)); background: var(--nx-surface); border-radius: var(--nx-radius-card); padding: 20px; box-shadow: 0 20px 50px rgba(0,0,0,.25); }
    h2 { margin: 0 0 6px; font: 600 18px var(--nx-font-display); }
    .msg { margin: 0 0 14px; color: var(--nx-muted); white-space: pre-line; }
    .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
    .toasts { position: fixed; z-index: 60; right: 16px; bottom: 16px; display: flex; flex-direction: column; gap: 8px; max-width: min(420px, calc(100vw - 32px)); }
    .toast { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 12px; background: var(--nx-ink); color: var(--nx-surface); box-shadow: var(--nx-shadow-card); font-size: 13.5px; }
    .toast.error { background: var(--nx-danger); color: #fff; }
    .toast button { background: none; border: 0; color: inherit; font-size: 18px; line-height: 1; cursor: pointer; margin-left: auto; }
  `,
})
export class OverlaysComponent {
  protected readonly dialogs = inject(Dialogs);
  protected readonly toasts = inject(Toasts);
  protected readonly text = signal('');
  protected readonly typed = signal('');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  protected readonly canConfirm = computed(() => {
    const d = this.dialogs.current();
    if (!d) return false;
    if (d.typeToConfirm && this.typed().trim() !== d.typeToConfirm) return false;
    if (d.input?.required && this.text().trim().length < 3) return false;
    return true;
  });

  constructor() {
    effect(() => {
      if (this.dialogs.current()) {
        this.text.set('');
        this.typed.set('');
        queueMicrotask(() => this.field()?.nativeElement.focus());
      }
    });
  }

  protected ok(): void {
    if (this.canConfirm()) this.dialogs.close(this.text().trim());
  }
}
