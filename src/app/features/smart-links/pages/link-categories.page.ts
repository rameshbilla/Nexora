import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { SmartLinkCategory, TileColor } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { SmartLinksService } from '../smart-links.service';

const COLORS: TileColor[] = ['blue', 'green', 'orange', 'red', 'violet', 'amber', 'teal'];
const CAT_ICONS = ['folder-outline', 'business-outline', 'wallet-outline', 'shield-checkmark-outline', 'library-outline', 'briefcase-outline', 'school-outline', 'airplane-outline', 'people-outline', 'person-outline', 'home-outline', 'car-outline', 'medkit-outline', 'heart-outline', 'ellipsis-horizontal-circle-outline'];

/** Smart Links categories: add, rename, recolour and remove (links are kept and moved, or keep the name). */
@Component({
  selector: 'nx-link-categories',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Categories" fallback="/links">
        <button class="nx-icon-btn" type="button" (click)="startNew()" aria-label="Add category"><ion-icon name="add"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        @if (editing(); as e) {
          <form class="nx-card nx-form" (submit)="$event.preventDefault(); saveEdit()">
            <div class="nx-field"><label for="cat-name">{{ e.id ? 'Rename category' : 'New category' }}</label>
              <input id="cat-name" maxlength="40" [value]="name()" (input)="name.set($any($event.target).value)" />
            </div>
            <div class="row" role="radiogroup" aria-label="Colour">
              @for (c of colors; track c) {
                <button type="button" role="radio" class="dot" [class.on]="color() === c" [attr.aria-checked]="color() === c" [attr.aria-label]="c" [style.background]="'var(--nx-tile-' + c + ')'" (click)="color.set(c)"></button>
              }
            </div>
            <div class="row" role="radiogroup" aria-label="Icon">
              @for (i of icons; track i) {
                <button type="button" role="radio" class="ico" [class.on]="icon() === i" [attr.aria-checked]="icon() === i" [attr.aria-label]="i" (click)="icon.set(i)"><ion-icon [name]="i"></ion-icon></button>
              }
            </div>
            <div class="nx-grid-2">
              <button class="nx-btn" type="submit" [disabled]="busy() || !name().trim()">Save</button>
              <button class="nx-btn outline" type="button" (click)="editing.set(null)">Cancel</button>
            </div>
          </form>
        }

        <div class="nx-list">
          @for (c of svc.categories(); track c.id) {
            <div class="cat">
              <div class="nx-row">
                <span [class]="'nx-tile ' + c.color" aria-hidden="true"><ion-icon [name]="c.icon"></ion-icon></span>
                <span class="body"><span class="title">{{ c.name }}</span><span class="sub">{{ svc.categoryCount(c.id) }} item{{ svc.categoryCount(c.id) === 1 ? '' : 's' }}</span></span>
                <button class="nx-icon-btn" type="button" (click)="startEdit(c)" [attr.aria-label]="'Edit ' + c.name"><ion-icon name="create-outline"></ion-icon></button>
                <button class="nx-icon-btn" type="button" (click)="askRemove(c)" [attr.aria-label]="'Remove ' + c.name"><ion-icon name="trash-outline"></ion-icon></button>
              </div>
              @if (removing()?.id === c.id) {
                <div class="nx-card warnbox" role="alertdialog" [attr.aria-label]="'Remove ' + c.name">
                  @if (svc.categoryCount(c.id)) {
                    <p>{{ svc.categoryCount(c.id) }} saved item{{ svc.categoryCount(c.id) === 1 ? ' is' : 's are' }} in "{{ c.name }}". They are never deleted. What should happen to them?</p>
                    <label class="opt"><input type="radio" name="how" [checked]="how() === 'move'" (change)="how.set('move')" /> Move them to
                      <select [value]="moveTo()" (change)="moveTo.set($any($event.target).value)" (focus)="how.set('move')">
                        <option value="">No category</option>
                        @for (o of others(); track o.id) { <option [value]="o.id">{{ o.name }}</option> }
                      </select></label>
                    <label class="opt"><input type="radio" name="how" [checked]="how() === 'keep'" (change)="how.set('keep')" /> Keep showing "{{ c.name }}" on them</label>
                  } @else {
                    <p>Remove "{{ c.name }}"? No saved items use it.</p>
                  }
                  <div class="nx-grid-2">
                    <button class="nx-btn danger sm" type="button" (click)="remove(c)" [disabled]="busy()">Remove</button>
                    <button class="nx-btn outline sm" type="button" (click)="removing.set(null)">Cancel</button>
                  </div>
                </div>
              }
            </div>
          } @empty {
            <nx-empty-state icon="pricetags-outline" title="No categories" text="Add one to group your saved items." />
          }
        </div>

        @if (svc.tags().length) {
          <div class="nx-section-head"><h2>Tags in use</h2></div>
          <div class="tags">
            @for (t of svc.tags(); track t.tag) { <a class="tag" routerLink="/links" [queryParams]="{ q: '#' + t.tag }">#{{ t.tag }} <small>{{ t.count }}</small></a> }
          </div>
          <p class="nx-muted small">Tap a tag to see its items. Add or remove tags when editing an item.</p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .row { display: flex; flex-wrap: wrap; gap: 8px; }
    .dot { width: 30px; height: 30px; border-radius: 50%; border: 3px solid transparent; cursor: pointer; }
    .dot.on { border-color: var(--nx-ink); }
    .ico { width: 38px; height: 38px; border-radius: 12px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); display: grid; place-items: center; font-size: 18px; cursor: pointer; }
    .ico.on { border-color: var(--nx-primary); color: var(--nx-primary); background: var(--nx-primary-soft); }
    .cat { display: flex; flex-direction: column; }
    .warnbox { margin: 0 0 8px; display: flex; flex-direction: column; gap: 10px; }
    .warnbox p { margin: 0; font-size: 13.5px; }
    .opt { display: flex; align-items: center; gap: 8px; font-size: 13.5px; flex-wrap: wrap; }
    .opt select { font: 14px var(--nx-font-body); padding: 6px 8px; border-radius: 10px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); }
    .tags { display: flex; flex-wrap: wrap; gap: 8px; }
    .tag { border: 1px solid var(--nx-line); border-radius: 999px; padding: 4px 10px; font-size: 12.5px; color: var(--nx-primary); text-decoration: none; }
    .tag small { color: var(--nx-muted); }
    .small { font-size: 12px; }
  `,
})
export class LinkCategoriesPage implements OnInit {
  readonly svc = inject(SmartLinksService);
  private readonly toast = inject(ToastService);
  readonly colors = COLORS;
  readonly icons = CAT_ICONS;

  readonly editing = signal<{ id: string | null } | null>(null);
  readonly name = signal('');
  readonly color = signal<TileColor>('blue');
  readonly icon = signal('folder-outline');
  readonly busy = signal(false);

  readonly removing = signal<SmartLinkCategory | null>(null);
  readonly how = signal<'move' | 'keep'>('move');
  readonly moveTo = signal('');
  readonly others = computed(() => this.svc.categories().filter((c) => c.id !== this.removing()?.id));

  ngOnInit(): void {
    void this.svc.load();
  }

  startNew(): void {
    this.name.set('');
    this.color.set('blue');
    this.icon.set('folder-outline');
    this.editing.set({ id: null });
  }

  startEdit(c: SmartLinkCategory): void {
    this.name.set(c.name);
    this.color.set(c.color);
    this.icon.set(c.icon);
    this.editing.set({ id: c.id });
  }

  async saveEdit(): Promise<void> {
    const e = this.editing();
    if (!e) return;
    this.busy.set(true);
    try {
      if (e.id) await this.svc.updateCategory(e.id, { name: this.name(), color: this.color(), icon: this.icon() });
      else await this.svc.addCategory(this.name(), this.icon(), this.color());
      this.editing.set(null);
      await this.toast.show('Category saved', 'success');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  askRemove(c: SmartLinkCategory): void {
    this.how.set('move');
    this.moveTo.set(this.svc.categories().find((x) => x.id !== c.id && x.name === 'Other')?.id ?? '');
    this.removing.set(c);
  }

  async remove(c: SmartLinkCategory): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.removeCategory(c.id, this.how() === 'keep' ? 'keep' : { moveTo: this.moveTo() || null });
      this.removing.set(null);
      await this.toast.show(`"${c.name}" removed. Your saved items are kept.`, 'success');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
