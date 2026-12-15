import { ThumbComponent, ThumbSource } from '../../../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { isExpenseFullyPaid } from '../../../../shared/domain/trip/balances';
import { TRIP_CATEGORIES, TripCategory, TripExpense } from '../../../../shared/models/trips';
import { EmptyStateComponent } from '../../../../shared/ui/empty-state.component';
import { TripStore } from '../../state/trip.store';
import { category, dayLabel } from '../../ui/format';

type PaidFilter = 'all' | 'paid' | 'unpaid';

@Component({
  selector: 'nx-trip-expenses',
  imports: [ThumbComponent, IonIcon, RouterLink, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="nx-field search"><input type="search" placeholder="Search title, notes, place or reference" [value]="term()" (input)="term.set($any($event.target).value)" aria-label="Search expenses" /></div>
    <div class="row-filters">
      <select (change)="cat.set($any($event.target).value || null)" aria-label="Category">
        <option value="">All categories</option>
        @for (c of categories; track c.value) { <option [value]="c.value">{{ c.label }}</option> }
      </select>
      <select (change)="member.set($any($event.target).value || null)" aria-label="Member">
        <option value="">Everyone</option>
        @for (m of s.members(); track m.id) { <option [value]="m.id">{{ s.name(m.id) }}</option> }
      </select>
      <select (change)="paid.set($any($event.target).value)" aria-label="Payment status">
        <option value="all">Paid & unpaid</option><option value="paid">Paid</option><option value="unpaid">Not yet paid</option>
      </select>
    </div>
    @if (narrowed()) {
      <p class="sum nx-muted">{{ list().length }} expense{{ list().length === 1 ? '' : 's' }} · {{ s.money(total()) }}</p>
    }

    @for (g of groups(); track g.day) {
      <h3 class="day"><span>{{ g.label }}</span><span>{{ s.money(g.total) }}</span></h3>
      <div class="nx-list">
        @for (e of g.items; track e.id) {
          <a class="nx-row" [routerLink]="['/trips', s.tripId(), 'expenses', e.id]">
            <nx-thumb [src]="receiptPhoto(e.id)"><span [class]="'nx-tile ' + cat_(e.category).color"><ion-icon [name]="cat_(e.category).icon"></ion-icon></span></nx-thumb>
            <span class="body">
              <span class="title">{{ e.title }}</span>
              <span class="sub">{{ paidBy(e) }} · {{ e.splits.length === s.activeMembers().length ? 'everyone' : e.splits.length + ' people' }}
                @if (!paidOk(e)) { <span class="nx-pill warn">Not paid</span> }
                @if (s.isPending(e.id)) { <span class="nx-pill info">Waiting to sync</span> }
              </span>
            </span>
            <span class="trail">
              <b class="nx-amount">{{ s.money(e.amount_base) }}</b>
              @if (e.currency !== s.currency()) { <small class="nx-muted">{{ s.money(e.amount, e.currency) }}</small> }
              @if (myShare(e); as m) { <small class="nx-muted">you {{ s.money(m) }}</small> }
            </span>
          </a>
        }
      </div>
    } @empty {
      <nx-empty-state icon="receipt-outline" [title]="narrowed() ? 'No matching expenses' : 'No expenses yet'" [text]="narrowed() ? 'Try a different search or filter.' : 'Tap + to add the first expense.'" />
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 10px; padding-bottom: 80px; }
    .row-filters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
    .row-filters select { min-width: 0; border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 8px; background: var(--nx-surface); color: var(--nx-ink); font: 13px var(--nx-font-body); }
    .sum { margin: 0; font-size: 12.5px; }
    .day { display: flex; justify-content: space-between; font: 600 13px var(--nx-font-body); color: var(--nx-muted); margin: 8px 2px 0; }
    .trail { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; }
    .trail small { font-size: 11px; }
    .sub .nx-pill { margin-left: 4px; padding: 1px 7px; font-size: 10.5px; }
  `,
})
export class ExpensesTabComponent {
  readonly s = inject(TripStore);

  /** The expense's first receipt photo (earliest added), shown instead of the category icon. */
  receiptPhoto(expenseId: string): ThumbSource | null {
    const r = this.s
      .receipts()
      .filter((x) => x.expense_id === expenseId && x.mime_type.startsWith('image/'))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
    return r ? { bucket: 'trip-receipts', path: r.storage_path, mime: r.mime_type, key: r.id } : null;
  }
  readonly categories = TRIP_CATEGORIES;
  readonly term = signal('');
  readonly cat = signal<TripCategory | null>(null);
  readonly member = signal<string | null>(null);
  readonly paid = signal<PaidFilter>('all');

  readonly narrowed = computed(() => !!this.term().trim() || !!this.cat() || !!this.member() || this.paid() !== 'all');

  readonly list = computed(() => {
    const t = this.term().trim().toLowerCase();
    return this.s
      .liveExpenses()
      .filter((e) => !this.cat() || e.category === this.cat())
      .filter((e) => !this.member() || e.payers.some((p) => p.member_id === this.member()) || e.splits.some((x) => x.member_id === this.member()))
      .filter((e) => this.paid() === 'all' || (this.paid() === 'paid') === isExpenseFullyPaid(e))
      .filter((e) => !t || `${e.title} ${e.notes} ${e.location ?? ''} ${e.reference ?? ''}`.toLowerCase().includes(t))
      .sort((a, b) => b.spent_at.localeCompare(a.spent_at));
  });

  readonly total = computed(() => this.list().reduce((s, e) => s + e.amount_base, 0));

  readonly groups = computed(() => {
    const out: { day: string; label: string; total: number; items: TripExpense[] }[] = [];
    for (const e of this.list()) {
      const d = new Date(e.spent_at);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      let g = out.find((x) => x.day === key);
      if (!g) out.push((g = { day: key, label: dayLabel(e.spent_at), total: 0, items: [] }));
      g.items.push(e);
      g.total += e.amount_base;
    }
    return out;
  });

  cat_(c: TripCategory) {
    return category(c);
  }

  paidOk(e: TripExpense) {
    return isExpenseFullyPaid(e);
  }

  paidBy(e: TripExpense) {
    return e.payers.length === 1 ? `${this.s.name(e.payers[0].member_id)} paid` : `${e.payers.length} people paid`;
  }

  myShare(e: TripExpense) {
    const me = this.s.me()?.id;
    return e.splits.find((x) => x.member_id === me)?.share_base ?? 0;
  }
}
