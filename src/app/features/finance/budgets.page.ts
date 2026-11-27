import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent } from "@ionic/angular";
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { startOfMonth, toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-budgets',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Budgets & goals" fallback="/tabs/finance" />
      <main class="nx-page">
        <div class="nx-section-head"><h2>Budgets this month</h2><button class="link" type="button" (click)="addingBudget.set(!addingBudget())">+ Add</button></div>
        @if (addingBudget()) {
          <form class="nx-card nx-form" [formGroup]="budgetForm" (ngSubmit)="saveBudget()" novalidate>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="bg-cat">Category</label>
                <select id="bg-cat" formControlName="category"><option value="">All spending</option>
                  @for (c of expenseCats(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></div>
              <div class="nx-field"><label for="bg-limit">Limit (₹)</label><input id="bg-limit" formControlName="limit" inputmode="decimal" />
                @if (err(budgetForm.controls.limit, 'Limit'); as m) { <span class="err">{{ m }}</span> }</div>
            </div>
            <button class="nx-btn" type="submit">Save budget</button>
          </form>
        }
        <div class="nx-list">
          @for (b of budgets(); track b.id) {
            <div class="nx-card budget">
              <div class="top"><b>{{ b.name }}</b><span class="nx-muted">{{ b.spent | inr }} of {{ b.limit | inr }}</span></div>
              <div class="track" role="progressbar" [attr.aria-valuenow]="b.pct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="b.name + ' budget used'">
                <span [style.width.%]="b.pctClamped" [class.warn]="b.pct >= b.alert" [class.over]="b.pct >= 100"></span>
              </div>
              @if (b.pct >= 100) { <span class="nx-pill bad">Over budget by {{ b.spent - b.limit | inr }}</span> }
              @else if (b.pct >= b.alert) { <span class="nx-pill warn">{{ b.pct }}% used</span> }
            </div>
          } @empty {
            <nx-empty-state icon="pie-chart-outline" title="No budgets yet" text="Set a monthly limit and Nexora warns you at 80%." />
          }
        </div>

        <div class="nx-section-head"><h2>Savings goals</h2><button class="link" type="button" (click)="addingGoal.set(!addingGoal())">+ Add</button></div>
        @if (addingGoal()) {
          <form class="nx-card nx-form" [formGroup]="goalForm" (ngSubmit)="saveGoal()" novalidate>
            <div class="nx-field"><label for="gl-name">Goal</label><input id="gl-name" formControlName="name" placeholder="Emergency fund" /></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="gl-target">Target (₹)</label><input id="gl-target" formControlName="target" inputmode="decimal" />
                @if (err(goalForm.controls.target, 'Target'); as m) { <span class="err">{{ m }}</span> }</div>
              <div class="nx-field"><label for="gl-date">By</label><input id="gl-date" type="date" formControlName="date" /></div>
            </div>
            <button class="nx-btn" type="submit">Save goal</button>
          </form>
        }
        <div class="nx-list">
          @for (g of store.goals.items(); track g.id) {
            <div class="nx-card budget">
              <div class="top"><b>{{ g.name }}</b><span class="nx-muted">{{ g.saved_amount | inr }} of {{ g.target_amount | inr }}</span></div>
              <div class="track"><span class="goal" [style.width.%]="pct(g.saved_amount, g.target_amount)"></span></div>
              @if (g.target_date) { <span class="nx-muted small">Target {{ g.target_date | shortDate }}</span> }
            </div>
          } @empty {
            <nx-empty-state icon="flag-outline" title="No goals yet" />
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
    .small { font-size: 12px; }
    .nx-pill { align-self: flex-start; }
  `,
})
export class BudgetsPage implements OnInit {
  readonly store = inject(DataStore);
  private readonly finance = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly addingBudget = signal(false);
  readonly addingGoal = signal(false);
  readonly expenseCats = computed(() => this.finance.categories().filter((c) => c.kind === 'expense'));

  readonly budgetForm = this.fb.group({ category: [''], limit: ['', [Validators.required, rupeeAmount]] });
  readonly goalForm = this.fb.group({ name: ['', Validators.required], target: ['', [Validators.required, rupeeAmount]], date: [''] });

  readonly budgets = computed(() => {
    const month = toIsoDate(startOfMonth(new Date()));
    const byCat = this.finance.byCategory();
    const total = this.finance.summary().expenses;
    return this.store.budgets
      .items()
      .filter((b) => b.month === month)
      .map((b) => {
        const spent = b.category_id ? (byCat.find((c) => c.category?.id === b.category_id)?.amount ?? 0) : total;
        const pct = Math.round((spent / b.limit_amount) * 100);
        return { id: b.id, name: b.category_id ? this.finance.categoryName(b.category_id) : 'All spending', spent, limit: b.limit_amount, pct, pctClamped: Math.min(pct, 100), alert: b.alert_at_pct };
      });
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

  async saveBudget(): Promise<void> {
    this.budgetForm.markAllAsTouched();
    if (this.budgetForm.invalid) return;
    const v = this.budgetForm.getRawValue();
    try {
      await this.store.budgets.add({ category_id: v.category || null, month: toIsoDate(startOfMonth(new Date())), limit_amount: parseRupees(v.limit)!, alert_at_pct: 80 });
      this.budgetForm.reset();
      this.addingBudget.set(false);
      await this.toast.show('Budget saved', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async saveGoal(): Promise<void> {
    this.goalForm.markAllAsTouched();
    if (this.goalForm.invalid) return;
    const v = this.goalForm.getRawValue();
    try {
      await this.store.goals.add({ name: v.name.trim(), target_amount: parseRupees(v.target)!, saved_amount: 0, target_date: v.date || null });
      this.goalForm.reset();
      this.addingGoal.set(false);
      await this.toast.show('Goal saved', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
