import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { SettlementStatus } from '../../../shared/models/trips';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { SettlementWithEvents } from '../data/trips.repository';
import { TripStore } from '../state/trip.store';
import { tripErrorMessage } from '../ui/errors';
import { dateTime, methodLabel, SETTLEMENT_LABEL } from '../ui/format';

type Filter = 'all' | SettlementStatus;

@Component({
  selector: 'nx-settlement-history',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Settlement history" [fallback]="'/trips/' + id() + '/settle'" />
      <main class="nx-page">
        <div class="nx-segment chips" role="tablist" aria-label="Status">
          @for (f of filters; track f.value) {
            <button type="button" role="tab" [class.active]="filter() === f.value" [attr.aria-selected]="filter() === f.value" (click)="filter.set(f.value)">{{ f.label }}</button>
          }
        </div>
        <div class="nx-field"><select (change)="member.set($any($event.target).value || null)" aria-label="Between">
          <option value="">Everyone</option>
          @for (m of s.members(); track m.id) { <option [value]="m.id">{{ s.name(m.id) }}</option> }
        </select></div>

        @for (x of list(); track x.id) {
          <article class="nx-card st" [class]="'nx-card st ' + x.status">
            <div class="top">
              <span class="who"><b>{{ s.name(x.from_member_id) }}</b> <ion-icon name="arrow-forward" aria-label="paid"></ion-icon> <b>{{ s.name(x.to_member_id) }}</b></span>
              <b class="nx-amount amt">{{ s.money(x.amount_base) }}</b>
            </div>
            <div class="meta nx-muted">
              <span class="nx-pill" [class.ok]="x.status === 'completed'" [class.warn]="x.status === 'pending'" [class.bad]="x.status === 'disputed'">{{ label(x.status) }}</span>
              {{ method(x) }} · paid {{ when(x.paid_at) }}
              @if (x.currency !== s.currency()) { · {{ s.money(x.amount, x.currency) }} at {{ x.fx_rate }} }
              @if (x.reference) { · Ref {{ x.reference }} }
              @if (x.reverses_id) { · reversal }
              @if (s.isPending(x.id)) { · waiting to sync }
            </div>
            @if (x.note) { <p class="note">“{{ x.note }}”</p> }
            @if (x.proof_path) { <button class="link" type="button" (click)="openProof(x.proof_path)"><ion-icon name="attach-outline"></ion-icon> View payment proof</button> }

            @if (x.events.length) {
              <ol class="events">
                @for (ev of events(x); track ev.id) {
                  <li>{{ ev.from_status ? label(ev.from_status) + ' → ' : '' }}{{ label(ev.to_status) }} · {{ when(ev.created_at) }}{{ ev.note ? ' · ' + ev.note : '' }}</li>
                }
              </ol>
            }

            @if (!s.isPending(x.id) && s.trip()?.status !== 'archived') {
              <div class="actions">
                @if (canConfirm(x) && (x.status === 'pending' || x.status === 'disputed')) { <button class="nx-btn sm" type="button" (click)="set(x, 'completed')" [disabled]="busy()">Confirm received</button> }
                @if (x.status === 'pending' && (canConfirm(x) || isPayer(x) || s.isAdmin())) { <button class="nx-btn sm outline" type="button" (click)="set(x, 'disputed')" [disabled]="busy()">Dispute</button> }
                @if (x.status === 'disputed' && (isCreator(x) || isPayer(x) || s.isAdmin())) { <button class="nx-btn sm outline" type="button" (click)="set(x, 'pending')" [disabled]="busy()">Reopen</button> }
                @if ((x.status === 'pending' || x.status === 'disputed') && (isCreator(x) || isPayer(x) || s.isAdmin())) { <button class="nx-btn sm ghost" type="button" (click)="set(x, 'cancelled')" [disabled]="busy()">Cancel</button> }
                @if (x.status === 'completed' && !x.reverses_id && (canConfirm(x) || s.isAdmin()) && s.canEdit()) {
                  <a class="nx-btn sm ghost" [routerLink]="['/trips', id(), 'settle', 'new']" [queryParams]="{ reverse: x.id }">Reverse</a>
                }
              </div>
            }
          </article>
        } @empty {
          <nx-empty-state icon="swap-horizontal-outline" title="No payments recorded" text="Record reimbursements from the Settle Up tab." />
        }
        <p class="nx-muted small">Completed payments can't be edited. To correct one, record a reversal: both stay in the history.</p>
      </main>
    </ion-content>
  `,
  styles: `
    .chips button { flex: 0 0 auto; padding: 6px 12px; font-size: 13px; }
    .st { display: flex; flex-direction: column; gap: 8px; }
    .st.cancelled { opacity: .6; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .who { display: flex; gap: 6px; align-items: center; font-size: 14px; min-width: 0; flex-wrap: wrap; }
    .who ion-icon { color: var(--nx-primary); }
    .amt { font-size: 17px; white-space: nowrap; }
    .meta { font-size: 12px; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
    .meta .nx-pill { padding: 1px 8px; font-size: 11px; }
    .note { margin: 0; font-size: 13px; font-style: italic; }
    .link { display: inline-flex; gap: 6px; align-items: center; background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .events { margin: 0; padding-left: 18px; font-size: 11.5px; color: var(--nx-muted); display: flex; flex-direction: column; gap: 2px; }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .small { font-size: 12px; text-align: center; }
  `,
})
export class SettlementHistoryPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly toast = inject(ToastService);
  readonly id = input.required<string>();
  readonly filter = signal<Filter>('all');
  readonly member = signal<string | null>(null);
  readonly busy = signal(false);
  readonly filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'pending', label: 'Pending' },
    { value: 'completed', label: 'Completed' },
    { value: 'disputed', label: 'Disputed' },
    { value: 'cancelled', label: 'Cancelled' },
  ];

  readonly list = computed(() =>
    this.s
      .settlements()
      .filter((x) => this.filter() === 'all' || x.status === this.filter())
      .filter((x) => !this.member() || x.from_member_id === this.member() || x.to_member_id === this.member())
      .sort((a, b) => b.paid_at.localeCompare(a.paid_at)),
  );

  ngOnInit(): void {
    void this.s.open(this.id());
  }

  label(st: SettlementStatus) {
    return SETTLEMENT_LABEL[st];
  }

  method(x: SettlementWithEvents) {
    return methodLabel(x.method);
  }

  when(iso: string) {
    return dateTime(iso);
  }

  events(x: SettlementWithEvents) {
    return [...x.events].sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  canConfirm(x: SettlementWithEvents) {
    const to = this.s.member(x.to_member_id);
    return to?.id === this.s.me()?.id || (this.s.isAdmin() && !!to && !to.user_id);
  }

  isPayer(x: SettlementWithEvents) {
    return x.from_member_id === this.s.me()?.id;
  }

  isCreator(x: SettlementWithEvents) {
    return x.created_by === this.s.me()?.user_id;
  }

  async set(x: SettlementWithEvents, status: SettlementStatus) {
    this.busy.set(true);
    try {
      await this.s.setSettlementStatus(x.id, status);
      await this.toast.show({ completed: 'Confirmed. Balances updated.', disputed: 'Marked as disputed', cancelled: 'Cancelled', pending: 'Reopened' }[status], 'success');
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    } finally {
      this.busy.set(false);
    }
  }

  async openProof(path: string) {
    try {
      window.open(await this.s.fileUrl(path), '_blank');
    } catch (e) {
      await this.toast.show(tripErrorMessage(e, 'Could not open the file.'), 'error');
    }
  }
}
