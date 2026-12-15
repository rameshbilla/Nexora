import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { DataStore } from '../../core/state/data-store';
import { ToastService } from '../../core/ui/toast.service';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FinanceService } from '../finance/finance.service';
import { PoliciesService } from '../policies/policies.service';

/**
 * Everything Nexora found automatically but was not sure enough to save as confirmed.
 * Nothing here affects totals, bills or reminders until the user accepts it.
 */
@Component({
  selector: 'nx-review',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe, TxnIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Review" fallback="/tabs/home" />
      <main class="nx-page">
        <p class="nx-muted">Found in your messages. Check each one; nothing counts in your totals until you accept it.</p>

        @for (t of finance.suggested(); track t.id) {
          <article class="nx-card item">
            <div class="top">
              <nx-txn-icon [photo]="photos.photoOf('transaction', t.id)" [bank]="finance.describe(t).bank" icon="swap-horizontal-outline" color="orange" [direction]="t.direction" />
              <a class="body" [routerLink]="['/finance/transactions', t.id]"><b>{{ finance.describe(t).label }}</b><span class="nx-muted">{{ finance.accountLabel(t.bank_account_id) }} · {{ t.txn_at | shortDate }}</span></a>
              <span class="nx-amount" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">{{ t.direction === 'credit' ? '+' : '−' }}{{ t.amount | inr }}</span>
            </div>
            <div class="nx-grid-2">
              <button class="nx-btn sm" type="button" (click)="acceptTxn(t.id)">Accept</button>
              <button class="nx-btn sm outline" type="button" (click)="rejectTxn(t.id)">Not mine</button>
            </div>
          </article>
        }
        @for (s of suggestedSubs(); track s.id) {
          <article class="nx-card item">
            <div class="top">
              <span class="nx-tile violet"><ion-icon name="repeat-outline"></ion-icon></span>
              <span class="body"><b>{{ s.service }}</b><span class="nx-muted">Possible {{ s.cycle }} subscription · renews {{ s.next_renewal | shortDate }}</span></span>
              <span class="nx-amount">{{ s.amount | inr }}</span>
            </div>
            <div class="nx-grid-2">
              <button class="nx-btn sm" type="button" (click)="acceptSub(s.id)">Track it</button>
              <button class="nx-btn sm outline" type="button" (click)="rejectSub(s.id)">Ignore</button>
            </div>
          </article>
        }
        @for (p of suggestedPolicies(); track p.id) {
          <a class="nx-row" [routerLink]="['/finance/policies', p.id]">
            <span class="nx-tile blue"><ion-icon name="shield-checkmark-outline"></ion-icon></span>
            <span class="body"><span class="title">{{ p.plan_name }}</span><span class="sub">{{ p.insurer }} · tap to check details</span></span>
          </a>
        }
        @if (count() === 0) {
          <nx-empty-state icon="checkmark-done-circle-outline" title="Nothing to review" text="New items found in your messages will appear here." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .item { display: flex; flex-direction: column; gap: 12px; }
    .top { display: flex; gap: 12px; align-items: center; }
    .top .body { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 14px; color: inherit; text-decoration: none; }
    .top .nx-muted { font-size: 12px; }
  `,
})
export class ReviewPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly finance = inject(FinanceService);
  private readonly policies = inject(PoliciesService);
  private readonly store = inject(DataStore);
  private readonly toast = inject(ToastService);
  readonly suggestedSubs = computed(() => this.store.subscriptions.items().filter((s) => s.status === 'suggested'));
  readonly suggestedPolicies = computed(() => this.store.policies.items().filter((p) => p.status === 'suggested'));
  readonly count = computed(() => this.finance.suggested().length + this.suggestedSubs().length + this.suggestedPolicies().length);

  ngOnInit(): void {
    void this.finance.load();
    void this.policies.load();
  }

  private async run(fn: () => Promise<unknown>, msg: string) {
    try {
      await fn();
      await this.toast.show(msg, 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  acceptTxn(id: string) {
    return this.run(() => this.finance.confirm(id), 'Added to your transactions');
  }
  rejectTxn(id: string) {
    return this.run(() => this.finance.reject(id), 'Removed');
  }
  acceptSub(id: string) {
    return this.run(() => this.policies.updateSubscription(id, { status: 'confirmed' }), 'Subscription tracked');
  }
  rejectSub(id: string) {
    return this.run(() => this.policies.updateSubscription(id, { status: 'rejected' }), 'Ignored');
  }
}
