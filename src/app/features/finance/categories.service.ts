import { computed, inject, Injectable } from '@angular/core';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { TileColor, TransactionCategory } from '../../shared/models/domain';

export type CategoryKind = TransactionCategory['kind'];

export interface CategoryDraft {
  name: string;
  kind: CategoryKind;
  icon: string;
  color: TileColor;
}

/** Ready-made ideas shown as one-tap chips (only those the user does not have yet). */
export const CATEGORY_IDEAS: CategoryDraft[] = [
  { name: 'Family', kind: 'expense', icon: 'people-outline', color: 'violet' },
  { name: 'Groceries', kind: 'expense', icon: 'cart-outline', color: 'green' },
  { name: 'Fuel', kind: 'expense', icon: 'car-outline', color: 'orange' },
  { name: 'Kids', kind: 'expense', icon: 'happy-outline', color: 'amber' },
  { name: 'Gifts', kind: 'expense', icon: 'gift-outline', color: 'red' },
  { name: 'Donations & Temple', kind: 'expense', icon: 'heart-outline', color: 'orange' },
  { name: 'Personal care', kind: 'expense', icon: 'cut-outline', color: 'teal' },
  { name: 'Household help', kind: 'expense', icon: 'home-outline', color: 'blue' },
  { name: 'From family', kind: 'income', icon: 'people-outline', color: 'green' },
  { name: 'Interest', kind: 'income', icon: 'trending-up-outline', color: 'green' },
];

export const CATEGORY_ICONS = [
  'people-outline', 'cart-outline', 'car-outline', 'happy-outline', 'gift-outline', 'heart-outline', 'cut-outline', 'home-outline',
  'restaurant-outline', 'medkit-outline', 'school-outline', 'airplane-outline', 'paw-outline', 'shirt-outline', 'game-controller-outline',
  'construct-outline', 'phone-portrait-outline', 'cash-outline', 'trending-up-outline', 'pricetag-outline',
];
export const CATEGORY_COLORS: TileColor[] = ['violet', 'blue', 'teal', 'green', 'amber', 'orange', 'red'];

/**
 * Transaction categories. Built-in ones (user_id null) are shared and read-only; the user's
 * own are created, renamed and deleted here. Deleting one leaves its transactions
 * uncategorised (database: on delete set null) and removes its budget.
 */
@Injectable({ providedIn: 'root' })
export class CategoriesService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);

  readonly all = this.store.categories.items;
  readonly mine = computed(() => this.all().filter((c) => c.user_id !== null));
  readonly builtIn = computed(() => this.all().filter((c) => c.user_id === null));
  readonly ideas = computed(() => {
    const have = new Set(this.all().map((c) => c.name.trim().toLowerCase()));
    return CATEGORY_IDEAS.filter((i) => !have.has(i.name.toLowerCase()));
  });

  load(force = false) {
    return Promise.all([this.store.categories.load(force), this.store.transactions.load(force)]);
  }

  /** Error text for a name, or null when it can be used. */
  nameProblem(name: string, exceptId: string | null = null): string | null {
    const n = name.trim();
    if (!n) return 'Enter a name.';
    if (n.length > 40) return 'Use 40 characters or fewer.';
    if (this.all().some((c) => c.id !== exceptId && c.name.trim().toLowerCase() === n.toLowerCase())) return 'A category with this name already exists.';
    return null;
  }

  async add(d: CategoryDraft): Promise<TransactionCategory> {
    const problem = this.nameProblem(d.name);
    if (problem) throw new Error(problem);
    const row = await this.gateway.insertRow<TransactionCategory>('transaction_categories', { name: d.name.trim(), kind: d.kind, icon: d.icon, color: d.color });
    await this.store.categories.load(true);
    return row;
  }

  async update(id: string, d: CategoryDraft): Promise<void> {
    const problem = this.nameProblem(d.name, id);
    if (problem) throw new Error(problem);
    await this.gateway.updateRow('transaction_categories', id, { name: d.name.trim(), kind: d.kind, icon: d.icon, color: d.color });
    await this.store.categories.load(true);
  }

  /** How many transactions use a category (shown before deleting). */
  usage(id: string): number {
    return this.store.transactions.items().filter((t) => t.category_id === id && !t.deleted_at).length;
  }

  async remove(id: string): Promise<void> {
    await this.gateway.deleteRow('transaction_categories', id);
    await Promise.all([this.store.categories.load(true), this.store.transactions.load(true), this.store.budgets.load(true).catch(() => undefined)]);
  }
}
