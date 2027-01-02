import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { IonContent, IonIcon } from '@ionic/angular';
import { BillCategory, TileColor } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { FinSheetComponent } from '../../money/shared/fin-ui';
import { BillConfirmComponent, BillsScreen } from './bills-ui';

const ICONS = [
  'receipt-outline', 'flash-outline', 'water-outline', 'wifi', 'basket-outline', 'flame-outline', 'phone-portrait-outline', 'call-outline', 'tv-outline', 'construct-outline', 'school-outline', 'shield-checkmark-outline',
  'business-outline', 'home-outline', 'document-text-outline', 'cart-outline', 'car-outline', 'medkit-outline', 'fitness-outline', 'paw-outline', 'restaurant-outline', 'gift-outline', 'people-outline', 'heart-outline', 'globe-outline', 'bulb-outline',
];
const COLORS: TileColor[] = ['blue', 'teal', 'green', 'amber', 'orange', 'red', 'violet'];

@Component({
  selector: 'nx-bill-categories',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, SkeletonListComponent, FinSheetComponent, BillConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <nx-back-header title="Bill categories" fallback="/bills"><button class="nx-icon-btn" type="button" (click)="start(null)" aria-label="Add category"><ion-icon name="add"></ion-icon></button></nx-back-header>
      <main class="nx-page">
        @if (!ready() && !svc.categories().length) { <nx-skeleton-list [count]="8" /> }
        <div class="nx-list">
          @for (c of svc.categories(); track c.id) {
            <button class="nx-row" type="button" (click)="start(c)" [class.off]="!c.active">
              <span [class]="'nx-tile ' + c.color" aria-hidden="true"><ion-icon [name]="c.icon"></ion-icon></span>
              <span class="body"><span class="title">{{ c.name }}</span><span class="sub">{{ c.description || use(c) }}</span></span>
              @if (!c.active) { <span class="nx-pill warn">Inactive</span> }
              <ion-icon name="chevron-forward" class="nx-muted"></ion-icon>
            </button>
          }
        </div>
        <button class="nx-btn" type="button" (click)="start(null)"><ion-icon name="add"></ion-icon> Add category</button>
      </main>
      @if (sheet(); as s) {
        <nx-fin-sheet [title]="s.cat ? 'Edit category' : 'Add category'" (closed)="sheet.set(null)">
          <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
            <div class="nx-field"><label for="bc-name">Name</label><input id="bc-name" formControlName="name" maxlength="40" /></div>
            <div class="nx-field"><label for="bc-desc">Description (optional)</label><input id="bc-desc" formControlName="description" maxlength="120" /></div>
            <div class="nx-field"><label>Icon</label><div class="icons" role="radiogroup" aria-label="Icon">
              @for (i of icons; track i) { <button type="button" role="radio" [class.on]="icon() === i" [attr.aria-checked]="icon() === i" [attr.aria-label]="i.replace('-outline', '').replaceAll('-', ' ')" (click)="icon.set(i)"><span [class]="'nx-tile ' + color()"><ion-icon [name]="i"></ion-icon></span></button> }
            </div></div>
            <div class="nx-field"><label>Colour</label><div class="rowx" role="radiogroup" aria-label="Colour">
              @for (c of colors; track c) { <button type="button" role="radio" class="sw" [class.on]="color() === c" [attr.aria-checked]="color() === c" [attr.aria-label]="c" [style.background]="'var(--nx-tile-' + c + ')'" (click)="color.set(c)"></button> }
            </div></div>
            <label class="check"><input type="checkbox" formControlName="active" /> Active (offered when adding bills)</label>
            <button class="nx-btn" type="submit" [disabled]="busy() || !form.controls.name.value.trim()">{{ busy() ? 'Saving…' : 'Save' }}</button>
            @if (s.cat && !s.cat.slug) { <button class="nx-btn danger" type="button" (click)="deleting.set(s.cat); sheet.set(null)">Delete category</button> }
          </form>
        </nx-fin-sheet>
      }
      @if (deleting(); as c) { <nx-bill-confirm [title]="'Delete ' + c.name + '?'" [text]="svc.categoryUse(c.id) ? 'Its bills are kept and move to Other Bills.' : 'No bills use it.'" [busy]="busy()" (confirmed)="remove(c)" (closed)="deleting.set(null)" /> }
    </ion-content>
  `,
  styles: `
    .off { opacity: .65; }
    .icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 4px; max-height: 176px; overflow-y: auto; }
    .icons button { border: 2px solid transparent; border-radius: 16px; background: none; padding: 2px; display: grid; place-items: center; cursor: pointer; }
    .icons .on { border-color: var(--nx-primary); }
    .sw { width: 36px; height: 36px; border-radius: 50%; border: 3px solid var(--nx-surface); cursor: pointer; }
    .sw.on { box-shadow: 0 0 0 2px var(--nx-primary); }
  `,
})
export class BillCategoriesPage extends BillsScreen implements OnInit {
  readonly icons = ICONS;
  readonly colors = COLORS;
  readonly icon = signal(ICONS[0]);
  readonly color = signal<TileColor>('blue');
  readonly sheet = signal<{ cat: BillCategory | null } | null>(null);
  readonly deleting = signal<BillCategory | null>(null);
  readonly form = inject(NonNullableFormBuilder).group({ name: '', description: '', active: true });

  ngOnInit(): void {
    void this.open();
  }
  use(c: BillCategory): string {
    const n = this.svc.categoryUse(c.id);
    return n ? `${n} in use` : c.slug ? 'Built in' : 'Yours';
  }
  start(c: BillCategory | null): void {
    this.form.reset({ name: c?.name ?? '', description: c?.description ?? '', active: c?.active ?? true });
    this.icon.set(c?.icon ?? ICONS[0]);
    this.color.set(c?.color ?? 'blue');
    this.sheet.set({ cat: c });
  }
  async save(): Promise<void> {
    const row = { ...this.form.getRawValue(), icon: this.icon(), color: this.color() };
    if (await this.act(() => this.svc.saveCategory(this.sheet()!.cat?.id ?? null, row), 'Category saved')) this.sheet.set(null);
  }
  async remove(c: BillCategory): Promise<void> {
    await this.act(() => this.svc.removeCategory(c), 'Category deleted');
    this.deleting.set(null);
  }
}
