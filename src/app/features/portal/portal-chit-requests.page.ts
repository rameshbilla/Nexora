import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { monthName, REQUEST_STATUS } from '../../shared/domain/chit-group';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { LongDatePipe } from '../../shared/ui/pipes';

import { BillConfirmComponent } from '../bills/manager/bills-ui';
import { PortalService } from './portal.service';

const OPEN = ['submitted', 'under_review', 'waitlisted'];

/** The member's own lifting requests in all their groups. */
@Component({
  selector: 'nx-portal-chit-requests',
  imports: [IonContent, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, LongDatePipe, BillConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="My requests" fallback="/portal/chits" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (!svc.loaded()) { @if (svc.loading()) { <nx-skeleton-list /> } } @else {
          @for (x of list(); track x.q.id) {
            <section class="nx-card stack"><div class="rowx"><span class="grow"><b class="nm">{{ x.month }}</b><small>{{ x.group.name }}</small></span><span [class]="'nx-pill ' + status[x.q.status].tone">{{ status[x.q.status].label }}</span></div>
              <dl class="nx-kv wide"><dt>Requested on</dt><dd>{{ x.q.created_at.slice(0, 10) | longDate }}</dd>@if (x.alt) { <dt>Second choice</dt><dd>{{ x.alt }}</dd> }<dt>Reason</dt><dd>{{ x.q.reason }}</dd>@if (x.q.remarks) { <dt>Remarks</dt><dd>{{ x.q.remarks }}</dd> } @if (x.q.decided_at) { <dt>Reviewed on</dt><dd>{{ x.q.decided_at.slice(0, 10) | longDate }}</dd> } @if (x.q.admin_remarks) { <dt>Foreman says</dt><dd>{{ x.q.admin_remarks }}</dd> }
                <dt>Final result</dt><dd>{{ x.q.final_result === 'selected' ? 'You were selected' : x.q.final_result === 'not_selected' ? 'Another member was selected' : 'Not decided yet' }}</dd></dl>
              @if (x.q.status === 'approved') { <p class="hint">Approved means your request was accepted for the scheme’s process. It is not the official result.</p> }
              @if (open.includes(x.q.status)) { <button class="nx-btn sm outline" type="button" (click)="asking.set(x.q.id)">Withdraw request</button> }</section>
          } @empty { <nx-empty-state icon="hand-left-outline" title="No requests yet" text="Open a chit group and choose a coming month to ask for."><a class="nx-btn sm" routerLink="/portal/chits">My chit groups</a></nx-empty-state> }
        }
      </main>
    </ion-content>
    @if (asking(); as id) { <nx-bill-confirm title="Withdraw this request?" text="The foreman will no longer consider it. You can ask again while the month is open." action="Withdraw" cancel="Keep it" [busy]="busy()" (confirmed)="withdraw(id)" (closed)="asking.set(null)" /> }
  `,
  styles: `.nm { font: 600 16px var(--nx-font-display); } small { display: block; font-size: 12.5px; color: var(--nx-muted); }`,
})
export class PortalChitRequestsPage {
  readonly svc = inject(PortalService);
  private readonly toast = inject(ToastService);
  readonly status = REQUEST_STATUS;
  readonly open: string[] = OPEN;
  readonly asking = signal<string | null>(null);
  readonly busy = signal(false);
  readonly list = computed(() => this.svc.overview().chits.flatMap((v) => v.chit.requests.map((q) => {
    const month = (id: string | null) => { const c = v.chit.cycles.find((x) => x.id === id); return c ? monthName(c.month) : ''; };
    return { q, group: v.chit.group, month: month(q.cycle_id), alt: month(q.alt_cycle_id) };
  })).sort((a, b) => b.q.created_at.localeCompare(a.q.created_at)));

  ionViewWillEnter(): void {
    if (this.svc.loaded()) void this.svc.load();
  }
  async withdraw(id: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.withdrawRequest(id);
      await this.toast.show('Request withdrawn', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.asking.set(null);
      this.busy.set(false);
    }
  }
  async refresh(ev: Event): Promise<void> {
    await this.svc.load();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
