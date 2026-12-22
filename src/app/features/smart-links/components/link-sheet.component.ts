import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { linkShareText } from '../../../shared/domain/smart-links';
import { SmartLink } from '../../../shared/models/domain';
import { SmartLinksService } from '../smart-links.service';

/** Bottom sheet for one link (the ⋮ menu): favorite, important, pin, Quick Access, category, edit, delete. */
@Component({
  selector: 'nx-link-sheet',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="back" (click)="closed.emit()" aria-hidden="true"></div>
    <section class="sheet" role="dialog" aria-modal="true" [attr.aria-label]="'Actions for ' + link().title" (keydown.escape)="closed.emit()">
      <div class="grab" aria-hidden="true"></div>
      <header>
        <b>{{ link().title }}</b>
        <button class="nx-icon-btn" type="button" (click)="closed.emit()" aria-label="Close"><ion-icon name="close"></ion-icon></button>
      </header>
      <div class="acts">
        <button type="button" (click)="flag('is_favorite')" [disabled]="busy()"><ion-icon [name]="link().is_favorite ? 'star' : 'star-outline'"></ion-icon><span>{{ link().is_favorite ? 'Unfavorite' : 'Favorite' }}</span></button>
        <button type="button" (click)="flag('is_important')" [disabled]="busy()"><ion-icon [name]="link().is_important ? 'alert-circle' : 'alert-circle-outline'"></ion-icon><span>{{ link().is_important ? 'Not important' : 'Important' }}</span></button>
        <button type="button" (click)="flag('is_pinned')" [disabled]="busy()"><ion-icon [name]="link().is_pinned ? 'pin' : 'pin-outline'"></ion-icon><span>{{ link().is_pinned ? 'Unpin' : 'Pin to top' }}</span></button>
        <button type="button" (click)="quick()" [disabled]="busy()"><ion-icon [name]="link().quick_access_order !== null ? 'home' : 'home-outline'"></ion-icon><span>{{ link().quick_access_order !== null ? 'Off Home' : 'On Home' }}</span></button>
        <button type="button" (click)="go(['/links', link().id, 'edit'])"><ion-icon name="create-outline"></ion-icon><span>Edit</span></button>
        <button type="button" (click)="go(['/links', link().id])"><ion-icon name="information-circle-outline"></ion-icon><span>Details</span></button>
        <button type="button" (click)="share()"><ion-icon name="share-social-outline"></ion-icon><span>Share</span></button>
        <button type="button" (click)="copy()"><ion-icon name="copy-outline"></ion-icon><span>Copy</span></button>
      </div>
      <label class="nx-field"><span class="lbl"><ion-icon name="pricetag-outline"></ion-icon> Category</span>
        <select [value]="link().category_id ?? ''" (change)="move($any($event.target).value)">
          <option value="">No category</option>
          @for (c of svc.categories(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }
        </select>
      </label>
      @if (confirmDelete()) {
        <div class="confirm" role="alertdialog" aria-label="Confirm delete">
          <p>Delete "{{ link().title }}" from Smart Links? Only the saved reference is removed; the original file, email or website is not touched.</p>
          <div class="nx-grid-2">
            <button class="nx-btn danger sm" type="button" (click)="remove()" [disabled]="busy()">{{ busy() ? 'Deleting…' : 'Delete' }}</button>
            <button class="nx-btn outline sm" type="button" (click)="confirmDelete.set(false)">Cancel</button>
          </div>
        </div>
      } @else {
        <button class="row danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete</button>
      }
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
    header b { flex: 1; min-width: 0; font: 600 16px var(--nx-font-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .acts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    .acts button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 2px; text-align: center; line-height: 1.2; border: 1px solid var(--nx-line); border-radius: 14px; background: var(--nx-surface); color: var(--nx-ink); font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .acts button ion-icon { font-size: 21px; color: var(--nx-primary); }
    .acts button:disabled { opacity: .5; }
    .lbl { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--nx-muted); }
    .nx-field select { padding: 10px 12px; font-size: 14px; }
    .row { display: flex; align-items: center; justify-content: center; gap: 8px; border: 1px solid var(--nx-line); border-radius: 14px; background: none; padding: 12px; font: 600 14px var(--nx-font-body); cursor: pointer; color: var(--nx-ink); }
    .row.danger { color: var(--nx-danger); border-color: var(--nx-danger-soft); background: var(--nx-danger-soft); }
    .confirm { background: var(--nx-danger-soft); border-radius: 14px; padding: 12px; }
    .confirm p { margin: 0 0 10px; font-size: 13.5px; }
  `,
})
export class LinkSheetComponent {
  readonly svc = inject(SmartLinksService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly link = input.required<SmartLink>();
  readonly closed = output<void>();
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);

  async flag(f: 'is_favorite' | 'is_important' | 'is_pinned'): Promise<void> {
    await this.run(() => this.svc.toggle(this.link(), f));
  }

  async quick(): Promise<void> {
    const on = this.link().quick_access_order === null;
    await this.run(() => this.svc.setQuickAccess(this.link(), on), on ? 'Added to My Quick Access on Home' : 'Removed from Home');
  }

  async move(categoryId: string): Promise<void> {
    await this.run(() => this.svc.update(this.link().id, { category_id: categoryId || null }), 'Category changed');
  }

  async share(): Promise<void> {
    if ((await this.svc.share(this.link())) === 'copied') await this.toast.show('Copied to share', 'success');
  }

  async copy(): Promise<void> {
    await navigator.clipboard.writeText(linkShareText(this.link()));
    await this.toast.show('Copied', 'success');
  }

  async remove(): Promise<void> {
    const ok = await this.run(() => this.svc.remove(this.link().id), 'Deleted');
    if (ok) this.closed.emit();
  }

  go(cmd: unknown[]): void {
    this.closed.emit();
    void this.router.navigate(cmd);
  }

  private async run(fn: () => Promise<unknown>, done?: string): Promise<boolean> {
    this.busy.set(true);
    try {
      await fn();
      if (done) await this.toast.show(done, 'success');
      return true;
    } catch (e) {
      await this.toast.error(e);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
