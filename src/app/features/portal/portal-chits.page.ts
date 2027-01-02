import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { GROUP_STATUS, monthName } from '../../shared/domain/chit-group';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { PortalService } from './portal.service';

/** A member's chit dashboard: totals over all their groups, then each group. Read only. */
@Component({
  selector: 'nx-portal-chits',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="My chit groups" fallback="/portal" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (!svc.loaded()) { @if (svc.loading()) { <nx-skeleton-list /> } } @else {
          @let t = total();
          <section class="nx-hero" aria-label="My chits">
            <span class="k">{{ t.overdue ? 'To pay now, some of it overdue' : 'To pay now' }}</span><div class="v">{{ t.pending | inr }}</div>
            <div class="ct-split"><div><small>Total paid</small><b>{{ t.paid | inr }}</b></div><div><small>Overdue</small><b>{{ t.overdue | inr }}</b></div><div><small>Next due</small><b>{{ t.next | shortDate }}</b></div><div><small>My groups</small><b>{{ chits().length }}</b></div></div>
          </section>
          <nav class="pt-acts three" aria-label="Chit tools">
            <a routerLink="/portal/chit-requests"><ion-icon name="hand-left-outline" aria-hidden="true"></ion-icon>My requests</a>
            <a routerLink="/notifications"><ion-icon name="notifications-outline" aria-hidden="true"></ion-icon>Notifi&shy;cations</a>
            <a routerLink="/portal/settings"><ion-icon name="person-outline" aria-hidden="true"></ion-icon>My profile</a>
          </nav>
          @for (v of chits(); track v.chit.member.id) {
            @let g = v.chit.group;
            <a class="nx-card gr" [routerLink]="['/portal/chits', g.id]" [attr.aria-label]="g.name">
              <div class="rowx"><span class="grow"><b class="nm">{{ g.name }}</b><small>{{ g.code }} · {{ v.chit.member.full_name }}, {{ v.chit.member.member_code }}</small></span><span [class]="'nx-pill ' + (v.overdue ? 'bad' : status[g.status].tone)">{{ v.overdue ? 'Overdue' : status[g.status].label }}</span></div>
              <div class="track" role="img" [attr.aria-label]="v.paidCount + ' of ' + g.months + ' instalments paid'"><i [style.width.%]="(v.paidCount / g.months) * 100"></i></div>
              <dl><div><dt>Chit value</dt><dd>{{ g.chit_value | inr }}</dd></div><div><dt>Instalment</dt><dd>{{ g.installment | inr }}</dd></div><div><dt>Duration</dt><dd>{{ g.months }} months</dd></div><div><dt>Period</dt><dd>{{ month(g.start_date) }} to {{ month(g.end_date) }}</dd></div>
                <div><dt>Instalments paid</dt><dd>{{ v.paidCount }} of {{ g.months }}</dd></div><div><dt>Instalments left</dt><dd>{{ v.pendingCount }} of {{ g.months }}</dd></div><div><dt>Total paid</dt><dd class="ok">{{ v.totalPaid | inr }}</dd></div><div><dt>Pending now</dt><dd [class.late]="v.overdue">{{ v.pending | inr }}</dd></div><div><dt>Next due</dt><dd>{{ v.next ? (v.next.date | shortDate) : 'None' }}</dd></div><div><dt>My lifting</dt><dd>{{ v.lifted ? month(v.lifted.month) : 'Not yet' }}</dd></div></dl>
            </a>
          } @empty { <nx-empty-state icon="people-outline" title="No chit group yet" text="Your groups appear here when the foreman adds you and the chit starts." /> }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .gr { display: flex; flex-direction: column; gap: 12px; color: inherit; text-decoration: none; } .gr small { display: block; font-size: 12.5px; color: var(--nx-muted); } .nm { font: 600 16px var(--nx-font-display); }
    .track { height: 8px; border-radius: 99px; background: var(--nx-surface-2); overflow: hidden; } .track i { display: block; height: 100%; border-radius: inherit; background: var(--nx-primary); }
    dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; } dt { font-size: 12px; color: var(--nx-muted); } dd { margin: 0; font: 600 14px var(--nx-font-body); overflow-wrap: anywhere; } .ok { color: var(--nx-success); } .late { color: var(--nx-danger); }
  `,
})
export class PortalChitsPage {
  readonly svc = inject(PortalService);
  readonly status = GROUP_STATUS;
  readonly month = monthName;
  readonly chits = computed(() => this.svc.overview().chits);
  readonly total = computed(() => this.chits().reduce((s, v) => ({ pending: s.pending + v.pending, overdue: s.overdue + v.overdue, paid: s.paid + v.totalPaid, next: !v.next || (s.next && s.next <= v.next.date) ? s.next : v.next.date }), { pending: 0, overdue: 0, paid: 0, next: null as string | null }));

  ionViewWillEnter(): void {
    if (this.svc.loaded()) void this.svc.load();
  }
  async refresh(ev: Event): Promise<void> {
    await this.svc.load();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
