import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent } from '@ionic/angular';
import { RouterLink } from '@angular/router';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { startOfMonth, toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { Budget } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { goalProgress } from '../../shared/domain/wealth';
import { BudgetAlertService } from './budget-alert.service';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-budgets',
  imports: [IonContent, RouterLink, ReactiveFormsModule, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Budgets & goals" fallback="/tabs/finance" />
      <main class="nx-page">
        <div class="nx-section-head"><h2>Monthly budgets</h2><button class="link" type="button" (click)="startAdd()">+ Add</button></div>
        @if (addingBudget()) {
          <form class="nx-card nx-form" [formGroup]="budgetForm" (ngSubmit)="saveBudget()" novalidate>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="bg-cat">Category</label>
                <select id="bg-cat" formControlName="category"><option value="">All spending</option>
                  @for (c of expenseCats(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></div>
              <div class="nx-field"><label for="bg-limit">Limit per month (₹)</label><input id="bg-limit" formControlName="limit" inputmode="decimal" />
                @if (err(budgetForm.controls.limit, 'Limit'); as m) { <span class="err">{{ m }}</span> }</div>
            </div>
            <div class="nx-field"><label for="bg-alert">Warn me at</label>
              <select id="bg-alert" formControlName="alert">
                @for (p of alertOptions; track p) { <option [value]="p">{{ p }}% of the limit</option> }
              </select></div>
            <p class="nx-muted small">Repeats every month. You get a notification at this point and again if you go over.</p>
            <div class="nx-grid-2">
              <button class="nx-btn" type="submit">{{ editing() ? 'Save changes' : 'Save budget' }}</button>
              <button class="nx-btn outline" type="button" (click)="cancel()">Cancel</button>
            </div>
          </form>
        }
        <div class="nx-list">
          @for (b of budgets(); track b.budget.id) {
            <div class="nx-card budget">
              <div class="top"><b>{{ b.name }}</b><span class="nx-muted">{{ b.spent | inr }} of {{ b.limit | inr }}</span></div>
              <div class="track" role="progressbar" [attr.aria-valuenow]="b.pct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="b.name + ' budget ' + b.pct + '% used'">
                <span [style.width.%]="b.pct > 100 ? 100 : b.pct" [class.warn]="b.level === 'warn'" [class.over]="b.level === 'over'"></span>
              </div>
              <div class="foot">
                @if (b.level === 'over') {
                  <span class="nx-pill bad">Over by {{ -b.left | inr }}</span>
                } @else {
                  @if (b.level === 'warn') { <span class="nx-pill warn">{{ b.pct }}% used</span> }
                  <span class="nx-muted small">{{ b.left | inr }} left · about {{ b.perDayLeft | inr }}/day</span>
                }
                <span class="acts">
                  <button class="link" type="button" (click)="edit(b.budget)" [attr.aria-label]="'Edit ' + b.name + ' budget'">Edit</button>
                  <button class="link danger" type="button" (click)="remove(b.budget, b.name)" [attr.aria-label]="'Delete ' + b.name + ' budget'">Delete</button>
                </span>
              </div>
            </div>
          } @empty {
            <nx-empty-state icon="pie-chart-outline" title="No budgets yet" text="Set a monthly limit for a category or for all spending. Nexora warns you at 80% and when you go over." />
          }
        </div>

        <div class="nx-section-head"><h2>Savings goals</h2><span><a class="link" routerLink="/goals">Open Goals</a> · <button class="link" type="button" (click)="startGoal()">+ Add</button></span></div>
        @if (addingGoal()) {
          <form class="nx-card nx-form" [formGroup]="goalForm" (ngSubmit)="saveGoal()" novalidate>
            <div class="nx-field"><label for="gl-name">Goal</label><input id="gl-name" formControlName="name" placeholder="Emergency fund" /></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="gl-target">Target (₹)</label><input id="gl-target" formControlName="target" inputmode="decimal" />
                @if (err(goalForm.controls.target, 'Target'); as m) { <span class="err">{{ m }}</span> }</div>
              <div class="nx-field"><label for="gl-date">By</label><input id="gl-date" type="date" formControlName="date" /></div>
            </div>
            <div class="nx-grid-2">
              <button class="nx-btn" type="submit">{{ editingGoal() ? 'Save changes' : 'Save goal' }}</button>
              <button class="nx-btn outline" type="button" (click)="addingGoal.set(false)">Cancel</button>
            </div>
          </form>
        }
        <div class="nx-list">
          @for (p of goals(); track p.goal.id) {
            <div class="nx-card budget">
              <div class="top"><b>{{ p.goal.name }}</b><span class="nx-muted">{{ p.goal.saved_amount | inr }} of {{ p.goal.target_amount | inr }}</span></div>
              <div class="track"><span class="goal" [class.done]="p.state === 'done'" [style.width.%]="p.pct"></span></div>
              <div class="foot">
                @switch (p.state) {
                  @case ('done') { <span class="nx-pill ok">Goal reached</span> }
                  @case ('on_track') { <span class="nx-pill ok">On track</span><span class="nx-muted small">Save {{ p.perMonth! | inr }}/month · {{ p.monthsLeft }} month{{ p.monthsLeft === 1 ? '' : 's' }} left</span> }
                  @case ('behind') { <span class="nx-pill warn">Behind</span><span class="nx-muted small">Save {{ p.perMonth! | inr }}/month to reach it by {{ p.goal.target_date! | shortDate }}</span> }
                  @case ('overdue') { <span class="nx-pill bad">Target date passed</span><span class="nx-muted small">{{ p.left | inr }} to go</span> }
                  @default { <span class="nx-muted small">{{ p.pct }}% · {{ p.left | inr }} to go</span> }
                }
              </div>
              @if (adding() === p.goal.id) {
                <form class="addrow" (submit)="$event.preventDefault(); addMoney(p.goal.id)">
                  <input [value]="amount()" (input)="amount.set($any($event.target).value)" inputmode="decimal" placeholder="Amount (₹)" aria-label="Amount" />
                  <button class="nx-btn sm" type="submit">Add</button>
                  <button class="nx-btn sm outline" type="button" (click)="addMoney(p.goal.id, true)">Withdraw</button>
                </form>
              }
              <div class="acts">
                @if (p.state !== 'done') { <button class="link" type="button" (click)="toggleAdd(p.goal.id)">+ Add money</button> }
                <button class="link" type="button" (click)="editGoal(p.goal.id)">Edit</button>
                <button class="link danger" type="button" (click)="removeGoal(p.goal.id, p.goal.name)">Delete</button>
              </div>
            </div>
          } @empty {
            <nx-empty-state icon="flag-outline" title="No goals yet" text="Saving for a trip, a phone or an emergency fund? Add a goal and Nexora tells you how much to put aside each month." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .budget { display: flex; flex-direction: column; gap: 8px; }
    .top { display: flex; justify-content: space-between; gap: 8px; font-size: 14px; }
    .track { height: 10px; border-radius: 999px; background: var(--nx-surface-2); overflow: hidden; }
    .track span { display: block; height: 100%; border-radius: inherit; background: var(--nx-success); }
    .track span.warn { background: var(--nx-warning); }
    .track span.over { background: var(--nx-danger); }
    .track span.goal { background: var(--nx-primary); }
    .track span.goal.done { background: var(--nx-success); }
    .addrow { display: flex; gap: 8px; }
    .addrow input { flex: 1; min-width: 0; }
    .small { font-size: 12px; }
    .nx-pill { align-self: flex-start; }
    .foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .acts { margin-left: auto; display: flex; gap: 12px; }
    .link { background: none; border: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; padding: 0; }
    .link.danger { color: var(--nx-danger); }
    .err { color: var(--nx-danger); font-size: 12px; }
  `,
})
export class BudgetsPage implements OnInit {
  readonly store = inject(DataStore);
  private readonly finance = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly alerts = inject(BudgetAlertService);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly alertOptions = [50, 70, 80, 90] as const;
  readonly addingBudget = signal(false);
  readonly addingGoal = signal(false);
  readonly editing = signal<string | null>(null);
  readonly editingGoal = signal<string | null>(null);
  readonly adding = signal<string | null>(null);
  readonly amount = signal('');
  readonly goals = computed(() => this.store.goals.items().filter((g) => !g.deleted_at).map((g) => goalProgress(g)));
  readonly expenseCats = computed(() => this.finance.categories().filter((c) => c.kind === 'expense'));

  readonly budgetForm = this.fb.group({ category: [''], limit: ['', [Validators.required, rupeeAmount]], alert: ['80'] });
  readonly goalForm = this.fb.group({ name: ['', Validators.required], target: ['', [Validators.required, rupeeAmount]], date: [''] });

  /** Budgets in force this month (a budget repeats until changed), most used first. */
  readonly budgets = computed(() => {
    // Re-evaluate when any source changes.
    this.store.budgets.items();
    this.finance.transactions();
    this.store.expenses.items();
    this.finance.categories();
    return this.alerts.statuses();
  });

  ngOnInit(): void {
    void this.finance.load();
    void this.store.budgets.load();
    void this.store.goals.load();
  }

  err(c: Parameters<typeof errorText>[0], label: string) {
    return errorText(c, label);
  }

  pct(a: number, b: number) {
    return b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0;
  }

  startAdd() {
    this.editing.set(null);
    this.budgetForm.reset({ category: '', limit: '', alert: '80' });
    this.budgetForm.controls.category.enable();
    this.addingBudget.set(!this.addingBudget());
  }

  edit(b: Budget) {
    this.editing.set(b.id);
    this.budgetForm.reset({ category: b.category_id ?? '', limit: String(b.limit_amount / 100), alert: String(b.alert_at_pct) });
    this.budgetForm.controls.category.disable();
    this.addingBudget.set(true);
  }

  cancel() {
    this.addingBudget.set(false);
    this.editing.set(null);
    this.budgetForm.controls.category.enable();
  }

  async saveBudget(): Promise<void> {
    this.budgetForm.markAllAsTouched();
    if (this.budgetForm.invalid) return;
    const v = this.budgetForm.getRawValue();
    const limit = parseRupees(v.limit)!;
    const alert = Number(v.alert) || 80;
    const month = toIsoDate(startOfMonth(new Date()));
    const id = this.editing();
    const current = id ? this.store.budgets.items().find((b) => b.id === id) : undefined;
    const categoryId = current ? current.category_id : v.category || null;
    try {
      const thisMonth = this.store.budgets.items().find((b) => !b.deleted_at && b.month === month && b.category_id === categoryId);
      if (thisMonth) {
        await this.store.budgets.patch(thisMonth.id, { limit_amount: limit, alert_at_pct: alert });
      } else {
        // A change applies from this month on; earlier months keep the limit they had.
        await this.store.budgets.add({ category_id: categoryId, month, limit_amount: limit, alert_at_pct: alert });
      }
      this.cancel();
      await this.toast.show(id ? 'Budget updated' : 'Budget saved. It repeats every month.', 'success');
      await this.alerts.check().catch(() => 0);
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async remove(b: Budget, name: string): Promise<void> {
    try {
      // Remove every month's row for this category, so an older one does not take over.
      for (const r of this.store.budgets.items().filter((x) => !x.deleted_at && x.category_id === b.category_id)) await this.store.budgets.remove(r.id);
      await this.toast.show(`${name} budget deleted`, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  startGoal() {
    this.editingGoal.set(null);
    this.goalForm.reset();
    this.addingGoal.set(!this.addingGoal());
  }

  editGoal(id: string) {
    const g = this.store.goals.items().find((x) => x.id === id);
    if (!g) return;
    this.editingGoal.set(id);
    this.goalForm.reset({ name: g.name, target: String(g.target_amount / 100), date: g.target_date ?? '' });
    this.addingGoal.set(true);
  }

  toggleAdd(id: string) {
    this.amount.set('');
    this.adding.set(this.adding() === id ? null : id);
  }

  async addMoney(id: string, withdraw = false): Promise<void> {
    const g = this.store.goals.items().find((x) => x.id === id);
    const amt = parseRupees(this.amount());
    if (!g || !amt) {
      await this.toast.show('Enter an amount.', 'info');
      return;
    }
    const saved = Math.max(0, g.saved_amount + (withdraw ? -amt : amt));
    try {
      await this.store.goals.patch(id, { saved_amount: saved });
      this.adding.set(null);
      this.amount.set('');
      await this.toast.show(saved >= g.target_amount ? `🎉 You reached "${g.name}"!` : withdraw ? 'Updated' : 'Added to your goal', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async removeGoal(id: string, name: string): Promise<void> {
    try {
      await this.store.goals.remove(id);
      await this.toast.show(`"${name}" deleted`, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async saveGoal(): Promise<void> {
    this.goalForm.markAllAsTouched();
    if (this.goalForm.invalid) return;
    const v = this.goalForm.getRawValue();
    try {
      const id = this.editingGoal();
      const row = { name: v.name.trim(), target_amount: parseRupees(v.target)!, target_date: v.date || null };
      if (id) await this.store.goals.patch(id, row);
      else await this.store.goals.add({ ...row, saved_amount: 0 });
      this.goalForm.reset();
      this.addingGoal.set(false);
      this.editingGoal.set(null);
      await this.toast.show(id ? 'Goal updated' : 'Goal saved', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
