import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { chitReport, ChitCycle, ChitDueRow, ChitHistoryRow, dueRows, DUE_LABEL, eligibilityText, GROUP_STATUS, METHOD_NAME, REQUEST_STATUS, rulesText, SCHEME_LABEL } from '../../shared/domain/chit-group';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe, ShortDatePipe } from '../../shared/ui/pipes';
import { keepTabInView } from '../../shared/ui/tab-in-view';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { FinanceFilesComponent } from '../money/shared/finance-files.component';
import { FinanceFilesService } from '../money/shared/finance-files.service';
import { ChitPayComponent, ChitReasonComponent, ChitScreen } from './chit-ui';

type Tab = 'about' | 'members' | 'money' | 'lifting' | 'log';
const TABS: { key: Tab; label: string }[] = [{ key: 'about', label: 'Group' }, { key: 'members', label: 'Members' }, { key: 'money', label: 'Payments' }, { key: 'lifting', label: 'Lifting' }, { key: 'log', label: 'History' }];
const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** One chit group: rules and registration, members, monthly payments, lifting and the audit history. */
@Component({
  selector: 'nx-chit-group',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, LongDatePipe, ShortDatePipe, FinSheetComponent, FinanceFilesComponent, ChitPayComponent, ChitReasonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header [title]="g()?.name ?? 'Chit group'" fallback="/chit-groups">
        @if (g() && (g()!.status === 'draft' || g()!.status === 'active')) { <a class="nx-icon-btn" [routerLink]="['/chit-groups', id(), 'edit']" aria-label="Edit group"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page" [attr.data-status]="g()?.status">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (g(); as x) {
          <section class="nx-hero" aria-label="Summary">
            <div class="rowx"><span class="k grow">{{ x.code }} · {{ scheme[x.rules.scheme_type] }}</span><span class="chip">{{ status[x.status].label }}</span></div>
            <div class="v">{{ x.chit_value | inr }}</div>
            <div class="ct-split">
              <div><small>Collected</small><b>{{ r().collected | inr }}</b></div><div><small>Overdue</small><b>{{ r().overdue | inr }}</b></div>
              <div><small>Instalment</small><b>{{ x.installment | inr }}</b></div><div><small>Results published</small><b>{{ published() }} of {{ x.months }}</b></div>
            </div>
          </section>
          <div class="nx-chips" role="tablist">@for (t of tabs; track t.key) { <button type="button" role="tab" [class.on]="show() === t.key" [attr.aria-selected]="show() === t.key" (click)="show.set(t.key)">{{ t.label }}</button> }</div>
          @if (error() && !sheetOpen()) { <div class="nx-banner err" role="alert" data-no-count><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div> }

          @switch (show()) {
            @case ('about') {
              @if (x.status === 'draft') {
                <section class="nx-card stack" aria-label="Before you activate"><h2>Before you activate</h2>
                  @if (x.blocks.length) { <ul class="ct-ul" data-no-count>@for (b of x.blocks; track $index) { <li>{{ b }}</li> }</ul> }
                  @else {
                    <p class="hint">Everything is filled in. After activation the amounts, months, rules, terms and member list cannot change.</p>
                    <label class="check"><input type="checkbox" [checked]="sure()" (change)="sure.set(on($event))" /> The rules match our chit agreement, and the legal requirements for this chit were checked with the right authority or adviser.</label>
                    <button class="nx-btn" type="button" [disabled]="busy() || !sure()" (click)="activate()">{{ busy() ? 'Activating…' : 'Activate group' }}</button>
                  }
                </section>
              }
              @if (x.status === 'cancelled') { <div class="nx-banner warn"><ion-icon name="ban-outline"></ion-icon><span>Cancelled: {{ x.status_reason }}</span></div> }
              <section class="nx-card"><dl class="nx-kv wide">
                <dt>Members</dt><dd>{{ x.members.length }} of {{ x.members_count }}</dd><dt>Period</dt><dd>{{ x.start_date | longDate }} to {{ x.end_date | longDate }}</dd><dt>Months</dt><dd>{{ x.months }}</dd>
                <dt>Due day</dt><dd>{{ x.due_day }} of each month</dd><dt>Lifting day</dt><dd>{{ x.auction_day }} of each month</dd>@if (x.foreman_name) { <dt>Foreman</dt><dd>{{ x.foreman_name }}</dd> }
                <dt>Registration</dt><dd>{{ x.reg_status === 'registered' ? x.reg_number + ', ' + x.reg_authority : x.reg_status === 'exempt' ? 'Not needed: ' + x.reg_note : 'Not recorded' }}</dd>
                @if (x.reg_date) { <dt>Registered on</dt><dd>{{ x.reg_date | longDate }}</dd> } @if (x.reg_commencement) { <dt>Commencement no.</dt><dd>{{ x.reg_commencement }}</dd> }
              </dl></section>
              <section class="nx-card stack" data-no-count><h2>Rules</h2><ul class="ct-ul">@for (t of rules(); track $index) { <li>{{ t }}</li> }</ul></section>
              @if (x.terms) { <section class="nx-card stack"><h2>Terms and conditions</h2><p class="ct-terms">{{ x.terms }}</p></section> }
              <section class="nx-card"><nx-finance-files type="chit_group" [entityId]="x.id" label="Agreement and certificates" hint="Attach the signed agreement, sanction or registration as a photo or PDF" /></section>
              @if (x.status === 'draft') { <button class="nx-btn danger" type="button" (click)="sheet.set({ kind: 'delete' })">Delete draft</button> }
              @if (x.status === 'active') {
                @if (published() === x.months) { <button class="nx-btn" type="button" [disabled]="busy()" (click)="finish()">Mark as completed</button> }
                <button class="nx-btn outline" type="button" (click)="sheet.set({ kind: 'cancel' })">Cancel this group</button>
              }
            }
            @case ('members') {
              @if (x.status === 'draft') {
                <div class="nx-grid-2"><a class="nx-btn sm" [routerLink]="['/chit-groups', x.id, 'members', 'new']"><ion-icon name="person-add-outline"></ion-icon> Add member</a><a class="nx-btn sm outline" [routerLink]="['/chit-groups', x.id, 'members', 'import']">Import a list</a></div>
              }
              @if (x.members.length > 5) { <div class="nx-field"><input type="search" placeholder="Name, mobile, number or ID" aria-label="Search members" [value]="q()" (input)="q.set(val($event))" /></div> }
              <div class="nx-list">
                @for (m of members(); track m.id) {
                  <a class="nx-row" [routerLink]="['/chit-groups', x.id, 'members', m.id]"><span class="nx-tile blue"><b>{{ m.member_no }}</b></span>
                    <span class="body"><span class="title">{{ m.full_name }}</span><span class="sub">{{ m.member_code }}{{ m.mobile ? ' · ' + m.mobile : '' }}</span>@if (lifted().get(m.id); as l) { <span class="sub">Lifted {{ l }}</span> }</span>
                    <span class="trail ct-trail"><span [class]="'nx-pill ' + login(m.login?.status).tone">{{ login(m.login?.status).label }}</span></span></a>
                } @empty { <nx-empty-state icon="people-outline" [title]="x.members.length ? 'No match' : 'No members yet'" /> }
              </div>
            }
            @case ('money') {
              @if (x.cycles.length) {
                @if (cycle(); as c) {
                  <div class="months" role="group" aria-label="Month">
                    <button type="button" class="nx-icon-btn" aria-label="Previous month" [disabled]="c.month_no === x.cycles[0].month_no" (click)="move(-1)"><ion-icon name="chevron-back"></ion-icon></button>
                    <span aria-live="polite"><b>{{ month(c.month) }}</b><small>Month {{ c.month_no }} of {{ x.cycles.length }} · due {{ c.due_date | shortDate }}</small></span>
                    <button type="button" class="nx-icon-btn" aria-label="Next month" [disabled]="c.month_no === x.cycles.at(-1)?.month_no" (click)="move(1)"><ion-icon name="chevron-forward"></ion-icon></button>
                  </div>
                }
                <section class="pt-grid"><div class="nx-card"><small>Collected</small><b class="paid">{{ sum().paid | inr }}</b></div><div class="nx-card"><small>Left</small><b [class.late]="sum().late" [class.due]="!sum().late && sum().left > 0">{{ sum().left | inr }}</b></div></section>
                <div class="nx-list">
                  @for (d of due(); track d.member.id) {
                    <button type="button" class="nx-row rowbtn" [disabled]="!d.left || !canPay()" (click)="paying.set(d)" [attr.aria-label]="d.left && canPay() ? 'Record payment from ' + d.member.full_name : d.member.full_name">
                      <span class="nx-tile blue"><b>{{ d.member.member_no }}</b></span>
                      <span class="body"><span class="title">{{ d.member.full_name }}</span><span class="sub">{{ d.paid | inr }} of {{ d.due | inr }}@if (d.dividend) {, dividend {{ d.dividend | inr }} }</span></span>
                      <span class="trail ct-trail">@if (d.left) { <span>{{ d.left | inr }}</span> }<span [class]="'nx-pill ' + state[d.state].tone">{{ state[d.state].label }}</span></span>
                    </button>
                  }
                </div>
                <p class="hint">Tap a member to record a payment. Open their page to see or reverse one.</p>
              } @else { <nx-empty-state icon="calendar-outline" title="No months yet" text="The months are made when you activate the group." /> }
            }
            @case ('lifting') {
              <div class="nx-list">
                @for (c of x.cycles; track c.id) {
                  @let res = result(c.id);
                  <div class="nx-row lift">
                    <span [class]="'nx-tile ' + (res?.status === 'published' ? 'green' : c.selection === 'confirmed' ? 'blue' : 'orange')"><b>{{ c.month_no }}</b></span>
                    <span class="body"><span class="title">{{ month(c.month) }}</span><span class="sub">Lifting {{ c.auction_date | shortDate }}</span>
                      @if (res) { <span class="sub"><b>{{ name(res.member_id) }}</b> · {{ method[res.method] }} · payout {{ res.net_payout | inr }}</span> }
                      @else if (c.member_id) { <span class="sub"><b>{{ name(c.member_id) }}</b> ({{ c.selection === 'confirmed' ? 'officially confirmed' : 'planned, not the result' }})</span> }
                      @if (asked(c.id); as n) { <a class="link" routerLink="/chit-groups/requests">{{ n }} open request{{ n === 1 ? '' : 's' }}</a> }</span>
                    <span class="trail ct-trail"><span [class]="'nx-pill ' + (res ? (res.status === 'published' ? 'ok' : 'warn') : 'off')">{{ res ? (res.status === 'published' ? 'Published' : 'Draft') : 'No result' }}</span>
                      @if (res || (x.status === 'active' && c.month <= today)) { <a class="link" [routerLink]="['/chit-groups', x.id, 'result', c.id]">{{ res ? 'Open' : 'Record result' }}</a> }
                      @if (x.status === 'active' && res?.status !== 'published') { <button type="button" class="link" (click)="editCycle(c)" [attr.aria-label]="'Dates and member for ' + month(c.month)">Schedule</button> }</span>
                  </div>
                } @empty { <nx-empty-state icon="calendar-outline" title="No months yet" text="The months are made when you activate the group." /> }
              </div>
            }
            @case ('log') {
              @if (logError()) { <nx-error-state [message]="logError()!"><button class="nx-btn sm" type="button" (click)="loadLog()">Retry</button></nx-error-state> }
              @else if (log(); as l) {
                <div class="nx-list">@for (h of l; track h.id) {
                  <div class="nx-row"><span class="body"><span class="title cap">{{ h.entity }} {{ h.action }}</span>@if (h.detail) { <span class="sub">{{ h.detail }}</span> }
                    @if (h.previous_status !== h.new_status && h.new_status) { <span class="sub">{{ words(h.previous_status) }} → {{ words(h.new_status) }}</span> }
                    <span class="sub">{{ at(h.created_at) }} · {{ h.actor || h.actor_kind }}{{ h.actor_kind === 'customer' ? ' (member)' : '' }}</span></span></div>
                } @empty { <nx-empty-state icon="time-outline" title="Nothing yet" /> }</div>
              } @else { <nx-skeleton-list /> }
            }
          }
        } @else if (!svc.loaded()) { @if (!svc.error()) { <nx-skeleton-list /> } } @else { <nx-empty-state icon="people-outline" title="Chit group not found" /> }
      </main>
    </ion-content>
    @if (paying(); as d) { <nx-chit-pay [row]="d" (closed)="paying.set(null)" /> }
    @if (sheet()?.kind === 'cancel') { <nx-chit-reason title="Cancel this group?" text="Nothing more is due from its members and no result can be recorded. All payments, results and history are kept. This cannot be undone." action="Cancel group" [busy]="busy()" [error]="error()" (confirmed)="cancel($event)" (closed)="close()" /> }
    @if (sheet()?.kind === 'delete') {
      <nx-fin-sheet title="Delete this draft?" (closed)="close()"><p class="t">The group and its {{ g()?.members?.length }} members are deleted. Logins already made stay under Customers.</p>
        <div class="nx-grid-2"><button class="nx-btn outline" type="button" (click)="close()">Keep</button><button class="nx-btn danger tall" type="button" [disabled]="busy()" (click)="remove()">Delete</button></div></nx-fin-sheet>
    }
    @if (edit(); as c) {
      <nx-fin-sheet [title]="'Schedule for ' + month(c.month)" (closed)="close()">
        <div class="nx-grid-2"><div class="nx-field"><label for="gc-due">Instalment due</label><input id="gc-due" type="date" [value]="c.due_date" (input)="patch({ due_date: val($event) })" /></div>
          <div class="nx-field"><label for="gc-auc">Lifting date</label><input id="gc-auc" type="date" [value]="c.auction_date" (input)="patch({ auction_date: val($event) })" /></div></div>
        <div class="nx-field"><label for="gc-sel">Member for this month</label><select id="gc-sel" (change)="patch({ selection: $any(val($event)), member_id: val($event) === 'none' ? null : c.member_id })">
          <option value="none" [selected]="c.selection === 'none'">Not decided</option>@if (g()?.rules?.scheme_type === 'rotation') { <option value="planned" [selected]="c.selection === 'planned'">Planned in the rotation</option> }<option value="confirmed" [selected]="c.selection === 'confirmed'">Officially confirmed</option></select></div>
        @if (c.selection !== 'none') { <div class="nx-field"><label for="gc-mem">Member</label><select id="gc-mem" (change)="patch({ member_id: val($event) || null })"><option value="">Choose…</option>@for (m of g()!.members; track m.id) { <option [value]="m.id" [selected]="m.id === c.member_id">{{ m.member_no }}. {{ m.full_name }}</option> }</select></div> }
        <p class="t small">Members see this in their schedule. It is not the result: record and publish that after the lifting.</p>
        @if (error(); as e) { <p class="bad" role="alert">{{ e }}</p> }
        <button class="nx-btn" type="button" [disabled]="busy()" (click)="saveCycle(c)">{{ busy() ? 'Saving…' : 'Save' }}</button>
      </nx-fin-sheet>
    }
  `,
  styles: `
    .months { display: flex; align-items: center; justify-content: space-between; gap: 8px; } .months span { text-align: center; min-width: 0; } .months b { display: block; font: 600 17px var(--nx-font-display); } .months small { font-size: 12.5px; color: var(--nx-muted); } .months button:disabled { opacity: .35; }
    .rowbtn { width: 100%; border: 0; font: inherit; color: inherit; text-align: left; } .rowbtn:disabled { cursor: default; }
    .cap { text-transform: capitalize; } .t { margin: 0; font-size: 14px; line-height: 1.5; } .small { font-size: 12.5px; color: var(--nx-muted); } .bad { margin: 0; color: var(--nx-danger); font-size: 13.5px; } .tall { height: 44px; font-size: 15px; }
    .lift { align-items: flex-start; }
  `,
})
export class ChitGroupPage extends ChitScreen {
  private readonly files = inject(FinanceFilesService);
  readonly id = input('');
  readonly tab = input<string>();
  readonly tabs = TABS;
  readonly status = GROUP_STATUS;
  readonly scheme = SCHEME_LABEL;
  readonly method = METHOD_NAME;
  readonly state = DUE_LABEL;
  readonly show = linkedSignal<Tab>(() => TABS.find((t) => t.key === this.tab())?.key ?? 'about');
  readonly sure = signal(false);
  readonly q = signal('');
  readonly paying = signal<ChitDueRow | null>(null);
  readonly sheet = signal<{ kind: 'cancel' | 'delete' } | null>(null);
  readonly edit = signal<ChitCycle | null>(null);
  readonly sheetOpen = computed(() => !!this.sheet() || !!this.edit());
  readonly log = signal<ChitHistoryRow[] | null>(null);
  readonly logError = signal<string | null>(null);

  readonly g = computed(() => this.svc.group(this.id()));
  readonly r = computed(() => chitReport(this.g() ? [this.g()!] : [], this.today, '0000-01-01', '9999-12-31'));
  readonly published = computed(() => this.g()?.results.filter((r) => r.status === 'published').length ?? 0);
  readonly rules = computed(() => (this.g() ? [...rulesText(this.g()!.rules), ...eligibilityText(this.g()!.rules)] : []));
  readonly members = computed(() => { const s = this.q().trim().toLowerCase(); return (this.g()?.members ?? []).filter((m) => !s || [m.full_name, m.member_code, m.mobile, String(m.member_no)].some((v) => v.toLowerCase().includes(s))); });
  readonly lifted = computed(() => new Map((this.g()?.results ?? []).filter((r) => r.status === 'published').map((r) => [r.member_id, this.month(this.g()!.cycles.find((c) => c.id === r.cycle_id)!.month)])));
  /** Starts on the current month, or the last one of a finished group. */
  readonly cycleId = linkedSignal<ChitCycle[] | undefined, string>({
    source: () => this.g()?.cycles,
    computation: (l, prev) => (l?.some((c) => c.id === prev?.value) ? prev!.value : (l?.find((c) => c.month.slice(0, 7) === this.today.slice(0, 7)) ?? (l?.[0] && l[0].month > this.today ? l[0] : l?.at(-1)))?.id ?? ''),
  });
  readonly cycle = computed(() => this.g()?.cycles.find((c) => c.id === this.cycleId()));
  readonly due = computed(() => (this.g() ? dueRows(this.g()!, this.today).filter((d) => d.cycle.id === this.cycleId()) : []));
  readonly sum = computed(() => this.due().reduce((s, d) => ({ paid: s.paid + d.paid, left: s.left + d.left, late: s.late || d.state === 'overdue' }), { paid: 0, left: 0, late: false }));
  readonly canPay = computed(() => this.g()?.status === 'active' || this.g()?.status === 'completed');

  constructor() {
    super();
    void this.files.load().catch(() => undefined);
    keepTabInView(this.show, this.g);
    effect(() => { if (this.show() === 'log' && this.id()) void this.loadLog(); });
  }
  ionViewWillEnter(): void {
    void this.svc.load();
  }

  name(id: string): string { return this.g()?.members.find((m) => m.id === id)?.full_name ?? ''; }
  result(cycle: string) { return this.g()?.results.find((r) => r.cycle_id === cycle); }
  asked(cycle: string): number { return this.g()?.requests.filter((q) => q.cycle_id === cycle && ['submitted', 'under_review', 'approved', 'waitlisted'].includes(q.status)).length ?? 0; }
  at(iso: string): string { return when.format(new Date(iso)); }
  words(s: string | null): string { return s ? (REQUEST_STATUS[s as 'submitted']?.label ?? s.replace(/_/g, ' ')) : 'new'; }
  login(s: string | undefined): { label: string; tone: string } {
    return s === 'active' ? { label: 'Login active', tone: 'ok' } : s === 'invited' ? { label: 'Not activated', tone: 'info' } : s === 'suspended' ? { label: 'Suspended', tone: 'warn' } : { label: s ? 'Closed' : 'No login', tone: 'off' };
  }

  async loadLog(): Promise<void> {
    this.logError.set(null);
    try { this.log.set(await this.svc.history(this.id())); } catch (e) { this.logError.set(e instanceof Error && e.message ? e.message : 'Could not load the history.'); }
  }
  close(): void {
    this.sheet.set(null);
    this.edit.set(null);
    this.error.set(null);
  }
  activate(): Promise<unknown> { return this.act(() => this.svc.setStatus(this.id(), 'active', '', true), 'Group activated'); }
  finish(): Promise<unknown> { return this.act(() => this.svc.setStatus(this.id(), 'completed'), 'Group completed'); }
  async cancel(reason: string): Promise<void> { if (await this.act(() => this.svc.setStatus(this.id(), 'cancelled', reason), 'Group cancelled')) this.close(); }
  async remove(): Promise<void> {
    if (!(await this.act(() => this.svc.deleteGroup(this.id()), 'Draft deleted'))) return;
    this.close();
    await this.back('/chit-groups');
  }
  move(by: number): void {
    const all = this.g()?.cycles ?? [];
    const to = all[all.findIndex((c) => c.id === this.cycleId()) + by];
    if (to) this.cycleId.set(to.id);
  }
  editCycle(c: ChitCycle): void {
    this.error.set(null);
    this.edit.set({ ...c });
  }
  patch(p: Partial<ChitCycle>): void { this.edit.update((c) => (c ? { ...c, ...p } : c)); }
  async saveCycle(c: ChitCycle): Promise<void> {
    if (c.selection !== 'none' && !c.member_id) return this.error.set('Choose the member.');
    if (await this.act(() => this.svc.saveCycle(c), 'Schedule saved')) this.close();
  }
}
