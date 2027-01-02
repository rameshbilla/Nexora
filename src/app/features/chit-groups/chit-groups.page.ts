import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { chitReport, ChitGroupStatus, GROUP_STATUS } from '../../shared/domain/chit-group';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { ChitScreen } from './chit-ui';

type Show = 'all' | ChitGroupStatus;

/** Owner's chit groups: totals, lifting requests waiting, and every group. */
@Component({
  selector: 'nx-chit-groups',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Chit groups" fallback="/chits" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (!svc.loaded() && svc.loading()) { <nx-skeleton-list /> } @else if (svc.loaded()) {
          @let r = report();
          <section class="nx-hero" aria-label="Summary">
            <span class="k">Collected so far</span>
            <div class="v">{{ r.collected | inr }}</div>
            <div class="ct-split">
              <div><small>Pending now</small><b>{{ r.pending | inr }}</b></div><div><small>Overdue</small><b>{{ r.overdue | inr }}</b></div>
              <div><small>Active groups</small><b>{{ r.groups.active }} of {{ r.groups.total }}</b></div><div><small>Members in them</small><b>{{ r.members.active }}</b></div>
            </div>
          </section>
          <nav class="pt-acts three" aria-label="Chit tools">
            <a routerLink="/chit-groups/new"><ion-icon name="add-circle-outline" aria-hidden="true"></ion-icon>New group</a>
            <a routerLink="/chit-groups/requests"><ion-icon name="hand-left-outline" aria-hidden="true"></ion-icon>Requests@if (svc.waiting()) { <i class="n">{{ svc.waiting() }} new</i> }</a>
            <a routerLink="/chit-groups/reports"><ion-icon name="bar-chart-outline" aria-hidden="true"></ion-icon>Reports</a>
          </nav>
          @if (svc.groups().length) {
            <div class="nx-chips" role="group" aria-label="Show">
              @for (s of shows; track s.key) { <button type="button" [class.on]="show() === s.key" [attr.aria-pressed]="show() === s.key" (click)="show.set(s.key)">{{ s.label }}</button> }
            </div>
          }
          <div class="nx-list">
            @for (g of list(); track g.id) {
              <a class="nx-row" [routerLink]="['/chit-groups', g.id]">
                <span class="nx-tile blue"><ion-icon name="people-outline" aria-hidden="true"></ion-icon></span>
                <span class="body"><span class="title">{{ g.name }}</span><span class="sub">{{ g.code }} · {{ g.members.length }} of {{ g.members_count }} members</span><span class="sub">{{ g.installment | inr }} a month · from {{ g.start_date | shortDate }}</span></span>
                <span class="trail ct-trail"><span>{{ g.chit_value | inr }}</span><span [class]="'nx-pill ' + status[g.status].tone">{{ status[g.status].label }}</span></span>
              </a>
            } @empty {
              @if (svc.groups().length) { <nx-empty-state icon="filter-outline" title="No groups here" text="Choose another filter." /> }
              @else { <nx-empty-state icon="people-outline" title="No chit groups yet" text="A group here is a chit you run with members. It starts as a draft and collects nothing until you activate it." /> }
            }
          </div>
          <p class="hint center">Chits you pay into yourself are under <a class="link" routerLink="/chits">Chit Funds</a>.</p>
        }
      </main>
    </ion-content>
  `,
})
export class ChitGroupsPage extends ChitScreen {
  readonly status = GROUP_STATUS;
  readonly show = signal<Show>('all');
  readonly shows: { key: Show; label: string }[] = [{ key: 'all', label: 'All' }, { key: 'active', label: 'Active' }, { key: 'draft', label: 'Draft' }, { key: 'completed', label: 'Completed' }, { key: 'cancelled', label: 'Cancelled' }];
  readonly list = computed(() => this.svc.groups().filter((g) => this.show() === 'all' || g.status === this.show()));
  readonly report = computed(() => chitReport(this.svc.groups(), this.today, '0000-01-01', '9999-12-31'));

  ionViewWillEnter(): void {
    void this.svc.load();
  }
}
