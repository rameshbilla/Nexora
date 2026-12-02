import { effect, inject, Injectable, Injector, signal } from '@angular/core';
import { registerPlugin } from '@capacitor/core';
import { isNative } from '../../core/native/platform';
import { SecureStore } from '../../core/native/secure-storage';
import { DataStore } from '../../core/state/data-store';
import { formatInr } from '../../shared/domain/money';
import { BudgetAlertService } from './budget-alert.service';
import { FinanceService } from './finance.service';

export interface WidgetPayload {
  month: string;
  spent: string;
  income: string;
  /** "₹7,655 left of ₹20,000" for the overall (or most-used) budget, or "". */
  budget: string;
  /** 0–100, -1 without a budget. */
  budgetPct: number;
  updated: string;
  /** Amounts hidden: the widget shows only "Open Nexora". */
  hidden: boolean;
}

interface NexoraWidgetPlugin {
  update(p: WidgetPayload): Promise<void>;
}

const NexoraWidget = registerPlugin<NexoraWidgetPlugin>('NexoraWidget');
const AMOUNTS_KEY = 'widget.amounts';

/**
 * Keeps the Android home-screen widget current: this month's spending, income and budget.
 * Amounts can be hidden from the home screen in Privacy & Security.
 */
@Injectable({ providedIn: 'root' })
export class WidgetService {
  private readonly finance = inject(FinanceService);
  private readonly budgets = inject(BudgetAlertService);
  private readonly store = inject(DataStore);
  private readonly injector = inject(Injector);
  private started = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  readonly showAmounts = signal(true);

  async start(): Promise<void> {
    if (this.started || !isNative()) return;
    this.started = true;
    this.showAmounts.set((await SecureStore.get({ key: AMOUNTS_KEY }).catch(() => ({ value: null }))).value !== '0');
    await this.store.budgets.load().catch(() => undefined);
    effect(
      () => {
        const p = this.payload();
        if (this.timer) clearTimeout(this.timer);
        // Many signals change together after an import: send one update.
        this.timer = setTimeout(() => void NexoraWidget.update(p).catch(() => undefined), 800);
      },
      { injector: this.injector },
    );
  }

  async setShowAmounts(on: boolean): Promise<void> {
    this.showAmounts.set(on);
    await SecureStore.set({ key: AMOUNTS_KEY, value: on ? '1' : '0' }).catch(() => undefined);
    if (isNative()) await NexoraWidget.update(this.payload()).catch(() => undefined);
  }

  private payload(): WidgetPayload {
    const now = new Date();
    // Always this month, whatever month the Finance screen is showing.
    this.finance.transactions();
    this.store.budgets.items();
    const s = this.budgets.statuses(now);
    const overall = s.find((b) => !b.budget.category_id) ?? s[0];
    const month = now.toLocaleString('en-IN', { month: 'long' });
    const totals = this.monthTotals(now);
    return {
      month,
      spent: formatInr(totals.expenses),
      income: formatInr(totals.income),
      budget: overall ? (overall.left >= 0 ? `${formatInr(overall.left)} left of ${formatInr(overall.limit)}` : `Over budget by ${formatInr(-overall.left)}`) : '',
      budgetPct: overall ? Math.min(100, overall.pct) : -1,
      updated: now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
      hidden: !this.showAmounts(),
    };
  }

  private monthTotals(now: Date) {
    const m = this.finance.month();
    // FinanceService.summary follows the selected month; use it only when that is this month.
    if (m.getFullYear() === now.getFullYear() && m.getMonth() === now.getMonth()) return this.finance.summary();
    return this.finance.summaryFor(new Date(now.getFullYear(), now.getMonth(), 1));
  }
}
