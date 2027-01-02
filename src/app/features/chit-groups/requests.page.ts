import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ChitRequestStatus, dueRows, REQUEST_STATUS } from '../../shared/domain/chit-group';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { ChitScreen } from './chit-ui';

type Show = 'all' | ChitRequestStatus;

/** Every lifting request: totals, filters, and one sheet to review and decide. Approving is not allotting. */
@Component({
  selector: 'nx-chit-requests',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe, FinSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Lifting requests" fallback="/chit-groups" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        <section class="totals" aria-label="Totals">@for (t of tiles(); track t.key) { <button type="button" class="nx-card" [class.on]="show() === t.key" [attr.aria-pressed]="show() === t.key" (click)="show.set(t.key)"><b>{{ t.n }}</b><span>{{ t.label }}</span></button> }</section>
        @if (svc.groups().length > 1) { <div class="nx-field"><label for="rq-g">Chit group</label><select id="rq-g" (change)="group.set(val($event))"><option value="">All groups</option>@for (g of svc.groups(); track g.id) { <option [value]="g.id" [selected]="g.id === group()">{{ g.name }}</option> }</select></div> }
        @if (!svc.loaded() && svc.loading()) { <nx-skeleton-list /> } @else {
          <div class="nx-list">@for (x of list(); track x.q.id) {
            <button type="button" class="nx-row rowbtn" (click)="open.set(x.q.id)"><span class="nx-tile blue"><b>{{ x.m.member_no }}</b></span>
              <span class="body"><span class="title">{{ x.m.full_name }}</span><span class="sub">{{ x.m.member_code }} · {{ x.g.name }}</span><span class="sub">For <b>{{ month(x.c.month) }}</b>, asked {{ x.q.created_at.slice(0, 10) | shortDate }}</span></span>
              <span class="trail ct-trail"><span [class]="'nx-pill ' + status[x.q.status].tone">{{ status[x.q.status].label }}</span>@if (x.live) { <small [class.bad]="x.q.block">{{ x.q.block ? 'Not eligible' : 'Eligible' }}</small> }</span></button>
          } @empty { <nx-empty-state icon="hand-left-outline" title="No requests" text="Members with a login can ask to lift in a coming month." /> }</div>
        }
      </main>
    </ion-content>
    @if (now(); as x) {
      <nx-fin-sheet title="Lifting request" (closed)="close()">
        <dl class="nx-kv wide" data-no-count><dt>Member</dt><dd>{{ x.m.full_name }} ({{ x.m.member_code }})</dd><dt>Group</dt><dd>{{ x.g.name }}</dd><dt>Month asked</dt><dd>{{ month(x.c.month) }}</dd>@if (x.alt) { <dt>Second choice</dt><dd>{{ month(x.alt.month) }}</dd> }<dt>Reason</dt><dd>{{ x.q.reason }}</dd>@if (x.q.remarks) { <dt>Remarks</dt><dd>{{ x.q.remarks }}</dd> }<dt>Status</dt><dd>{{ status[x.q.status].label }}{{ x.q.final_result ? (x.q.final_result === 'selected' ? ': selected' : ': not selected') : '' }}</dd>
          <dt>Paid</dt><dd>{{ x.paid }} instalments</dd><dt>Overdue</dt><dd>{{ x.late | inr }}</dd><dt>Lifted before</dt><dd>{{ x.won ? 'Yes, ' + month(x.won) : 'No' }}</dd></dl>
        @if (x.live) { <div [class]="'nx-banner ' + (x.q.block ? 'warn' : 'info')"><ion-icon [name]="x.q.block ? 'alert-circle-outline' : 'checkmark-circle-outline'"></ion-icon><span>{{ x.q.block ? 'Not eligible now: ' + x.q.block : 'Meets the eligibility rules of this group.' }}</span></div> }
        <div class="rowx"><a class="link" [routerLink]="['/chit-groups', x.g.id, 'members', x.m.id]" (click)="close()">Payment history</a> <a class="link" [routerLink]="['/chit-groups', x.g.id]" [queryParams]="{ tab: 'lifting' }" (click)="close()">Lifting history</a></div>
        @if (x.live) {
          <div class="nx-field"><label for="rq-rem">Remarks (the member sees them)</label><textarea id="rq-rem" rows="2" maxlength="500" [value]="remarks()" (input)="remarks.set(val($event))"></textarea></div>
          @if (error(); as e) { <p class="bad" role="alert">{{ e }}</p> }
          <div class="nx-grid-2">
            @if (x.q.status !== 'under_review') { <button class="nx-btn sm outline" type="button" [disabled]="busy()" (click)="decide(x.q.id, 'under_review')">Under review</button> }
            @if (x.q.status !== 'waitlisted') { <button class="nx-btn sm outline" type="button" [disabled]="busy()" (click)="decide(x.q.id, 'waitlisted')">Waitlist</button> }
            @if (x.q.status !== 'rejected') { <button class="nx-btn sm danger" type="button" [disabled]="busy()" (click)="decide(x.q.id, 'rejected')">Reject</button> }
            @if (x.q.status !== 'approved') { <button class="nx-btn sm" type="button" [disabled]="busy() || !!x.q.block" (click)="decide(x.q.id, 'approved')">Approve</button> }
          </div>
          <p class="t">Approving the request does not allot the month. Confirm the member in the schedule, or publish the official result, separately.</p>
        } @else if (x.q.admin_remarks) { <p class="t">Your remarks: {{ x.q.admin_remarks }}</p> }
      </nx-fin-sheet>
    }
  `,
  styles: `
    .totals { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .totals button { border: 1.5px solid transparent; padding: 10px 4px; text-align: center; color: inherit; font: inherit; cursor: pointer; } .totals button.on { border-color: var(--nx-primary); }
    .totals b { display: block; font: 700 19px var(--nx-font-display); } .totals span { font-size: 12px; color: var(--nx-muted); }
    .rowbtn { width: 100%; border: 0; font: inherit; color: inherit; text-align: left; } small { font-size: 11.5px; color: var(--nx-muted); } .bad { color: var(--nx-danger); } p.bad { margin: 0; font-size: 13.5px; } .t { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    .rowx { display: flex; gap: 18px; } .link { color: var(--nx-primary); font: 600 13px var(--nx-font-body); text-decoration: none; }
  `,
})
export class ChitRequestsPage extends ChitScreen {
  /** A request to open at once, from a member's page. */
  readonly openId = input<string | undefined>(undefined, { alias: 'open' });
  readonly status = REQUEST_STATUS;
  readonly show = signal<Show>('all');
  readonly group = signal('');
  readonly open = linkedSignal<string | null>(() => this.openId() ?? null);

  private readonly rows = computed(() => this.svc.groups().filter((g) => !this.group() || g.id === this.group()).flatMap((g) => g.requests.map((q) => ({ g, q, m: g.members.find((m) => m.id === q.member_id)!, c: g.cycles.find((c) => c.id === q.cycle_id)!, live: q.status !== 'withdrawn' && q.status !== 'finalized' })))
    .sort((a, b) => b.q.created_at.localeCompare(a.q.created_at)));
  readonly list = computed(() => this.rows().filter((x) => this.show() === 'all' || x.q.status === this.show()));
  readonly tiles = computed(() => {
    const n = (s: ChitRequestStatus) => this.rows().filter((x) => x.q.status === s).length;
    return [{ key: 'all' as Show, label: 'Total', n: this.rows().length }, { key: 'submitted' as Show, label: 'Pending', n: n('submitted') }, { key: 'under_review' as Show, label: 'Under review', n: n('under_review') }, { key: 'approved' as Show, label: 'Approved', n: n('approved') }, { key: 'rejected' as Show, label: 'Rejected', n: n('rejected') }, { key: 'waitlisted' as Show, label: 'Waitlisted', n: n('waitlisted') }];
  });
  readonly now = computed(() => {
    const x = this.rows().find((r) => r.q.id === this.open());
    if (!x) return null;
    const dues = dueRows({ ...x.g, members: [x.m] }, this.today);
    const r = x.g.results.find((y) => y.member_id === x.m.id && y.status === 'published');
    return { ...x, alt: x.g.cycles.find((c) => c.id === x.q.alt_cycle_id), paid: dues.filter((d) => d.state === 'paid').length, late: dues.reduce((s, d) => s + (d.state === 'overdue' ? d.left : 0), 0), won: r ? x.g.cycles.find((c) => c.id === r.cycle_id)!.month : null };
  });
  readonly remarks = linkedSignal(() => this.svc.groups().flatMap((g) => g.requests).find((q) => q.id === this.open())?.admin_remarks ?? '');

  ionViewWillEnter(): void {
    void this.svc.load();
  }
  close(): void {
    this.open.set(null);
    this.error.set(null);
  }
  async decide(id: string, s: ChitRequestStatus): Promise<void> {
    if (s === 'rejected' && this.remarks().trim().length < 3) return this.error.set('Give a reason in the remarks. The member sees it.');
    if (await this.act(() => this.svc.decide(id, s, this.remarks().trim()), `Marked as ${REQUEST_STATUS[s].label.toLowerCase()}`)) this.close();
  }
}
