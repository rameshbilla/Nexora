import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { CHIT_PAY_LABEL, DUE_LABEL, eligibilityText, GROUP_STATUS, METHOD_NAME, monthName, PortalChitCycle, REQUEST_STATUS, rulesText, SCHEME_LABEL } from '../../shared/domain/chit-group';
import { todayIso } from '../../shared/domain/day-math';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe, ShortDatePipe } from '../../shared/ui/pipes';
import { keepTabInView } from '../../shared/ui/tab-in-view';
import { PortalFilesService } from './portal-files.service';
import { PortalService } from './portal.service';
import { ReceiptSheetComponent } from './receipt-sheet.component';

type Tab = 'details' | 'payments' | 'history' | 'upcoming';
const TABS: { key: Tab; label: string }[] = [{ key: 'details', label: 'Details' }, { key: 'payments', label: 'Instalments' }, { key: 'history', label: 'Lifting history' }, { key: 'upcoming', label: 'Upcoming' }];

/** One chit group as its member sees it. Everything here is read only. */
@Component({
  selector: 'nx-portal-chit',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, LongDatePipe, ShortDatePipe, ReceiptSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header [title]="v()?.chit?.group?.name ?? 'Chit group'" fallback="/portal/chits" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (v(); as x) {
          @let g = x.chit.group;
          @let m = x.chit.member;
          <section class="nx-hero" aria-label="Summary"><div class="rowx"><span class="k grow">{{ x.overdue ? 'To pay now, ' + (x.overdue | inr) + ' overdue' : 'To pay now' }}</span><span class="chip">{{ status[g.status].label }}</span></div><div class="v">{{ x.pending | inr }}</div>
            <div class="bar" role="img" [attr.aria-label]="x.paidCount + ' of ' + g.months + ' instalments paid'"><i [style.width.%]="(x.paidCount / g.months) * 100"></i></div>
            <div class="ct-split"><div><small>Paid</small><b>{{ x.paidCount }} of {{ g.months }}</b></div><div><small>Total paid</small><b>{{ x.totalPaid | inr }}</b></div><div><small>Next due</small><b>{{ x.next ? (x.next.date | shortDate) : 'None' }}</b></div><div><small>Left until the end</small><b>{{ x.remaining | inr }}</b></div></div></section>
          <div class="nx-chips" role="tablist">@for (t of tabs; track t.key) { <button type="button" role="tab" [class.on]="show() === t.key" [attr.aria-selected]="show() === t.key" (click)="show.set(t.key)">{{ t.label }}</button> }</div>

          @switch (show()) {
            @case ('details') {
              <section class="nx-card"><dl class="nx-kv wide"><dt>Name</dt><dd>{{ m.full_name }}</dd><dt>Member ID</dt><dd>{{ m.member_code }}</dd><dt>Member number</dt><dd>{{ m.member_no }}</dd><dt>Joined</dt><dd>{{ m.joined_on | longDate }}</dd><dt>Group code</dt><dd>{{ g.code }}</dd><dt>Chit value</dt><dd>{{ g.chit_value | inr }}</dd><dt>Instalment</dt><dd>{{ g.installment | inr }} a month</dd><dt>Members</dt><dd>{{ g.members_count }}</dd><dt>Duration</dt><dd>{{ g.months }} months</dd><dt>Starts</dt><dd>{{ g.start_date | longDate }}</dd><dt>Ends</dt><dd>{{ g.end_date | longDate }}</dd><dt>Due day</dt><dd>{{ g.due_day }} of each month</dd>
                @if (g.foreman_name) { <dt>Foreman</dt><dd>{{ g.foreman_name }}</dd> } @if (g.reg_status === 'registered') { <dt>Registration</dt><dd>{{ g.reg_number }}, {{ g.reg_authority }}</dd> }</dl>@if (g.description) { <p class="ct-terms top">{{ g.description }}</p> }</section>
              <section class="nx-card stack"><h2>Can I ask to lift?</h2>
                @if (x.lifted) { <p class="tx">You lifted this chit in {{ month(x.lifted.month) }}.</p> }
                @else if (x.open.length) { <p class="tx">Yes. {{ x.open.length }} coming month{{ x.open.length === 1 ? ' is' : 's are' }} open for requests.</p><a class="nx-btn sm" [routerLink]="['/portal/chits', g.id, 'request']"><ion-icon name="hand-left-outline"></ion-icon> Request lifting</a> }
                @else { <p class="tx">Not now. {{ why() }}</p> }
                <ul class="ct-ul" data-no-count>@for (t of eligible(); track $index) { <li>{{ t }}</li> }</ul></section>
              <section class="nx-card stack" data-no-count><h2>Scheme rules</h2><p class="hint">{{ scheme[g.rules.scheme_type] }}</p><ul class="ct-ul">@for (t of rules(); track $index) { <li>{{ t }}</li> }</ul></section>
              <section class="nx-card stack"><h2>Terms and conditions</h2><p class="ct-terms">{{ g.terms }}</p></section>
            }
            @case ('payments') {
              <div class="nx-grid-2"><div class="nx-field"><label for="pc-y">Year</label><select id="pc-y" (change)="year.set($any($event.target).value)"><option value="">All</option>@for (y of years(); track y) { <option [value]="y" [selected]="y === year()">{{ y }}</option> }</select></div>
                <div class="nx-field"><label for="pc-m">Month</label><select id="pc-m" (change)="mon.set($any($event.target).value)"><option value="">All</option>@for (n of names; track n) { <option [value]="('0' + ($index + 1)).slice(-2)" [selected]="('0' + ($index + 1)).slice(-2) === mon()">{{ n }}</option> }</select></div></div>
              <div class="nx-list">@for (r of months(); track r.c.id) {
                <div class="nx-row top"><span class="nx-tile blue"><b>{{ r.c.month_no }}</b></span><span class="body"><span class="title">{{ month(r.c.month) }}</span><span class="sub">Due {{ r.c.due_date | shortDate }} · {{ r.c.due | inr }}@if (r.c.dividend) { (after {{ r.c.dividend | inr }} dividend) }</span><span class="sub">Paid {{ r.c.paid | inr }}@if (r.left) {, {{ r.left | inr }} left }</span>
                  @for (p of paymentsOf(r.c.id); track p.id) { <span class="sub pay"><span [class.strike]="p.status === 'reversed'">{{ p.amount | inr }}, {{ p.paid_on | shortDate }}, {{ how[p.method] }}{{ p.reference ? ', ref ' + p.reference : '' }}</span>@if (p.status === 'active') { <button type="button" class="link" (click)="receipt.set(p.id)">Receipt</button> } @else { Reversed: {{ p.reversal_reason }} }</span> }</span>
                  <span class="trail"><span [class]="'nx-pill ' + state[r.state].tone">{{ state[r.state].label }}</span></span></div>
              } @empty { <nx-empty-state icon="receipt-outline" title="Nothing in this month" /> }</div>
              <div class="pt-btns"><button class="nx-btn sm" type="button" [disabled]="files.busy()" (click)="files.chitStatement(x, owner(), 'save')"><ion-icon name="download-outline"></ion-icon> Statement PDF</button><button class="nx-btn sm outline" type="button" [disabled]="files.busy()" (click)="files.chitStatement(x, owner(), 'share')"><ion-icon name="share-social-outline"></ion-icon> Share</button></div>
            }
            @case ('history') {
              <div class="nx-list">@for (c of past(); track c.id) {
                @let r = c.result;
                <div class="nx-row top"><span [class]="'nx-tile ' + (r ? 'green' : 'orange')"><ion-icon [name]="r ? 'trophy-outline' : 'time-outline'" aria-hidden="true"></ion-icon></span><span class="body"><span class="title">{{ month(c.month) }}</span>
                  @if (r) { <span class="sub"><b>{{ r.name }}</b>{{ r.mine ? ' (you)' : '' }}, member {{ r.member_no }}</span><span class="sub">{{ r.result_date | longDate }} · {{ method[r.method] }}</span><span class="sub">Discount {{ r.discount | inr }} · dividend {{ r.dividend_each | inr }} each</span><span class="sub">Final payout <b>{{ r.net_payout | inr }}</b></span>@if (r.corrected_at) { <span class="sub">Corrected on {{ r.corrected_at.slice(0, 10) | shortDate }}</span> }
                    @if (r.mine) { <span class="sub">{{ r.payout_status === 'paid' ? 'Paid to you on ' + (r.payout_date | longDate) + (r.payout_reference ? ', ref ' + r.payout_reference : '') : 'Your payout is not marked as paid yet' }}</span> } }
                  @else { <span class="sub">The result is not published yet.</span> }</span><span class="trail"><span [class]="'nx-pill ' + (r ? 'ok' : 'warn')">{{ r ? 'Finalized' : 'Awaited' }}</span></span></div>
              } @empty { <nx-empty-state icon="trophy-outline" title="No lifting yet" text="Official results appear here once they are published." /> }</div>
            }
            @case ('upcoming') {
              @if (x.open.length) { <a class="nx-btn" [routerLink]="['/portal/chits', g.id, 'request']"><ion-icon name="hand-left-outline"></ion-icon> Request lifting</a> }
              <div class="nx-list">@for (c of coming(); track c.id) {
                @let q = myRequest(c.id);
                <div class="nx-row top"><span class="nx-tile blue"><b>{{ c.month_no }}</b></span><span class="body"><span class="title">{{ month(c.month) }}</span><span class="sub">Lifting {{ c.auction_date | longDate }}</span>
                  @if (c.chosen && c.selection === 'confirmed') { <span class="sub"><b>{{ c.chosen.name }}</b>{{ c.chosen.mine ? ' (you)' : '' }}, officially confirmed</span> }
                  @else if (c.chosen) { <span class="sub">Planned in the rotation: <b>{{ c.chosen.name }}</b>{{ c.chosen.mine ? ' (you)' : '' }}. Not the official result.</span> }
                  @else { <span class="sub">{{ g.rules.scheme_type === 'rotation' ? 'Not yet confirmed' : 'To be decided' }}</span> }
                  @if (q) { <span class="sub">Your request: {{ asked[q.status].label.toLowerCase() }}</span> } @else if (c.block) { <span class="sub">{{ c.block }}</span> }</span>
                  <span class="trail ct-trail"><span [class]="'nx-pill ' + (c.selection === 'confirmed' ? 'ok' : c.selection === 'planned' ? 'info' : 'off')">{{ c.selection === 'confirmed' ? 'Confirmed' : c.selection === 'planned' ? 'Planned' : 'Open' }}</span>@if (!c.block && !q) { <a class="link" [routerLink]="['/portal/chits', g.id, 'request']" [queryParams]="{ month: c.id }">Request</a> }</span></div>
              } @empty { <nx-empty-state icon="calendar-outline" title="No months left" /> }</div>
            }
          }
        } @else if (!svc.loaded()) { @if (svc.loading()) { <nx-skeleton-list /> } } @else if (!svc.error()) { <nx-empty-state icon="people-outline" title="Chit group not found" text="It is not linked to your account." /> }
      </main>
    </ion-content>
    @if (receipt(); as r) { <nx-receipt-sheet kind="chit" [paymentId]="r" (closed)="receipt.set(null)" /> }
  `,
  styles: `.top { align-items: flex-start; } p.top { margin-top: 12px; } .tx { font-size: 14px; } .pay { display: flex; gap: 10px; flex-wrap: wrap; } .strike { text-decoration: line-through; } .nx-row { cursor: default; } .bar { margin-top: 10px; }`,
})
export class PortalChitPage {
  readonly svc = inject(PortalService);
  readonly files = inject(PortalFilesService);
  readonly id = input('');
  readonly tab = input<string>();
  readonly tabs = TABS;
  readonly names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  readonly status = GROUP_STATUS;
  readonly scheme = SCHEME_LABEL;
  readonly method = METHOD_NAME;
  readonly how = CHIT_PAY_LABEL;
  readonly state = DUE_LABEL;
  readonly asked = REQUEST_STATUS;
  readonly month = monthName;
  readonly show = linkedSignal<Tab>(() => TABS.find((t) => t.key === this.tab())?.key ?? 'details');
  readonly receipt = signal<string | null>(null);
  readonly year = signal('');
  readonly mon = signal('');

  readonly v = computed(() => this.svc.chit(this.id()));
  readonly owner = computed(() => this.svc.customerOf(this.id())?.owner.name ?? '');
  readonly rules = computed(() => rulesText(this.v()!.chit.group.rules));
  readonly eligible = computed(() => eligibilityText(this.v()!.chit.group.rules));
  readonly years = computed(() => [...new Set((this.v()?.chit.cycles ?? []).map((c) => c.month.slice(0, 4)))]);
  readonly months = computed(() => (this.v()?.months ?? []).filter((r) => (!this.year() || r.c.month.startsWith(this.year())) && (!this.mon() || r.c.month.slice(5, 7) === this.mon())));
  private isPast(c: PortalChitCycle): boolean { return !!c.result || c.auction_date < todayIso(); }
  readonly past = computed(() => (this.v()?.chit.cycles ?? []).filter((c) => this.isPast(c)).reverse());
  readonly coming = computed(() => (this.v()?.chit.cycles ?? []).filter((c) => !this.isPast(c)));
  /** The reason the latest coming month gives: it is the one least affected by dates. */
  readonly why = computed(() => this.coming().at(-1)?.block ?? 'No months are left.');

  constructor() {
    keepTabInView(this.show, this.v);
  }
  ionViewWillEnter(): void {
    if (this.svc.loaded()) void this.svc.load();
  }
  paymentsOf(cycle: string) { return this.v()!.chit.payments.filter((p) => p.cycle_id === cycle); }
  myRequest(cycle: string) { return this.v()!.chit.requests.find((q) => q.cycle_id === cycle && q.status !== 'withdrawn'); }
  async refresh(ev: Event): Promise<void> {
    await this.svc.load();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
