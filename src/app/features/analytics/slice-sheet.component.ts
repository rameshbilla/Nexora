import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { Slice, SliceItem, sliceItems } from '../../shared/domain/analytics';
import { toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from '../finance/finance.service';
import { FinSheetComponent } from '../money/shared/fin-ui';

const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const TIME = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

/**
 * The transactions behind one Analytics category: change a category right here, open a
 * transaction to edit or delete it, or edit a cash expense in place.
 */
@Component({
  selector: 'nx-slice-sheet',
  imports: [IonIcon, FinSheetComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nx-fin-sheet [title]="slice().name + ' · ' + monthLabel()" (closed)="closed.emit()">
      <div class="sum" [style.--c]="slice().color">
        <span class="ic"><ion-icon [name]="slice().icon"></ion-icon></span>
        <span class="tx"><b>{{ total() | inr }}</b><small>{{ items().length }} transaction{{ items().length === 1 ? '' : 's' }} · {{ direction() === 'credit' ? 'received' : 'spent' }}</small></span>
      </div>
      <p class="hint">Change a category here, or tap a transaction to edit or delete it.</p>

      <ul class="list" aria-label="Transactions">
        @for (it of items(); track it.id) {
          <li [class.open]="editing() === it.id">
            <div class="row">
              <button type="button" class="main" (click)="open(it)" [attr.aria-label]="'Edit ' + it.title">
                <span class="dt"><b>{{ day(it.at) }}</b><small>{{ it.source === 'expense' ? 'Cash' : time(it.at) }}</small></span>
                <span class="body"><span class="t">{{ it.title }}</span>
                  <span class="s">{{ it.source === 'expense' ? 'Cash expense' : 'Transaction' }} <ion-icon name="create-outline" aria-hidden="true"></ion-icon></span></span>
                <b class="amt" [class.nx-in]="direction() === 'credit'" [class.nx-out]="direction() === 'debit'">{{ direction() === 'credit' ? '+' : '−' }}{{ it.amount | inr }}</b>
              </button>
              <label class="cat"><span class="vh">Category for {{ it.title }}</span>
                <select [value]="it.categoryId ?? ''" [disabled]="busy() === it.id" (change)="setCategory(it, $any($event.target).value)">
                  <option value="" [selected]="!it.categoryId">Uncategorized</option>
                  @for (c of cats(); track c.id) { <option [value]="c.id" [selected]="c.id === it.categoryId">{{ c.name }}</option> }
                </select>
              </label>
            </div>
            @if (editing() === it.id) {
              <form class="edit" (submit)="$event.preventDefault(); saveExpense(it)">
                <div class="grid">
                  <label>Amount (₹)<input inputmode="decimal" [value]="draft().amount" (input)="patchDraft('amount', $any($event.target).value)" /></label>
                  <label>Date<input type="date" [max]="today" [value]="draft().date" (input)="patchDraft('date', $any($event.target).value)" /></label>
                </div>
                <label>Note<input maxlength="200" [value]="draft().note" (input)="patchDraft('note', $any($event.target).value)" placeholder="e.g. Vegetables" /></label>
                <div class="acts">
                  @if (sure()) {
                    <button class="nx-btn danger sm" type="button" (click)="removeExpense(it)" [disabled]="busy() === it.id">Yes, delete</button>
                  } @else {
                    <button class="nx-btn outline sm" type="button" (click)="sure.set(true)">Delete</button>
                  }
                  <span class="sp"></span>
                  <button class="nx-btn ghost sm" type="button" (click)="editing.set(null)">Cancel</button>
                  <button class="nx-btn sm" type="submit" [disabled]="busy() === it.id">{{ busy() === it.id ? 'Saving…' : 'Save' }}</button>
                </div>
              </form>
            }
          </li>
        } @empty {
          <li class="none">No transactions left in this category for {{ monthLabel() }}.</li>
        }
      </ul>
    </nx-fin-sheet>
  `,
  styles: `
    .sum { display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 16px; background: color-mix(in srgb, var(--c) 12%, var(--nx-surface)); }
    .ic { flex: none; width: 42px; height: 42px; border-radius: 13px; display: grid; place-items: center; color: #fff; background: var(--c); font-size: 20px; }
    .tx { display: flex; flex-direction: column; gap: 2px; }
    .tx b { font: 700 20px var(--nx-font-display); }
    .tx small, .hint { color: var(--nx-muted); font-size: 12px; }
    .hint { margin: -4px 0 0; }
    .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .list > li { border: 1px solid var(--nx-line); border-radius: 14px; padding: 8px 10px; animation: nx-rise .3s both; }
    .list > li.open { border-color: var(--nx-primary); }
    .row { display: flex; flex-direction: column; gap: 6px; }
    .main { display: flex; align-items: center; gap: 10px; border: 0; background: none; padding: 0; text-align: left; color: var(--nx-ink); font: inherit; width: 100%; }
    .dt { flex: none; width: 46px; display: flex; flex-direction: column; align-items: center; border-radius: 10px; background: var(--nx-surface-2); padding: 4px 0; }
    .dt b { font-size: 12.5px; } .dt small { font-size: 10px; color: var(--nx-muted); }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .t { font-weight: 600; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .s { font-size: 11.5px; color: var(--nx-muted); display: inline-flex; align-items: center; gap: 4px; }
    .amt { font-size: 14px; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .cat select { width: 100%; border: 1px solid var(--nx-line); border-radius: 10px; padding: 6px 8px; background: var(--nx-surface); color: var(--nx-ink); font: 500 12.5px var(--nx-font-body); }
    .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    .edit { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
    .edit label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--nx-muted); }
    .edit input { border: 1px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; background: var(--nx-surface); color: var(--nx-ink); font: 500 14px var(--nx-font-body); min-width: 0; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .acts { display: flex; gap: 8px; align-items: center; }
    .sp { flex: 1; }
    .none { text-align: center; color: var(--nx-muted); font-size: 13px; border-style: dashed !important; padding: 18px !important; }
  `,
})
export class SliceSheetComponent {
  private readonly store = inject(DataStore);
  private readonly finance = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly slice = input.required<Slice>();
  readonly month = input.required<Date>();
  readonly monthLabel = input.required<string>();
  readonly direction = input<'debit' | 'credit'>('debit');
  /** Keys of the other slices on screen (needed for "Others"). */
  readonly shownKeys = input<readonly string[]>([]);
  readonly closed = output<void>();

  readonly today = toIsoDate(new Date());
  readonly busy = signal<string | null>(null);
  readonly editing = signal<string | null>(null);
  /** Second tap on Delete. */
  readonly sure = signal(false);
  readonly draft = signal({ amount: '', date: '', note: '' });

  readonly items = computed(() =>
    sliceItems(this.month(), this.direction(), this.slice().key, this.finance.transactions(), this.store.expenses.items(), this.finance.categories(), this.shownKeys()),
  );
  readonly total = computed(() => this.items().reduce((s, x) => s + x.amount, 0));
  readonly cats = computed(() => {
    const kind = this.direction() === 'credit' ? 'income' : 'expense';
    return this.finance
      .categories()
      .filter((c) => c.kind === kind)
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  day(iso: string): string {
    return DAY.format(new Date(iso));
  }
  time(iso: string): string {
    return TIME.format(new Date(iso));
  }

  /** A transaction opens its full screen (edit, delete, swipe through this list); a cash expense opens in place. */
  open(it: SliceItem): void {
    if (it.source === 'txn') {
      this.finance.setNav(this.items().filter((x) => x.source === 'txn').map((x) => x.id), this.slice().name);
      void this.router.navigate(['/finance/transactions', it.id]);
      return;
    }
    if (this.editing() === it.id) {
      this.editing.set(null);
      return;
    }
    const e = this.store.expenses.items().find((x) => x.id === it.id);
    this.draft.set({ amount: String(it.amount / 100), date: e?.spent_on ?? this.today, note: e?.note ?? '' });
    this.sure.set(false);
    this.editing.set(it.id);
  }

  patchDraft(k: 'amount' | 'date' | 'note', v: string): void {
    this.draft.update((d) => ({ ...d, [k]: v }));
  }

  async setCategory(it: SliceItem, v: string): Promise<void> {
    const id = v || null;
    if (id === it.categoryId) return;
    const name = id ? (this.finance.categories().find((c) => c.id === id)?.name ?? 'category') : 'Uncategorized';
    await this.run(it.id, async () => {
      if (it.source === 'txn') {
        const r = await this.finance.setCategory(it.id, id);
        return id && r.payee ? `Moved to ${name}. Future ${r.payee} payments will be ${name} too${r.others ? `; ${r.others} more updated` : ''}.` : `Moved to ${name}`;
      }
      await this.store.expenses.patch(it.id, { category_id: id });
      return `Moved to ${name}`;
    });
  }

  async saveExpense(it: SliceItem): Promise<void> {
    const d = this.draft();
    const amount = parseRupees(d.amount);
    if (!amount || amount <= 0) return void this.toast.show('Enter an amount above ₹0', 'error');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || d.date > this.today) return void this.toast.show('Pick a date up to today', 'error');
    await this.run(it.id, async () => {
      await this.store.expenses.patch(it.id, { amount, spent_on: d.date, note: d.note.trim().slice(0, 200) });
      this.editing.set(null);
      return 'Expense updated';
    });
  }

  async removeExpense(it: SliceItem): Promise<void> {
    await this.run(it.id, async () => {
      await this.store.expenses.remove(it.id);
      this.editing.set(null);
      return 'Deleted';
    });
  }

  private async run(id: string, fn: () => Promise<string>): Promise<void> {
    this.busy.set(id);
    try {
      await this.toast.show(await fn(), 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(null);
    }
  }
}
