import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { ToastService } from '../../../../core/ui/toast.service';
import { SettlementStatus, TripSettlement } from '../../../../shared/models/trips';
import { TripStore } from '../../state/trip.store';
import { tripErrorMessage } from '../../ui/errors';
import { dateTime, methodLabel } from '../../ui/format';

@Component({
  selector: 'nx-trip-settle',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (toConfirm().length) {
      <div class="nx-section-head"><h2>Needs your confirmation</h2></div>
      @for (x of toConfirm(); track x.id) {
        <section class="nx-card confirm">
          <div class="line"><b>{{ s.name(x.from_member_id) }}</b> says they paid <b>{{ s.name(x.to_member_id) }}</b></div>
          <div class="amt nx-amount">{{ s.money(x.amount_base) }}</div>
          <span class="nx-muted small">{{ method(x) }} · {{ when(x.paid_at) }}{{ x.reference ? ' · Ref ' + x.reference : '' }}</span>
          <div class="nx-grid-2">
            <button class="nx-btn sm" type="button" (click)="set(x, 'completed')" [disabled]="busy()">Confirm received</button>
            <button class="nx-btn sm outline" type="button" (click)="set(x, 'disputed')" [disabled]="busy()">Dispute</button>
          </div>
        </section>
      }
    }

    <div class="nx-section-head"><h2>Suggested payments</h2></div>
    @if (s.suggestions().length) {
      <p class="nx-muted small note">The fewest payments that settle everyone, from current balances. These are suggestions, not payments: nothing is marked paid until it's recorded and confirmed.</p>
      <div class="list">
        @for (t of s.suggestions(); track $index) {
          <section class="nx-card sugg" [class.mine]="t.from === meId() || t.to === meId()">
            <div class="who">
              <span class="name">{{ s.name(t.from) }}</span>
              <ion-icon name="arrow-forward" aria-label="pays"></ion-icon>
              <span class="name">{{ s.name(t.to) }}</span>
            </div>
            <div class="row">
              <b class="nx-amount">{{ s.money(t.amount) }}</b>
              @if (s.canEdit()) {
                <a class="nx-btn sm" [routerLink]="['/trips', s.tripId(), 'settle', 'new']" [queryParams]="{ from: t.from, to: t.to, amount: t.amount }">Record payment</a>
              }
            </div>
          </section>
        }
      </div>
    } @else if (s.liveExpenses().length) {
      <div class="nx-card done"><ion-icon name="checkmark-done-circle-outline"></ion-icon><span><b>Everyone is settled.</b><span class="nx-muted">All balances are zero.</span></span></div>
    } @else {
      <div class="nx-card done"><ion-icon name="receipt-outline"></ion-icon><span class="nx-muted">Add expenses first. Suggestions appear once someone owes someone.</span></div>
    }

    @if (waiting().length) {
      <div class="nx-section-head"><h2>Waiting for confirmation</h2></div>
      <div class="nx-list">
        @for (x of waiting(); track x.id) {
          <div class="nx-row">
            <span class="nx-tile amber"><ion-icon name="time-outline"></ion-icon></span>
            <span class="body"><span class="title">{{ s.name(x.from_member_id) }} → {{ s.name(x.to_member_id) }}</span><span class="sub">{{ s.isPending(x.id) ? 'Saved offline, waiting to sync' : 'Recorded ' + when(x.created_at) }}</span></span>
            <span class="trail nx-amount">{{ s.money(x.amount_base) }}</span>
          </div>
        }
      </div>
    }

    <div class="actions">
      @if (s.canEdit()) { <a class="nx-btn outline" [routerLink]="['/trips', s.tripId(), 'settle', 'new']"><ion-icon name="add"></ion-icon> Record a payment</a> }
      <a class="nx-btn ghost" [routerLink]="['/trips', s.tripId(), 'settle', 'history']"><ion-icon name="time-outline"></ion-icon> Settlement history ({{ s.settlements().length }})</a>
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 10px; padding-bottom: 24px; }
    .small { font-size: 12px; }
    .note { margin: -4px 0 2px; }
    .list { display: flex; flex-direction: column; gap: 10px; }
    .confirm { display: flex; flex-direction: column; gap: 6px; border: 1.5px solid color-mix(in srgb, var(--nx-warning) 45%, transparent); }
    .confirm .amt { font-size: 22px; }
    .line { font-size: 14px; }
    .sugg { display: flex; flex-direction: column; gap: 10px; }
    .sugg.mine { border: 1.5px solid color-mix(in srgb, var(--nx-primary) 40%, transparent); }
    .who { display: flex; align-items: center; gap: 8px; font-size: 14.5px; font-weight: 500; min-width: 0; }
    .who .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .who ion-icon { color: var(--nx-primary); flex: none; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .row b { font-size: 19px; }
    .done { display: flex; gap: 12px; align-items: center; }
    .done ion-icon { font-size: 28px; color: var(--nx-success); }
    .done span { display: flex; flex-direction: column; gap: 2px; font-size: 13.5px; }
    .actions { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
    .actions .nx-btn.outline { height: 46px; }
  `,
})
export class SettleTabComponent {
  readonly s = inject(TripStore);
  private readonly toast = inject(ToastService);
  readonly busy = signal(false);
  readonly meId = computed(() => this.s.me()?.id ?? null);

  /** Pending settlements the signed-in user may confirm (they are the receiver, or admin for a guest). */
  readonly toConfirm = computed(() =>
    this.s.settlements().filter((x) => {
      if (x.status !== 'pending' && x.status !== 'disputed') return false;
      if (this.s.isPending(x.id)) return false;
      const to = this.s.member(x.to_member_id);
      return to?.id === this.meId() || (this.s.isAdmin() && !to?.user_id);
    }),
  );

  readonly waiting = computed(() => this.s.settlements().filter((x) => x.status === 'pending' && !this.toConfirm().includes(x)));

  method(x: TripSettlement) {
    return methodLabel(x.method);
  }

  when(iso: string) {
    return dateTime(iso);
  }

  async set(x: TripSettlement, status: SettlementStatus) {
    this.busy.set(true);
    try {
      await this.s.setSettlementStatus(x.id, status);
      await this.toast.show(status === 'completed' ? 'Payment confirmed. Balances updated.' : 'Marked as disputed', 'success');
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
