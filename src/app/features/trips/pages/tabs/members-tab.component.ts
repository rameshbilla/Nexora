import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { TripStore } from '../../state/trip.store';
import { initials } from '../../ui/format';

@Component({
  selector: 'nx-trip-members',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (s.isAdmin() && s.canEdit()) {
      <a class="nx-btn outline add" [routerLink]="['/trips', s.tripId(), 'members', 'add']"><ion-icon name="person-add-outline"></ion-icon> Add people</a>
    }

    <section class="nx-card table-card" aria-label="Balances">
      <table>
        <caption>Who paid, who shared, and where everyone stands</caption>
        <thead><tr><th scope="col">Member</th><th scope="col">Paid</th><th scope="col">Share</th><th scope="col">Balance</th></tr></thead>
        <tbody>
          @for (r of rows(); track r.id) {
            <tr [class.removed]="r.status === 'removed'">
              <th scope="row">{{ r.name }}</th>
              <td>{{ s.money(r.b.paid) }}</td>
              <td>{{ s.money(r.b.share) }}</td>
              <td [class.nx-in]="r.b.net > 0" [class.nx-out]="r.b.net < 0">{{ r.b.net > 0 ? '+' : r.b.net < 0 ? '−' : '' }}{{ s.money(abs(r.b.net)) }}</td>
            </tr>
          }
        </tbody>
        <tfoot><tr><th scope="row">Total</th><td>{{ s.money(totals().paid) }}</td><td>{{ s.money(totals().share) }}</td><td>{{ s.money(0) }}</td></tr></tfoot>
      </table>
      <p class="nx-muted note">Balance = paid − share + reimbursements paid − reimbursements received. Positive: gets money back. It always totals zero.</p>
    </section>

    <div class="list">
      @for (r of rows(); track r.id) {
        <a class="nx-card member" [routerLink]="['/trips', s.tripId(), 'members', r.id]" [class.removed]="r.status === 'removed'">
          <div class="top">
            <span class="av">{{ init(r.name) }}</span>
            <span class="body">
              <b>{{ r.name }}</b>
              <span class="nx-muted">{{ roleLabel(r.role) }}{{ r.status === 'invited' ? ' · invitation sent' : r.status === 'removed' ? ' · removed (history kept)' : '' }}</span>
            </span>
            <span class="net" [class.nx-in]="r.b.net > 0" [class.nx-out]="r.b.net < 0">
              <small>{{ r.b.net > 0 ? 'gets back' : r.b.net < 0 ? 'owes' : 'settled' }}</small>
              <b class="nx-amount">{{ s.money(abs(r.b.net)) }}</b>
            </span>
          </div>
          <dl class="grid">
            <div><dt>Shared expenses</dt><dd>{{ r.count }}</dd></div>
            <div><dt>Paid</dt><dd>{{ s.money(r.b.paid) }}</dd></div>
            <div><dt>Share</dt><dd>{{ s.money(r.b.share) }}</dd></div>
            <div><dt>Settled</dt><dd>{{ s.money(r.b.settledOut - r.b.settledIn) }}</dd></div>
            <div><dt>To receive</dt><dd class="nx-in">{{ s.money(max0(r.b.net)) }}</dd></div>
            <div><dt>To pay</dt><dd class="nx-out">{{ s.money(max0(-r.b.net)) }}</dd></div>
          </dl>
          @if (r.b.pendingIn || r.b.pendingOut || r.b.unpaidShare) {
            <p class="pend nx-muted">
              @if (r.b.pendingOut) { {{ s.money(r.b.pendingOut) }} sent, waiting for confirmation. }
              @if (r.b.pendingIn) { {{ s.money(r.b.pendingIn) }} to confirm as received. }
              @if (r.b.unpaidShare) { {{ s.money(r.b.unpaidShare) }} share of unpaid expenses. }
            </p>
          }
        </a>
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; padding-bottom: 24px; }
    .add { height: 44px; }
    .table-card { padding: 14px 12px; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
    caption { text-align: left; font: 600 14px var(--nx-font-display); margin-bottom: 8px; }
    th, td { padding: 8px 4px; text-align: right; border-bottom: 1px solid var(--nx-line); white-space: nowrap; }
    th:first-child { text-align: left; max-width: 110px; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
    thead th { font-size: 11.5px; color: var(--nx-muted); font-weight: 500; }
    tfoot th, tfoot td { font-weight: 600; border-bottom: 0; }
    tr.removed th { color: var(--nx-muted); text-decoration: line-through; }
    .note { font-size: 11.5px; margin: 8px 0 0; }
    .list { display: flex; flex-direction: column; gap: 10px; }
    .member { display: flex; flex-direction: column; gap: 10px; text-decoration: none; color: inherit; }
    .member.removed { opacity: .7; }
    .top { display: flex; gap: 12px; align-items: center; }
    .av { width: 40px; height: 40px; border-radius: 50%; background: var(--nx-primary-soft); color: var(--nx-primary); display: grid; place-items: center; font-weight: 600; flex: none; }
    .top .body { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
    .top .nx-muted { font-size: 12px; }
    .net { display: flex; flex-direction: column; align-items: flex-end; }
    .net small { font-size: 11px; }
    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0; }
    .grid div { background: var(--nx-surface-2); border-radius: 10px; padding: 7px 8px; min-width: 0; }
    dt { font-size: 10.5px; color: var(--nx-muted); }
    dd { margin: 2px 0 0; font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .pend { margin: 0; font-size: 12px; }
  `,
})
export class MembersTabComponent {
  readonly s = inject(TripStore);
  readonly abs = Math.abs;

  readonly rows = computed(() => {
    const expenses = this.s.liveExpenses();
    return this.s.members().map((m) => ({
      id: m.id,
      name: this.s.name(m.id),
      role: m.role,
      status: m.status,
      count: expenses.filter((e) => e.splits.some((x) => x.member_id === m.id)).length,
      b: this.s.balanceOf(m.id) ?? { memberId: m.id, paid: 0, share: 0, settledOut: 0, settledIn: 0, net: 0, pendingIn: 0, pendingOut: 0, unpaidShare: 0 },
    }));
  });

  readonly totals = computed(() => this.rows().reduce((t, r) => ({ paid: t.paid + r.b.paid, share: t.share + r.b.share }), { paid: 0, share: 0 }));

  init(n: string) {
    return initials(n);
  }

  roleLabel(r: string) {
    return { admin: 'Trip admin', member: 'Member', guest: 'Guest' }[r] ?? r;
  }

  max0(v: number) {
    return Math.max(0, v);
  }
}
