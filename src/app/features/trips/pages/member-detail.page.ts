import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { pairOutstanding } from '../../../shared/domain/trip/balances';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { TripStore } from '../state/trip.store';
import { tripErrorMessage } from '../ui/errors';
import { category, dateTime, initials, SETTLEMENT_LABEL } from '../ui/format';

@Component({
  selector: 'nx-member-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Member" [fallback]="'/trips/' + id() + '/members'">
        @if (m() && s.isAdmin() && s.canEdit() && m()!.status !== 'removed') {
          <a class="nx-icon-btn" [routerLink]="['/trips', id(), 'members', mid(), 'edit']" aria-label="Edit member"><ion-icon name="create-outline"></ion-icon></a>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (m(); as x) {
          <section class="nx-card head">
            <span class="av">{{ init(x.display_name) }}</span>
            <h1>{{ s.name(x.id) }}</h1>
            <span class="nx-muted">{{ roleLabel(x.role) }}{{ x.status === 'invited' ? ' · invitation pending' : x.status === 'removed' ? ' · removed from trip' : x.user_id ? ' · uses Nexora' : ' · guest' }}</span>
            @if (x.phone || x.email) { <span class="nx-muted small">{{ contact(x) }}</span> }
            <span class="small id">Membership ID {{ x.id.slice(0, 8).toUpperCase() }}</span>
          </section>

          @if (b(); as bal) {
            <section class="nx-card">
              <dl class="nx-kv">
                <dt>Paid for the group</dt><dd>{{ s.money(bal.paid) }}</dd>
                <dt>Their share of expenses</dt><dd>{{ s.money(bal.share) }}</dd>
                <dt>Reimbursed others</dt><dd>{{ s.money(bal.settledOut) }}</dd>
                <dt>Received from others</dt><dd>{{ s.money(bal.settledIn) }}</dd>
                <dt><b>Balance</b></dt><dd><b [class.nx-in]="bal.net > 0" [class.nx-out]="bal.net < 0">{{ bal.net > 0 ? 'Gets back ' : bal.net < 0 ? 'Owes ' : '' }}{{ bal.net === 0 ? 'Settled' : s.money(abs(bal.net)) }}</b></dd>
              </dl>
              <p class="nx-muted small calc">{{ s.money(bal.paid) }} paid − {{ s.money(bal.share) }} share + {{ s.money(bal.settledOut) }} reimbursed − {{ s.money(bal.settledIn) }} received = {{ bal.net < 0 ? '−' : '' }}{{ s.money(abs(bal.net)) }}</p>
              @if (withMe() !== 0 && x.id !== s.me()?.id) {
                <p class="pair" [class.nx-in]="withMe() < 0" [class.nx-out]="withMe() > 0">
                  {{ withMe() > 0 ? 'Suggested: you pay ' + x.display_name + ' ' + s.money(withMe()) : 'Suggested: ' + x.display_name + ' pays you ' + s.money(-withMe()) }}
                </p>
              }
              @if (s.canEdit() && bal.net !== 0) {
                <a class="nx-btn sm" [routerLink]="['/trips', id(), 'settle', 'new']" [queryParams]="bal.net < 0 ? { from: x.id } : { to: x.id }">Record a payment</a>
              }
            </section>
          }

          <div class="nx-section-head"><h2>Expenses ({{ expenses().length }})</h2></div>
          <div class="nx-list">
            @for (e of expenses(); track e.id) {
              <a class="nx-row" [routerLink]="['/trips', id(), 'expenses', e.id]">
                <span [class]="'nx-tile ' + cat(e.category).color"><ion-icon [name]="cat(e.category).icon"></ion-icon></span>
                <span class="body"><span class="title">{{ e.title }}</span><span class="sub">{{ when(e.spent_at) }}{{ paidHere(e) ? ' · paid ' + s.money(paidHere(e)) : '' }}</span></span>
                <span class="trail nx-amount">{{ s.money(shareHere(e)) }}</span>
              </a>
            } @empty { <nx-empty-state icon="receipt-outline" title="No expenses yet" /> }
          </div>

          @if (settlements().length) {
            <div class="nx-section-head"><h2>Payments</h2></div>
            <div class="nx-list">
              @for (t of settlements(); track t.id) {
                <div class="nx-row">
                  <span class="nx-tile" [class]="'nx-tile ' + (t.status === 'completed' ? 'green' : 'amber')"><ion-icon name="swap-horizontal-outline"></ion-icon></span>
                  <span class="body"><span class="title">{{ s.name(t.from_member_id) }} → {{ s.name(t.to_member_id) }}</span><span class="sub">{{ status(t.status) }} · {{ when(t.paid_at) }}</span></span>
                  <span class="trail nx-amount">{{ s.money(t.amount_base) }}</span>
                </div>
              }
            </div>
          }

          @if (x.status !== 'removed' && (s.isAdmin() || x.user_id === s.me()?.user_id) && s.canEdit()) {
            @if (confirmRemove()) {
              <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm removal">
                <p>{{ x.id === s.me()?.id ? 'Leave this trip?' : 'Remove ' + x.display_name + '?' }} {{ hasHistory() ? 'Their expenses, shares and payments stay in the trip and still count in balances.' : 'They have no expenses yet, so they are removed completely.' }}</p>
                <div class="nx-grid-2">
                  <button class="nx-btn danger" type="button" (click)="remove()" [disabled]="busy()">{{ x.id === s.me()?.id ? 'Leave' : 'Remove' }}</button>
                  <button class="nx-btn outline" type="button" (click)="confirmRemove.set(false)">Cancel</button>
                </div>
              </div>
            } @else {
              <button class="nx-btn danger" type="button" (click)="confirmRemove.set(true)"><ion-icon name="person-remove-outline"></ion-icon> {{ x.id === s.me()?.id ? 'Leave trip' : 'Remove from trip' }}</button>
            }
          }
        } @else if (!s.loading()) {
          <nx-empty-state icon="person-outline" title="Member not found" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; }
    .av { width: 64px; height: 64px; border-radius: 50%; background: var(--nx-primary-soft); color: var(--nx-primary); display: grid; place-items: center; font: 600 22px var(--nx-font-display); }
    h1 { font: 600 18px var(--nx-font-display); margin: 6px 0 0; }
    .small { font-size: 12px; }
    .id { color: var(--nx-muted); letter-spacing: .04em; }
    .calc { margin: 10px 0 0; }
    .pair { margin: 10px 0; font-weight: 600; font-size: 14px; }
    .warnbox p { margin: 0 0 12px; }
  `,
})
export class MemberDetailPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  readonly mid = input.required<string>();
  readonly abs = Math.abs;
  readonly busy = signal(false);
  readonly confirmRemove = signal(false);

  readonly m = computed(() => this.s.member(this.mid()));
  readonly b = computed(() => this.s.balanceOf(this.mid()));
  readonly expenses = computed(() => this.s.liveExpenses().filter((e) => e.splits.some((x) => x.member_id === this.mid()) || e.payers.some((p) => p.member_id === this.mid())));
  readonly settlements = computed(() => this.s.settlements().filter((t) => t.from_member_id === this.mid() || t.to_member_id === this.mid()));
  readonly withMe = computed(() => pairOutstanding(this.s.suggestions(), this.s.me()?.id ?? '', this.mid()));
  readonly hasHistory = computed(() => this.expenses().length > 0 || this.settlements().length > 0);

  ngOnInit(): void {
    void this.s.open(this.id());
  }

  init(n: string) {
    return initials(n);
  }

  contact(x: { phone: string | null; email: string | null }) {
    return [x.phone, x.email].filter(Boolean).join(' · ');
  }

  roleLabel(r: string) {
    return { admin: 'Trip admin', member: 'Member', guest: 'Guest' }[r] ?? r;
  }

  cat(c: Parameters<typeof category>[0]) {
    return category(c);
  }

  when(iso: string) {
    return dateTime(iso);
  }

  status(st: keyof typeof SETTLEMENT_LABEL) {
    return SETTLEMENT_LABEL[st];
  }

  paidHere(e: { payers: { member_id: string; amount_base: number }[] }) {
    return e.payers.find((p) => p.member_id === this.mid())?.amount_base ?? 0;
  }

  shareHere(e: { splits: { member_id: string; share_base: number }[] }) {
    return e.splits.find((x) => x.member_id === this.mid())?.share_base ?? 0;
  }

  async remove() {
    this.busy.set(true);
    const leaving = this.mid() === this.s.me()?.id;
    try {
      const r = await this.s.removeMember(this.mid());
      await this.toast.show(leaving ? 'You left the trip' : r.removed === 'soft' ? 'Removed. Their history is kept.' : 'Removed', 'success');
      await this.router.navigate(leaving ? ['/trips'] : ['/trips', this.id(), 'members'], { replaceUrl: true });
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
