import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { longDate } from '../../shared/domain/dates';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-transaction-detail',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Transaction" fallback="/tabs/finance" />
      <main class="nx-page">
        @if (txn(); as t) {
          <section class="nx-card head">
            <span class="nx-amount big" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">{{ t.direction === 'credit' ? '+' : '−' }}{{ t.amount | inr }}</span>
            <b>{{ t.counterparty }}</b>
            <span class="nx-muted">{{ when(t.txn_at) }}</span>
            @if (t.status === 'suggested') { <span class="nx-pill warn">Found automatically: please check</span> }
          </section>

          @if (t.status === 'suggested') {
            <div class="nx-grid-2">
              <button class="nx-btn" type="button" (click)="confirm()" [disabled]="busy()">Looks right</button>
              <button class="nx-btn outline" type="button" (click)="reject()" [disabled]="busy()">Not mine</button>
            </div>
          }

          <dl class="nx-card nx-kv">
            <dt>Account</dt><dd>{{ svc.accountLabel(t.bank_account_id) }}</dd>
            <dt>Paid via</dt><dd>{{ t.channel.toUpperCase() }}</dd>
            <dt>Reference</dt><dd>{{ t.reference ?? '—' }}</dd>
            <dt>Source</dt><dd>{{ sourceLabel(t.source) }}</dd>
            <dt>Note</dt><dd>{{ t.description }}</dd>
          </dl>

          <section class="nx-card">
            <div class="nx-field">
              <label for="td-cat">Category</label>
              <select id="td-cat" [value]="t.category_id ?? ''" (change)="setCategory($any($event.target).value)">
                <option value="">Uncategorized</option>
                @for (c of svc.categories(); track c.id) { <option [value]="c.id" [selected]="c.id === t.category_id">{{ c.name }}</option> }
              </select>
            </div>
            <label class="check">
              <input type="checkbox" [checked]="t.is_self_transfer" (change)="setTransfer($any($event.target).checked)" />
              Transfer between my own accounts
            </label>
          </section>

          @if (confirmDelete()) {
            <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm delete">
              <p>Delete this transaction? It will no longer count in your totals.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger" type="button" (click)="remove()">Delete</button>
                <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete transaction</button>
          }
        } @else {
          <nx-empty-state icon="receipt-outline" title="Transaction not found" text="It may have been deleted." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; }
    .big { font-size: 30px; }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; margin-top: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .warnbox p { margin: 0 0 12px; }
  `,
})
export class TransactionDetailPage implements OnInit {
  readonly svc = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly txn = computed(() => this.svc.transactions().find((t) => t.id === this.id()));
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);

  ngOnInit(): void {
    void this.svc.load();
  }

  when(iso: string) {
    return longDate(iso);
  }

  sourceLabel(s: string) {
    return { email: 'Email alert', sms: 'SMS alert', shared: 'Shared to Nexora', manual: 'Added by you', import: 'Statement import' }[s] ?? s;
  }

  private async run(fn: () => Promise<unknown>, done: string) {
    this.busy.set(true);
    try {
      await fn();
      await this.toast.show(done, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  confirm() {
    return this.run(() => this.svc.confirm(this.id()), 'Confirmed');
  }
  async reject() {
    await this.run(() => this.svc.reject(this.id()), 'Removed from your totals');
    await this.nav.navigateBack('/tabs/finance');
  }
  setCategory(v: string) {
    return this.run(() => this.svc.setCategory(this.id(), v || null), 'Category updated');
  }
  setTransfer(v: boolean) {
    return this.run(() => this.svc.setSelfTransfer(this.id(), v), v ? 'Marked as transfer' : 'Counted in totals');
  }
  async remove() {
    await this.run(() => this.svc.remove(this.id()), 'Deleted');
    await this.nav.navigateBack('/tabs/finance');
  }
}
