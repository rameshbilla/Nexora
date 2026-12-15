import { ThumbComponent } from '../../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonFab, IonFabButton, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { formatMoney } from '../../../shared/domain/trip/money';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { TripCard, TripsService } from '../state/trips.service';
import { dateRange, STATUS_LABEL } from '../ui/format';

@Component({
  selector: 'nx-trips',
  imports: [ThumbComponent, IonContent, IonIcon, IonFab, IonFabButton, IonRefresher, IonRefresherContent, RouterLink, NgTemplateOutlet, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="pull($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Trip Expenses" fallback="/tabs/finance" />
      <main class="nx-page">
        <section class="nx-hero summary" aria-label="Across your active trips">
          <div><span class="k">You'll receive</span><span class="nx-amount v">{{ money(svc.totals().toReceive) }}</span></div>
          <div><span class="k">You owe</span><span class="nx-amount v">{{ money(svc.totals().toPay) }}</span></div>
          <p class="hint">Across your active trips, from recorded expenses and settlements</p>
        </section>

        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }

        @for (inv of svc.invitations(); track inv.invitation_id) {
          <section class="nx-card invite" aria-label="Trip invitation">
            <span class="nx-tile violet"><ion-icon name="mail-unread-outline"></ion-icon></span>
            <div class="body">
              <b>{{ inv.trip_name }}</b>
              <span class="nx-muted">{{ inv.invited_by_name }} invited you · {{ range(inv.start_date, inv.end_date) }}</span>
              <div class="nx-grid-2">
                <button class="nx-btn sm" type="button" (click)="respond(inv.invitation_id, true)" [disabled]="busy()">Join trip</button>
                <button class="nx-btn sm outline" type="button" (click)="respond(inv.invitation_id, false)" [disabled]="busy()">Decline</button>
              </div>
            </div>
          </section>
        }

        @if (svc.loading() && !svc.loaded()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          <div class="nx-section-head"><h2>Your trips</h2></div>
          <div class="list">
            @for (c of svc.active(); track c.trip.id) {
              <ng-container [ngTemplateOutlet]="card" [ngTemplateOutletContext]="{ $implicit: c }" />
            } @empty {
              <nx-empty-state icon="airplane-outline" title="No trips yet" text="Create a trip, add your friends and keep track of who paid what.">
                <a class="nx-btn sm" routerLink="/trips/new">Create a trip</a>
              </nx-empty-state>
            }
          </div>

          @if (svc.archived().length) {
            <button class="nx-section-head toggle" type="button" (click)="showArchived.set(!showArchived())" [attr.aria-expanded]="showArchived()">
              <h2>Archived ({{ svc.archived().length }})</h2><ion-icon [name]="showArchived() ? 'chevron-down' : 'chevron-forward'"></ion-icon>
            </button>
            @if (showArchived()) {
              <div class="list">
                @for (c of svc.archived(); track c.trip.id) { <ng-container [ngTemplateOutlet]="card" [ngTemplateOutletContext]="{ $implicit: c }" /> }
              </div>
            }
          }
        }

        <ng-template #card let-c>
          <a class="nx-card trip" [routerLink]="['/trips', c.trip.id]">
            <div class="row1">
              <nx-thumb [src]="c.trip.cover_path ? { bucket: 'trip-receipts', path: c.trip.cover_path, key: 'cover:' + c.trip.cover_path } : null"><span class="nx-tile" [class]="'nx-tile ' + tone(c)"><ion-icon name="airplane-outline"></ion-icon></span></nx-thumb>
              <span class="body">
                <b>{{ c.trip.name }}</b>
                <span class="nx-muted">{{ c.trip.destination ? c.trip.destination + ' · ' : '' }}{{ range(c.trip.start_date, c.trip.end_date) }}</span>
              </span>
              <span class="nx-pill" [class.ok]="c.status === 'ongoing'" [class.info]="c.status === 'upcoming'">{{ label(c.status) }}</span>
            </div>
            <div class="row2">
              <span><small>Total spent</small><b class="nx-amount">{{ money(c.total, c.trip.base_currency) }}</b></span>
              <span><small>{{ c.members }} people · {{ c.expenses }} expenses</small>
                <b class="nx-amount" [class.nx-in]="c.myNet > 0" [class.nx-out]="c.myNet < 0">{{ c.myNet === 0 ? 'Settled' : (c.myNet > 0 ? 'Get ' : 'Owe ') + money(abs(c.myNet), c.trip.base_currency) }}</b></span>
            </div>
          </a>
        </ng-template>
      </main>

      <ion-fab slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button routerLink="/trips/new" aria-label="Create trip"><ion-icon name="add"></ion-icon></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
  styles: `
    .summary { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .summary > div { display: flex; flex-direction: column; gap: 2px; }
    .summary > div + div { border-left: 1px solid rgba(255,255,255,.22); padding-left: 14px; }
    .k { font-size: 12.5px; opacity: .9; }
    .v { font-size: 22px; }
    .hint { grid-column: 1 / -1; margin: 0; font-size: 11px; opacity: .75; }
    .invite { display: flex; gap: 12px; align-items: flex-start; }
    .invite .body { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0; }
    .invite .nx-muted { font-size: 12.5px; }
    .list { display: flex; flex-direction: column; gap: 12px; }
    .trip { display: flex; flex-direction: column; gap: 12px; text-decoration: none; color: inherit; }
    .row1 { display: flex; gap: 12px; align-items: center; }
    .row1 .body { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
    .row1 .body b { font-size: 15.5px; }
    .row1 .nx-muted { font-size: 12.5px; }
    .row2 { display: flex; justify-content: space-between; gap: 12px; padding-top: 10px; border-top: 1px solid var(--nx-line); }
    .row2 span { display: flex; flex-direction: column; gap: 2px; }
    .row2 span + span { text-align: right; }
    .row2 small { font-size: 11.5px; color: var(--nx-muted); }
    .row2 b { font-size: 15px; }
    .toggle { width: 100%; background: none; border: 0; padding: 0; cursor: pointer; color: inherit; font: inherit; }
    .toggle ion-icon { color: var(--nx-muted); }
    ion-fab { margin-bottom: env(safe-area-inset-bottom, 0px); }
  `,
})
export class TripsPage implements OnInit {
  readonly svc = inject(TripsService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly showArchived = signal(false);
  readonly busy = signal(false);
  readonly abs = Math.abs;

  ngOnInit(): void {
    void this.svc.load();
  }

  ionViewWillEnter(): void {
    if (this.svc.loaded()) void this.svc.load();
  }

  money(v: number, cur = 'INR') {
    return formatMoney(v, cur);
  }

  range(a: string, b: string) {
    return dateRange(a, b);
  }

  label(s: TripCard['status']) {
    return STATUS_LABEL[s];
  }

  tone(c: TripCard) {
    return { ongoing: 'green', upcoming: 'blue', completed: 'violet', archived: 'amber' }[c.status];
  }

  async respond(id: string, accept: boolean) {
    this.busy.set(true);
    try {
      const r = await this.svc.respond(id, accept);
      if (accept) await this.router.navigate(['/trips', r.trip_id]);
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async pull(ev: CustomEvent) {
    await this.svc.load();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
