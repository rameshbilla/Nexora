import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonFab, IonFabButton, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { TripStore } from '../state/trip.store';
import { effectiveStatus } from '../state/trips.service';
import { dateRange, STATUS_LABEL } from '../ui/format';
import { ExpensesTabComponent } from './tabs/expenses-tab.component';
import { MembersTabComponent } from './tabs/members-tab.component';
import { OverviewTabComponent } from './tabs/overview-tab.component';
import { SettleTabComponent } from './tabs/settle-tab.component';

export type TripTab = 'overview' | 'expenses' | 'members' | 'settle';

/** Trip dashboard shell: header, summary and the Overview / Expenses / Members / Settle Up tabs. */
@Component({
  selector: 'nx-trip',
  imports: [
    IonContent,
    IonIcon,
    IonFab,
    IonFabButton,
    IonRefresher,
    IonRefresherContent,
    RouterLink,
    BackHeaderComponent,
    EmptyStateComponent,
    ErrorStateComponent,
    SkeletonListComponent,
    OverviewTabComponent,
    ExpensesTabComponent,
    MembersTabComponent,
    SettleTabComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="pull($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header [title]="s.trip()?.name ?? 'Trip'" fallback="/trips">
        @if (s.trip()) {
          <a class="nx-icon-btn" [routerLink]="['/trips', id(), 'reports']" aria-label="Reports and export"><ion-icon name="pie-chart-outline"></ion-icon></a>
          <a class="nx-icon-btn" [routerLink]="['/trips', id(), 'settings']" aria-label="Trip settings"><ion-icon name="settings-outline"></ion-icon></a>
        }
      </nx-back-header>

      <main class="nx-page">
        @if (s.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="s.reload(true)">Retry</button></nx-error-state> }

        @if (s.loading() && !s.trip()) {
          <nx-skeleton-list [count]="5" />
        } @else if (s.trip(); as t) {
          <section class="nx-hero head">
            <div class="meta">
              <span>{{ t.destination || 'Trip' }} · {{ range(t.start_date, t.end_date) }}</span>
              <span class="pill">{{ label() }}</span>
            </div>
            <div class="nums">
              <div><span class="k">Total spent</span><span class="nx-amount v">{{ s.money(s.totalSpent()) }}</span></div>
              @if (s.myBalance(); as b) {
                <div><span class="k">{{ b.net > 0 ? 'You get back' : b.net < 0 ? 'You owe' : 'Your balance' }}</span>
                  <span class="nx-amount v" [class.pos]="b.net > 0" [class.neg]="b.net < 0">{{ b.net === 0 ? 'Settled' : s.money(abs(b.net)) }}</span></div>
              }
            </div>
            @if (t.status === 'archived') { <p class="arch"><ion-icon name="archive-outline"></ion-icon> Archived: read-only. Restore it in Settings to make changes.</p> }
          </section>

          @if (issues().length) {
            <div class="nx-banner warn" role="alert"><ion-icon name="warning-outline"></ion-icon>
              <span>{{ issues().length }} change{{ issues().length === 1 ? '' : 's' }} made offline could not be saved: {{ issues()[0].message }}</span></div>
          }

          <div class="nx-segment tabs" role="tablist" aria-label="Trip sections">
            @for (o of tabs; track o.value) {
              <button type="button" role="tab" [class.active]="tab() === o.value" [attr.aria-selected]="tab() === o.value" (click)="go(o.value)">{{ o.label }}</button>
            }
          </div>

          @switch (tab()) {
            @case ('overview') { <nx-trip-overview /> }
            @case ('expenses') { <nx-trip-expenses /> }
            @case ('members') { <nx-trip-members /> }
            @case ('settle') { <nx-trip-settle /> }
          }
        } @else if (!s.loading()) {
          <nx-empty-state icon="airplane-outline" title="Trip not found" text="It may have been deleted, or you're no longer a member." />
        }
      </main>

      @if (s.canEdit() && (tab() === 'overview' || tab() === 'expenses')) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end">
          <ion-fab-button [routerLink]="['/trips', id(), 'expenses', 'new']" aria-label="Add expense"><ion-icon name="add"></ion-icon></ion-fab-button>
        </ion-fab>
      }
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; gap: 12px; }
    .meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 13px; opacity: .92; }
    .pill { background: rgba(255,255,255,.18); border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 500; white-space: nowrap; }
    .nums { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .nums > div { display: flex; flex-direction: column; gap: 2px; }
    .nums > div + div { border-left: 1px solid rgba(255,255,255,.22); padding-left: 14px; }
    .k { font-size: 12.5px; opacity: .9; }
    .v { font-size: 22px; }
    .pos { color: #7dffc0; } .neg { color: #ffc2cc; }
    .arch { margin: 0; font-size: 12px; display: flex; gap: 6px; align-items: center; opacity: .9; }
    .tabs { position: sticky; top: 0; z-index: 5; background: var(--nx-bg); padding: 6px 0; }
    .tabs button { padding: 8px 10px; font-size: 13.5px; }
    ion-fab { margin-bottom: env(safe-area-inset-bottom, 0px); }
  `,
})
export class TripPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly location = inject(Location);
  readonly id = input.required<string>();
  /** Initial tab from the route (`/trips/:id/expenses` etc.). */
  readonly initialTab = input<TripTab>('overview');
  readonly tab = signal<TripTab>('overview');
  readonly abs = Math.abs;
  readonly tabs: { value: TripTab; label: string }[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'expenses', label: 'Expenses' },
    { value: 'members', label: 'Members' },
    { value: 'settle', label: 'Settle Up' },
  ];
  readonly label = computed(() => (this.s.trip() ? STATUS_LABEL[effectiveStatus(this.s.trip()!)] : ''));
  readonly issues = signal<{ message: string }[]>([]);

  ngOnInit(): void {
    this.tab.set(this.initialTab());
    void this.s.open(this.id()).then(() => this.issues.set(this.s.syncIssues()));
  }

  ionViewWillEnter(): void {
    if (this.s.tripId() === this.id()) void this.s.reload();
  }

  go(t: TripTab) {
    this.tab.set(t);
    this.location.replaceState(`/trips/${this.id()}${t === 'overview' ? '' : '/' + t}`);
  }

  range(a: string, b: string) {
    return dateRange(a, b);
  }

  async pull(ev: CustomEvent) {
    await this.s.reload();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
