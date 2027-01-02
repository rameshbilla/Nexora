import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { INSTALLMENT_STATUS_LABEL } from '../../shared/domain/chit';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { CustomersService } from '../customers/customers.service';
import { ChitsService } from './chits.service';

type Show = 'active' | 'completed' | 'all';

/** Chit Fund Manager dashboard: totals, upcoming instalments and every chit. */
@Component({
  selector: 'nx-chits',
  imports: [ThumbComponent, IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content></ion-refresher-content></ion-refresher>
      <nx-back-header title="Chit Funds" fallback="/tabs/home" />
      <main class="nx-page">
        <section class="nx-hero hero" aria-label="Summary">
          <span class="lbl">Monthly commitment</span>
          <b class="big">{{ d().monthlyCommitment | inr }}</b>
          <div class="grid">
            <div><span>Active chits</span><b>{{ d().active }}</b></div>
            <div><span>Total chit value</span><b>{{ d().totalValue | inr }}</b></div>
            <div><span>Instalments paid</span><b>{{ d().installmentsPaid }} · {{ d().amountPaid | inr }}</b></div>
            <div><span>Pending instalments</span><b>{{ d().pendingInstallments }}@if (d().overdue) { · {{ d().overdue }} overdue }</b></div>
          </div>
          <span class="foot">{{ d().completed }} completed {{ d().completed === 1 ? 'chit' : 'chits' }}</span>
        </section>

        @if (customers.isOwner()) {
          <a class="nx-card run" routerLink="/chit-groups"><span class="nx-tile blue"><ion-icon name="people-outline" aria-hidden="true"></ion-icon></span><span class="grow"><b>Chit groups you run</b><small>Members, collections, lifting requests and results</small></span><ion-icon name="chevron-forward" aria-hidden="true"></ion-icon></a>
        }

        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state>
        }

        @if (d().upcoming.length) {
          <div class="nx-section-head"><h2>Upcoming payments</h2></div>
          <div class="nx-list">
            @for (u of d().upcoming.slice(0, 6); track u.chit.id + u.row.month) {
              <a class="nx-row" [routerLink]="['/chits', u.chit.id]">
                <nx-thumb [src]="photos.photoOf('chit_fund', u.chit.id)"><span [class]="'nx-tile ' + (u.row.status === 'overdue' ? 'red' : u.row.status === 'due_soon' ? 'amber' : 'violet')"><ion-icon name="calendar-outline"></ion-icon></span></nx-thumb>
                <span class="body"><span class="title">{{ u.chit.name }}</span><span class="sub">Month {{ u.row.month }} · {{ u.row.due | shortDate }} · {{ statusLabel[u.row.status] }}</span></span>
                <span class="trail" [class.nx-out]="u.row.status === 'overdue'">{{ u.row.amountDue - u.row.paid | inr }}</span>
              </a>
            }
          </div>
        }

        <div class="nx-section-head"><h2>My chits</h2></div>
        <div class="tools">
          <div class="nx-field q"><ion-icon name="search-outline" aria-hidden="true"></ion-icon><input type="search" placeholder="Search name or organiser" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search chits" /></div>
          <div class="seg" role="radiogroup" aria-label="Show">
            @for (s of shows; track s.key) { <button type="button" role="radio" [class.on]="show() === s.key" [attr.aria-checked]="show() === s.key" (click)="show.set(s.key)">{{ s.label }}</button> }
          </div>
        </div>
        @if (svc.loading()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          <div class="nx-list">
            @for (c of list(); track c.id) {
              @let s = svc.summaries().get(c.id);
              <a class="nx-row chit" [routerLink]="['/chits', c.id]">
                <nx-thumb [src]="photos.photoOf('chit_fund', c.id)"><span class="nx-tile violet"><ion-icon name="people-outline"></ion-icon></span></nx-thumb>
                <span class="body">
                  <span class="title">{{ c.name }}</span>
                  <span class="sub">{{ c.organizer || 'Chit fund' }} · {{ c.chit_value | inr }} · {{ c.months }} months</span>
                  @if (s) {
                    <span class="bar"><i [style.width.%]="s.progress * 100"></i></span>
                    <span class="sub">{{ s.paidCount }}/{{ c.months }} paid@if (s.next) { · next {{ s.next.due | shortDate }} }@if (s.overdueCount) { · <em class="nx-out">{{ s.overdueCount }} overdue</em> }</span>
                  }
                </span>
                <span class="trail">{{ c.installment | inr }}<small>/month</small>@if (s?.completed) { <span class="nx-pill ok">Done</span> }</span>
              </a>
            } @empty {
              <nx-empty-state icon="people-outline" [title]="query() ? 'No matching chits' : 'No chits yet'" [text]="query() ? 'Try another name.' : 'Add a chit to track monthly instalments, dividends and your payout.'" />
            }
          </div>
        }
      </main>
      <a slot="fixed" class="fab" routerLink="/chits/new" aria-label="Add chit"><ion-icon name="add"></ion-icon></a>
    </ion-content>
  `,
  styles: `
    main { padding-bottom: 96px; }
    .run { display: flex; align-items: center; gap: 12px; color: inherit; text-decoration: none; } .run .grow { flex: 1; min-width: 0; } .run b { font: 600 15px var(--nx-font-display); } .run small { display: block; font-size: 12.5px; color: var(--nx-muted); }
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .lbl { font-size: 13px; opacity: .85; }
    .big { font: 700 28px var(--nx-font-display); }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
    .grid div { display: flex; flex-direction: column; gap: 2px; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .grid span { font-size: 11.5px; opacity: .85; }
    .grid b { font: 600 14px var(--nx-font-display); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .foot { font-size: 11.5px; opacity: .8; margin-top: 6px; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .tools { display: flex; flex-direction: column; gap: 8px; }
    .q { position: relative; }
    .q ion-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); }
    .q input { padding-left: 36px; }
    .seg { display: flex; gap: 6px; }
    .seg button { flex: 1; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 10px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .seg button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .chit .body { gap: 2px; }
    .bar { display: block; height: 6px; border-radius: 3px; background: var(--nx-surface-2); margin: 6px 0 2px; overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--nx-primary); border-radius: 3px; }
    .trail small { display: block; font: 400 11px var(--nx-font-body); color: var(--nx-muted); }
    .trail .nx-pill { margin-top: 4px; }
    em { font-style: normal; }
    .fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 28px; box-shadow: var(--nx-shadow-hero); text-decoration: none; }
  `,
})
export class ChitsPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(ChitsService);
  /** Only owners with customers run groups; the server decides who they are. */
  readonly customers = inject(CustomersService);
  readonly statusLabel = INSTALLMENT_STATUS_LABEL;
  readonly shows: { key: Show; label: string }[] = [
    { key: 'active', label: 'Active' },
    { key: 'completed', label: 'Completed' },
    { key: 'all', label: 'All' },
  ];
  readonly query = signal('');
  readonly show = signal<Show>('active');
  readonly d = this.svc.dashboard;
  readonly list = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.svc.chits().filter((c) => {
      const done = this.svc.summaries().get(c.id)?.completed ?? false;
      if (this.show() === 'active' && done) return false;
      if (this.show() === 'completed' && !done) return false;
      return !q || `${c.name} ${c.organizer}`.toLowerCase().includes(q);
    });
  });

  ngOnInit(): void {
    void this.load();
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  load(force = false): Promise<unknown> {
    return this.svc.load(force).catch(() => undefined);
  }

  async refresh(ev: Event): Promise<void> {
    await this.load(true);
    (ev.target as HTMLIonRefresherElement).complete();
  }
}
