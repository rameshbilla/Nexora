import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { countText, sumInterest } from '../../shared/domain/lending-interest';
import { personReports, rateLabel } from '../../shared/domain/lending';
import { LendingKind } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { LendingShareComponent } from './lending-share.component';
import { LendingService } from './lending.service';

/** Person-wise report: every record with one person, and their totals. */
@Component({
  selector: 'nx-lending-person',
  imports: [LendingShareComponent, ThumbComponent, IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="report()?.name ?? 'Person'" fallback="/lending" />
      <main class="nx-page">
        @if (report(); as p) {
          <section class="nx-hero hero">
            <span class="lbl">{{ p.kind === 'lent' ? 'Still to collect from' : 'Still owed to' }} {{ p.name }}</span>
            <b class="big">{{ p.principalOutstanding + p.interestPending | inr }}</b>
            <div class="grid">
              <div class="wide"><span>Rate of interest</span><b>{{ rates() }}</b></div>
              <div><span>{{ p.kind === 'lent' ? 'Total lent' : 'Total borrowed' }}</span><b>{{ p.given | inr }}</b></div>
              <div><span>Principal {{ p.kind === 'lent' ? 'received' : 'repaid' }}</span><b>{{ p.principalReceived | inr }}</b></div>
              <div><span>Interest {{ p.kind === 'lent' ? 'received' : 'paid' }}</span><b>{{ p.interestReceived | inr }}</b></div>
              <div><span>Interest pending (full months)</span><b>{{ pendingInt().months | inr }}</b></div>
              @if (pendingInt().days) { <div class="wide"><span>Interest of running days (not added)</span><b>{{ pendingInt().days | inr }}</b></div> }
            </div>
            @if (p.overdue) { <span class="warn"><ion-icon name="alert-circle-outline"></ion-icon> {{ p.overdue | inr }} overdue</span> }
          </section>
          @if (p.mobile) { <a class="nx-btn outline sm call" [href]="'tel:' + p.mobile"><ion-icon name="call-outline"></ion-icon> Call {{ p.mobile }}</a> }
          @if (toAsk().length) { <button class="nx-btn outline sm" type="button" (click)="sharing.set(true)"><ion-icon name="logo-whatsapp"></ion-icon> Send interest details</button> }
          <div class="nx-section-head"><h2>Records</h2></div>
          <div class="nx-list">
            @for (i of items(); track i.rec.id) {
              <a class="nx-row" [routerLink]="['/lending', i.rec.id]">
                <nx-thumb [src]="photos.photoOf('lending_record', i.rec.id)"><span class="nx-tile violet"><ion-icon name="cash-outline"></ion-icon></span></nx-thumb>
                <span class="body">
                  <span class="title">{{ i.rec.principal | inr }} · {{ i.rec.start_date | shortDate }}</span>
                  <span class="sub">{{ rate(i.sum.state.rate_bps, i.rec.frequency) }}@if (i.rec.closed_on) { · settled }@else if (i.sum.nextDue) { · next {{ i.sum.nextDue | shortDate }} }</span>
                </span>
                <span class="trail">{{ i.sum.state.totalDue | inr }}
                  @if (i.int.months) { <small>{{ count(i.int.monthCount, 'month') }} int. {{ i.int.months | inr }}</small> }
                </span>
              </a>
            }
          </div>
          <a class="nx-btn" routerLink="/lending/new" [queryParams]="{ kind: p.kind, name: p.name, mobile: p.mobile }"><ion-icon name="add"></ion-icon> New record with {{ p.name }}</a>
        } @else if (!svc.loading()) {
          <nx-empty-state icon="people-outline" title="No records" text="Nothing is recorded for this person." />
        }
      </main>
      @if (sharing()) { <nx-lending-share [items]="toAsk()" (closed)="sharing.set(false)" /> }
    </ion-content>
  `,
  styles: `
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .lbl { font-size: 13px; opacity: .85; }
    .big { font: 700 28px var(--nx-font-display); }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .grid div { display: flex; flex-direction: column; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; }
    .grid .wide { grid-column: 1 / -1; }
    .trail small { display: block; font: 400 11px var(--nx-font-body); color: var(--nx-muted); }
    .grid span { font-size: 11.5px; opacity: .85; }
    .grid b { font: 600 14px var(--nx-font-display); }
    .warn { display: flex; gap: 6px; align-items: center; font-size: 13px; font-weight: 600; margin-top: 6px; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    a.nx-btn { text-decoration: none; }
  `,
})
export class LendingPersonPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(LendingService);
  readonly key = input.required<string>();
  readonly kind = input<LendingKind | undefined>(undefined);
  readonly rate = rateLabel;
  /** Latest loan first (start date, then when it was recorded). */
  readonly items = computed(() =>
    [...this.svc.ofPerson(this.key(), this.kind())].sort((a, b) => b.rec.start_date.localeCompare(a.rec.start_date) || b.rec.created_at.localeCompare(a.rec.created_at)),
  );
  readonly sharing = signal(false);
  /** Open loans given to this person, oldest first: what the interest message is about. */
  readonly toAsk = computed(() => this.items().filter((i) => i.rec.kind === 'lent' && i.sum.status !== 'settled').reverse());
  readonly count = countText;
  /** Rates in force on the open records (all of them when everything is settled). */
  readonly rates = computed(() => {
    const mine = this.items().filter((i) => i.rec.kind === this.report()?.kind);
    const open = mine.filter((i) => i.sum.status !== 'settled');
    return [...new Set((open.length ? open : mine).map((i) => rateLabel(i.sum.state.rate_bps, i.rec.frequency)))].join(' · ');
  });
  /** Of the records the totals are about (one kind: lent or borrowed). */
  readonly pendingInt = computed(() => sumInterest(this.items().filter((i) => i.rec.kind === this.report()?.kind).map((i) => i.int)));
  readonly report = computed(() => personReports(this.items())[0] ?? null);

  ngOnInit(): void {
    void this.svc.load().catch(() => undefined);
  }

  ionViewWillEnter(): void {
    void this.svc.load().catch(() => undefined);
  }
}
