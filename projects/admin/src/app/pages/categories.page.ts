import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CategoryDomain, DefaultCategory } from '../core/models';
import { Session } from '../core/session';
import { errorText, Toasts } from '../core/ui';

const DOMAINS: { key: CategoryDomain; label: string }[] = [
  { key: 'income', label: 'Income' }, { key: 'expense', label: 'Expenses' }, { key: 'chit', label: 'Chit funds' }, { key: 'lending', label: 'Lending' },
  { key: 'borrowing', label: 'Borrowing' }, { key: 'bank_account', label: 'Bank accounts' }, { key: 'calendar_event', label: 'Calendar events' },
];
const COLORS = ['violet', 'blue', 'teal', 'green', 'amber', 'orange', 'red'];

/**
 * Default categories offered to every user. Categories users created themselves are separate and
 * never changed. There is no delete: deactivating hides a default from new choices while every
 * record already using it keeps it.
 */
@Component({
  selector: 'ax-categories',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Default categories</h1><p>The starting categories every user sees. Users' own categories are never changed.</p></div></div>
      <div class="tabs" role="tablist">
        @for (d of domains; track d.key) { <button type="button" role="tab" [class.active]="domain() === d.key" [attr.aria-selected]="domain() === d.key" (click)="domain.set(d.key)">{{ d.label }}</button> }
      </div>
      @if (domain() === 'income' || domain() === 'expense') { <p class="notice">Income and expense defaults appear in the app right away. Renaming one renames it for every user who uses it.</p> }
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Name</th><th>Icon</th><th>Color</th><th>Order</th><th>Status</th><th></th></tr></thead>
        <tbody>
          @for (c of shown(); track c.id) {
            @if (editing() === c.id) {
              <tr>
                <td><input [(ngModel)]="draft.name" maxlength="60" aria-label="Name" /></td>
                <td><input [(ngModel)]="draft.icon" maxlength="60" aria-label="Icon" /></td>
                <td><select [(ngModel)]="draft.color" aria-label="Color">@for (k of colors; track k) { <option [value]="k">{{ k }}</option> }</select></td>
                <td><input type="number" [(ngModel)]="draft.sort_order" min="0" max="10000" style="width:80px" aria-label="Order" /></td>
                <td></td>
                <td class="acts"><button type="button" class="btn sm" (click)="save(c)">Save</button><button type="button" class="link" (click)="editing.set(null)">Cancel</button></td>
              </tr>
            } @else {
              <tr [class.off]="!c.active">
                <td><span class="swatch" [style.background]="'var(--nx-tile-' + c.color + ')'"></span>{{ c.name }}<span class="cell-sub mono">{{ c.key }}</span></td>
                <td class="mono">{{ c.icon }}</td><td>{{ c.color }}</td><td>{{ c.sort_order }}</td>
                <td>{{ c.active ? 'Active' : 'Inactive' }}</td>
                <td class="acts"><button type="button" class="btn ghost sm" (click)="start(c)">Edit</button>
                  <button type="button" class="link" [class.danger]="c.active" (click)="toggle(c)">{{ c.active ? 'Deactivate' : 'Reactivate' }}</button></td>
              </tr>
            }
          } @empty { <tr><td colspan="6" class="empty">No defaults yet.</td></tr> }
        </tbody>
      </table></div>

      <form class="card" style="margin-top:16px" (ngSubmit)="create()">
        <h2>Add a default {{ domainLabel().toLowerCase() }} category</h2>
        <div class="toolbar">
          <input name="n" [(ngModel)]="fresh.name" placeholder="Name" maxlength="60" aria-label="Name" required />
          <input name="i" [(ngModel)]="fresh.icon" placeholder="Icon, e.g. cart-outline" maxlength="60" aria-label="Icon" />
          <select name="c" [(ngModel)]="fresh.color" aria-label="Color">@for (k of colors; track k) { <option [value]="k">{{ k }}</option> }</select>
          <button class="btn" type="submit" [disabled]="!fresh.name.trim()">Add</button>
        </div>
      </form>
    </div>
  `,
  styles: `
    .acts { white-space: nowrap; display: flex; gap: 8px; align-items: center; }
    tr.off td { color: var(--nx-muted); }
    .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 8px; vertical-align: middle; }
  `,
})
export class CategoriesPage implements OnInit {
  private readonly session = inject(Session);
  private readonly toasts = inject(Toasts);
  protected readonly domains = DOMAINS;
  protected readonly colors = COLORS;
  protected readonly all = signal<DefaultCategory[]>([]);
  protected readonly domain = signal<CategoryDomain>('expense');
  protected readonly editing = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly shown = computed(() => this.all().filter((c) => c.domain === this.domain()).sort((a, b) => a.sort_order - b.sort_order));
  protected readonly domainLabel = computed(() => DOMAINS.find((d) => d.key === this.domain())!.label);
  protected draft = { name: '', icon: '', color: 'violet', sort_order: 100 };
  protected fresh = { name: '', icon: 'pricetag-outline', color: 'violet' };

  ngOnInit(): void {
    void this.load();
  }

  protected start(c: DefaultCategory): void {
    this.draft = { name: c.name, icon: c.icon, color: c.color, sort_order: c.sort_order };
    this.editing.set(c.id);
  }

  protected async save(c: DefaultCategory): Promise<void> {
    await this.update(c, { name: this.draft.name.trim(), icon: this.draft.icon.trim(), color: this.draft.color, sort_order: Number(this.draft.sort_order) });
  }

  protected async toggle(c: DefaultCategory): Promise<void> {
    await this.update(c, { active: !c.active });
  }

  private async update(c: DefaultCategory, patch: Record<string, unknown>): Promise<void> {
    try {
      await this.session.call('categories.update', { id: c.id, patch });
      this.editing.set(null);
      this.toasts.show('Category saved.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  protected async create(): Promise<void> {
    try {
      const max = Math.max(0, ...this.shown().map((c) => c.sort_order));
      await this.session.call('categories.create', { domain: this.domain(), name: this.fresh.name.trim(), icon: this.fresh.icon.trim() || 'pricetag-outline', color: this.fresh.color, sort_order: max + 10 });
      this.fresh = { name: '', icon: 'pricetag-outline', color: 'violet' };
      this.toasts.show('Category added.');
      await this.load();
    } catch (e) {
      this.toasts.error(e);
    }
  }

  private async load(): Promise<void> {
    try {
      this.all.set(await this.session.call<DefaultCategory[]>('categories.list'));
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
