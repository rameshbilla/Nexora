import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { TileColor, TransactionCategory } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CATEGORY_COLORS, CATEGORY_ICONS, CategoriesService, CategoryDraft, CategoryKind } from './categories.service';
import { FinanceService } from './finance.service';

/**
 * Manage transaction categories: add your own (Family, Groceries…), rename / recolour / delete
 * them. Opened with `?txn=<id>` from a transaction, a new category is applied to it right away.
 */
@Component({
  selector: 'nx-categories',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Categories" [fallback]="txn() ? '/finance/transactions/' + txn() : '/tabs/finance'">
        <button class="nx-icon-btn" type="button" (click)="startNew()" aria-label="Add category"><ion-icon name="add"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        @if (svc.ideas().length && !editing()) {
          <section class="ideas" aria-label="Quick add">
            <h2>Quick add</h2>
            <div class="chips">
              @for (i of svc.ideas(); track i.name) {
                <button type="button" (click)="quickAdd(i)" [disabled]="busy()"><ion-icon [name]="i.icon"></ion-icon> {{ i.name }}</button>
              }
            </div>
          </section>
        }

        @if (editing(); as e) {
          <form class="nx-card nx-form" (submit)="$event.preventDefault(); save()" novalidate>
            <h2>{{ e === 'new' ? 'New category' : 'Edit category' }}</h2>
            <div class="nx-field"><label for="cat-name">Name</label>
              <input id="cat-name" [value]="name()" (input)="name.set($any($event.target).value)" maxlength="40" placeholder="Family, Groceries, Fuel…" autocomplete="off" />
              @if (tried() && problem(); as p) { <span class="err">{{ p }}</span> }</div>
            <div class="nx-segment" role="radiogroup" aria-label="Type">
              @for (k of kinds; track k.id) {
                <button type="button" role="radio" [class.active]="kind() === k.id" [attr.aria-checked]="kind() === k.id" (click)="kind.set(k.id)">{{ k.label }}</button>
              }
            </div>
            <div class="nx-field"><span class="lbl">Icon</span>
              <div class="icons" role="radiogroup" aria-label="Icon">
                @for (ic of icons; track ic) {
                  <button type="button" role="radio" [class.on]="icon() === ic" [attr.aria-checked]="icon() === ic" (click)="icon.set(ic)" [attr.aria-label]="ic"><ion-icon [name]="ic"></ion-icon></button>
                }
              </div></div>
            <div class="nx-field"><span class="lbl">Colour</span>
              <div class="colors" role="radiogroup" aria-label="Colour">
                @for (c of colors; track c) {
                  <button type="button" role="radio" [class]="'nx-tile ' + c" [class.on]="color() === c" [attr.aria-checked]="color() === c" (click)="color.set(c)" [attr.aria-label]="c"><ion-icon [name]="icon()"></ion-icon></button>
                }
              </div></div>
            <div class="nx-grid-2">
              <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : e === 'new' ? (txn() ? 'Add & use' : 'Add category') : 'Save' }}</button>
              <button class="nx-btn outline" type="button" (click)="editing.set(null)">Cancel</button>
            </div>
          </form>
        }

        <div class="nx-section-head"><h2>Your categories</h2></div>
        <div class="nx-list">
          @for (c of svc.mine(); track c.id) {
            <div class="nx-row">
              <span [class]="'nx-tile ' + c.color"><ion-icon [name]="c.icon"></ion-icon></span>
              <span class="body"><span class="title">{{ c.name }}</span><span class="sub">{{ kindLabel(c.kind) }} · {{ svc.usage(c.id) }} transaction{{ svc.usage(c.id) === 1 ? '' : 's' }}</span></span>
              <span class="acts">
                <button class="nx-icon-btn" type="button" (click)="startEdit(c)" [attr.aria-label]="'Edit ' + c.name"><ion-icon name="create-outline"></ion-icon></button>
                <button class="nx-icon-btn" type="button" [class.danger]="confirmId() === c.id" (click)="remove(c)" [attr.aria-label]="confirmId() === c.id ? 'Tap again to delete' : 'Delete ' + c.name"><ion-icon name="trash-outline"></ion-icon></button>
              </span>
            </div>
            @if (confirmId() === c.id) {
              <p class="confirm">Tap the bin again to delete "{{ c.name }}". Its {{ svc.usage(c.id) }} transaction(s) become Uncategorized and its budget is removed.</p>
            }
          } @empty {
            <p class="nx-muted empty">No categories of your own yet. Use Quick add above or the + button.</p>
          }
        </div>

        <div class="nx-section-head"><h2>Built-in</h2></div>
        <div class="nx-list">
          @for (c of svc.builtIn(); track c.id) {
            <div class="nx-row">
              <span [class]="'nx-tile ' + c.color"><ion-icon [name]="c.icon"></ion-icon></span>
              <span class="body"><span class="title">{{ c.name }}</span><span class="sub">{{ kindLabel(c.kind) }} · {{ svc.usage(c.id) }} transactions</span></span>
              <ion-icon name="lock-closed-outline" class="nx-muted" aria-label="Built-in"></ion-icon>
            </div>
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font: 600 15px var(--nx-font-display); margin: 0 0 10px; }
    .ideas { margin-bottom: 14px; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; }
    .chips button { display: inline-flex; gap: 6px; align-items: center; border: 1px dashed var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); border-radius: 999px; padding: 7px 12px; font: 500 13px var(--nx-font-body); cursor: pointer; }
    .err { color: var(--nx-danger); font-size: 12px; }
    .lbl { font-size: 13px; color: var(--nx-muted); }
    .icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(40px, 1fr)); gap: 6px; margin-top: 6px; }
    .icons button { height: 40px; border-radius: 10px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); font-size: 19px; display: grid; place-items: center; cursor: pointer; }
    .icons button.on { border-color: var(--nx-primary); color: var(--nx-primary); background: var(--nx-primary-soft); }
    .colors { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
    .colors button { border: 2px solid transparent; cursor: pointer; }
    .colors button.on { border-color: var(--nx-ink); }
    .acts { display: flex; gap: 2px; }
    .danger { color: var(--nx-danger); }
    .confirm { font-size: 12px; color: var(--nx-danger); margin: -4px 4px 8px; }
    .empty { font-size: 13px; padding: 4px 2px; }
    .nx-form { margin-bottom: 16px; }
  `,
})
export class CategoriesPage implements OnInit {
  readonly svc = inject(CategoriesService);
  private readonly finance = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  /** `?txn=<id>`: apply a newly added category to this transaction, then go back to it. */
  readonly txn = input<string | undefined>(undefined, { alias: 'txn' });
  /** `?new=1`: open the add form straight away. */
  readonly newQ = input<string | undefined>(undefined, { alias: 'new' });

  readonly kinds: Array<{ id: CategoryKind; label: string }> = [
    { id: 'expense', label: 'Expense' },
    { id: 'income', label: 'Income' },
    { id: 'transfer', label: 'Transfer' },
  ];
  readonly icons = CATEGORY_ICONS;
  readonly colors = CATEGORY_COLORS;

  readonly editing = signal<'new' | string | null>(null);
  readonly name = signal('');
  readonly kind = signal<CategoryKind>('expense');
  readonly icon = signal('people-outline');
  readonly color = signal<TileColor>('violet');
  readonly tried = signal(false);
  readonly busy = signal(false);
  readonly confirmId = signal<string | null>(null);
  readonly problem = computed(() => this.svc.nameProblem(this.name(), this.editing() === 'new' ? null : this.editing()));

  ngOnInit(): void {
    void this.svc.load();
    if (this.newQ() || this.txn()) this.startNew();
  }

  kindLabel(k: CategoryKind) {
    return k === 'income' ? 'Income' : k === 'transfer' ? 'Transfer' : 'Expense';
  }

  startNew(): void {
    this.fill({ name: '', kind: 'expense', icon: 'people-outline', color: 'violet' });
    this.editing.set('new');
  }

  startEdit(c: TransactionCategory): void {
    this.fill(c);
    this.editing.set(c.id);
  }

  private fill(d: CategoryDraft): void {
    this.name.set(d.name);
    this.kind.set(d.kind);
    this.icon.set(d.icon);
    this.color.set(d.color);
    this.tried.set(false);
  }

  quickAdd(i: CategoryDraft): Promise<void> {
    return this.create(i);
  }

  async save(): Promise<void> {
    this.tried.set(true);
    if (this.problem() || this.busy()) return;
    const d: CategoryDraft = { name: this.name(), kind: this.kind(), icon: this.icon(), color: this.color() };
    const id = this.editing();
    if (id === 'new') return this.create(d);
    this.busy.set(true);
    try {
      await this.svc.update(id!, d);
      this.editing.set(null);
      await this.toast.show('Category saved', 'success');
    } catch (e) {
      await this.toast.show(e instanceof Error ? e.message : 'Could not save.', 'error');
    } finally {
      this.busy.set(false);
    }
  }

  private async create(d: CategoryDraft): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const c = await this.svc.add(d);
      this.editing.set(null);
      const txn = this.txn();
      if (txn) {
        const r = await this.finance.setCategory(txn, c.id);
        await this.toast.show(r.others ? `${c.name} added and used here and on ${r.others} more from ${r.payee}` : `${c.name} added and used for this transaction`, 'success');
        await this.nav.navigateBack(`/finance/transactions/${txn}`);
      } else {
        await this.toast.show(`${c.name} added`, 'success');
      }
    } catch (e) {
      await this.toast.show(e instanceof Error ? e.message : 'Could not add.', 'error');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(c: TransactionCategory): Promise<void> {
    if (this.confirmId() !== c.id) return this.confirmId.set(c.id);
    this.confirmId.set(null);
    try {
      await this.svc.remove(c.id);
      await this.toast.show(`${c.name} deleted`, 'success');
    } catch (e) {
      await this.toast.show(e instanceof Error ? e.message : 'Could not delete.', 'error');
    }
  }
}
