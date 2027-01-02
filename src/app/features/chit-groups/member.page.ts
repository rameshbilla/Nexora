import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { formatPhone, normalizeUsername } from '../../core/auth/identifier';
import { CHIT_PAY_LABEL, ChitDueRow, ChitGroupPayment, dueRows, DUE_LABEL, METHOD_NAME, REQUEST_STATUS } from '../../shared/domain/chit-group';
import { suggestUsername } from '../../shared/domain/customer-invite';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe, ShortDatePipe } from '../../shared/ui/pipes';
import { STATUS } from '../customers/customer-labels';
import { CustomersService } from '../customers/customers.service';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { ReceiptSheetComponent } from '../portal/receipt-sheet.component';
import { ChitPayComponent, ChitReasonComponent, ChitScreen } from './chit-ui';

/** A member: details, login, instalments, payments, requests and lifting. */
@Component({
  selector: 'nx-chit-member',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, LongDatePipe, ShortDatePipe, FinSheetComponent, ReceiptSheetComponent, ChitPayComponent, ChitReasonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <nx-back-header title="Member" [fallback]="'/chit-groups/' + id() + '?tab=members'">
        @if (m() && (g()!.status === 'draft' || g()!.status === 'active')) { <a class="nx-icon-btn" [routerLink]="['/chit-groups', id(), 'members', mid(), 'edit']" aria-label="Edit member"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (m(); as x) {
          <section class="nx-hero"><span class="k">{{ g()!.name }} · member {{ x.member_no }}</span><div class="v nm">{{ x.full_name }}</div>
            <div class="ct-split"><div><small>Paid</small><b>{{ sum().paid | inr }}</b></div><div><small>Overdue</small><b>{{ sum().late | inr }}</b></div><div><small>Instalments paid</small><b>{{ sum().n }} of {{ g()!.months }}</b></div><div><small>Lifting</small><b>{{ won() ? month(won()!.month) : 'Not yet' }}</b></div></div></section>
          @if (error() && !reversing() && !picking()) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ error() }}</span></div> }

          <section class="nx-card stack" aria-label="Login"><h2>Customer login</h2>
            @if (x.login; as l) {
              <div class="rowx"><span class="grow">{{ l.username }} · {{ l.code }}</span><span [class]="'nx-pill ' + account[l.status].tone">{{ account[l.status].label }}</span></div>
              @if (l.status === 'invited') { <a class="nx-btn sm" [routerLink]="['/customers', x.customer_id]" [state]="{ invite: true }"><ion-icon name="key-outline"></ion-icon> Send the login link</a> }
              @else { <a class="nx-btn sm outline" [routerLink]="['/customers', x.customer_id]">Reset password, suspend or activate</a> }
              <button type="button" class="link" (click)="unlink()" [disabled]="busy()">Remove this group from their login</button>
            } @else {
              @if (known(); as k) { <p class="hint">{{ k.full_name }} already has a login with this mobile number ({{ k.username }}).</p><button class="nx-btn sm" type="button" [disabled]="busy()" (click)="create()">Add this group to it</button> }
              @else if (x.mobile) {
                <div class="nx-field"><label for="mp-user">Username</label><input id="mp-user" maxlength="30" autocapitalize="none" autocomplete="off" spellcheck="false" [value]="user() || suggested()" (input)="user.set(val($event))" /></div>
                <button class="nx-btn sm" type="button" [disabled]="busy()" (click)="create()"><ion-icon name="person-add-outline"></ion-icon> Create login</button>
              } @else { <p class="hint">Add a mobile number to create a login.</p> }
              @if (others().length) { <button type="button" class="link" (click)="picking.set(true)">Use another customer’s login</button> }
            }
          </section>

          <section class="nx-card"><dl class="nx-kv wide"><dt>Member ID</dt><dd>{{ x.member_code }}</dd>@if (x.mobile) { <dt>Mobile</dt><dd>{{ phone(x.mobile) }}</dd> } @if (x.email) { <dt>Email</dt><dd>{{ x.email }}</dd> } @if (x.address) { <dt>Address</dt><dd>{{ x.address }}</dd> }
            <dt>Joined</dt><dd>{{ x.joined_on | longDate }}</dd>@if (x.nominee_name) { <dt>Nominee</dt><dd>{{ x.nominee_name }}{{ x.nominee_relation ? ' (' + x.nominee_relation + ')' : '' }}{{ x.nominee_mobile ? ', ' + x.nominee_mobile : '' }}</dd> } @if (x.notes) { <dt>Notes</dt><dd>{{ x.notes }}</dd> }</dl></section>

          @if (g()!.status === 'draft') { <button class="nx-btn danger" type="button" [disabled]="busy()" (click)="remove()">Remove from this group</button> }
          @else {
            <div class="nx-section-head"><h2>Instalments</h2></div>
            <div class="nx-list">@for (d of rows(); track d.cycle.id) {
              <button type="button" class="nx-row rowbtn" [disabled]="!d.left || g()!.status === 'cancelled'" (click)="paying.set(d)"><span class="nx-tile blue"><b>{{ d.cycle.month_no }}</b></span>
                <span class="body"><span class="title">{{ month(d.cycle.month) }}</span><span class="sub">Due {{ d.cycle.due_date | shortDate }} · {{ d.paid | inr }} of {{ d.due | inr }}</span></span><span class="trail ct-trail"><span [class]="'nx-pill ' + state[d.state].tone">{{ state[d.state].label }}</span></span></button> }</div>
            <div class="nx-section-head"><h2>Payments</h2></div>
            <div class="nx-list">@for (p of payments(); track p.id) {
              <div class="nx-row"><span class="body"><span class="title">{{ p.paid_on | shortDate }} · {{ monthOf(p.cycle_id) }}</span><span class="sub">{{ how[p.method] }}{{ p.reference ? ' · ' + p.reference : '' }}</span>@if (p.status === 'reversed') { <span class="sub">Reversed: {{ p.reversal_reason }}</span> }@if (p.notes) { <span class="sub">{{ p.notes }}</span> }</span>
                <span class="trail ct-trail"><span [class.strike]="p.status === 'reversed'">{{ p.amount | inr }}</span>@if (p.status === 'active') { <button type="button" class="link" (click)="receipt.set(p.id)">Receipt</button><button type="button" class="link" (click)="reversing.set(p)">Reverse</button> } @else { <span class="nx-pill bad">Reversed</span> }</span></div>
            } @empty { <nx-empty-state icon="receipt-outline" title="No payments yet" /> }</div>
            @if (won(); as w) { <section class="nx-card"><div class="nx-section-head"><h2>Lifted</h2></div><dl class="nx-kv wide"><dt>Month</dt><dd>{{ month(w.month) }}</dd><dt>Method</dt><dd>{{ method[w.r.method] }}</dd><dt>Discount</dt><dd>{{ w.r.discount | inr }}</dd><dt>Payout</dt><dd>{{ w.r.net_payout | inr }} ({{ w.r.payout_status === 'paid' ? 'paid' : 'not paid yet' }})</dd></dl></section> }
            @if (requests().length) { <div class="nx-section-head"><h2>Lifting requests</h2></div><div class="nx-list">@for (q of requests(); track q.id) { <a class="nx-row" routerLink="/chit-groups/requests" [queryParams]="{ open: q.id }"><span class="body"><span class="title">{{ monthOf(q.cycle_id) }}</span><span class="sub">{{ q.reason }}</span></span><span class="trail ct-trail"><span [class]="'nx-pill ' + asked[q.status].tone">{{ asked[q.status].label }}</span></span></a> }</div> }
          }
        } @else if (!svc.loaded()) { @if (!svc.error()) { <nx-skeleton-list /> } } @else { <nx-empty-state icon="person-outline" title="Member not found" /> }
      </main>
    </ion-content>
    @if (paying(); as d) { <nx-chit-pay [row]="d" (closed)="paying.set(null)" /> }
    @if (receipt(); as r) { <nx-receipt-sheet kind="chit" [paymentId]="r" (closed)="receipt.set(null)" /> }
    @if (reversing(); as p) { <nx-chit-reason title="Reverse this payment?" text="The amount becomes due again and its receipt is cancelled. The payment stays in the history, and the member is told." action="Reverse" [busy]="busy()" [error]="error()" (confirmed)="reverse(p, $event)" (closed)="reversing.set(null); error.set(null)" /> }
    @if (picking()) {
      <nx-fin-sheet title="Use another login" (closed)="picking.set(false); error.set(null)"><p class="t">The person with this login will see this membership and its payments. Check that it is the right person.</p>
        @if (error(); as e) { <p class="bad" role="alert">{{ e }}</p> }
        <div class="nx-list">@for (c of others(); track c.id) { <button type="button" class="nx-row rowbtn" [disabled]="busy()" (click)="link(c.id)"><span class="body"><span class="title">{{ c.full_name }}</span><span class="sub">{{ c.username }} · {{ phone(c.mobile) }}</span></span></button> }</div></nx-fin-sheet>
    }
  `,
  styles: `.rowbtn { width: 100%; border: 0; font: inherit; color: inherit; text-align: left; } .rowbtn:disabled { cursor: default; } .strike { text-decoration: line-through; } .nm { font-size: 24px; } .t { margin: 0; font-size: 14px; } .bad { margin: 0; color: var(--nx-danger); font-size: 13.5px; }`,
})
export class ChitMemberPage extends ChitScreen {
  private readonly customers = inject(CustomersService);
  readonly id = input('');
  readonly mid = input('');
  readonly account = STATUS;
  readonly state = DUE_LABEL;
  readonly how = CHIT_PAY_LABEL;
  readonly method = METHOD_NAME;
  readonly asked = REQUEST_STATUS;
  readonly phone = formatPhone;
  readonly user = signal('');
  readonly paying = signal<ChitDueRow | null>(null);
  readonly reversing = signal<ChitGroupPayment | null>(null);
  readonly receipt = signal<string | null>(null);
  readonly picking = signal(false);

  readonly g = computed(() => this.svc.group(this.id()));
  readonly m = computed(() => this.g()?.members.find((x) => x.id === this.mid()));
  readonly rows = computed(() => (this.g() ? dueRows({ ...this.g()!, members: this.g()!.members.filter((x) => x.id === this.mid()) }, this.today) : []));
  readonly sum = computed(() => this.rows().reduce((s, d) => ({ paid: s.paid + d.paid, late: s.late + (d.state === 'overdue' && this.g()!.status !== 'cancelled' ? d.left : 0), n: s.n + (d.state === 'paid' ? 1 : 0) }), { paid: 0, late: 0, n: 0 }));
  readonly payments = computed(() => (this.g()?.payments ?? []).filter((p) => p.member_id === this.mid()));
  readonly requests = computed(() => (this.g()?.requests ?? []).filter((q) => q.member_id === this.mid()));
  readonly won = computed(() => { const r = this.g()?.results.find((x) => x.member_id === this.mid() && x.status === 'published'); return r ? { r, month: this.g()!.cycles.find((c) => c.id === r.cycle_id)!.month } : null; });
  readonly open = computed(() => this.customers.customers().filter((c) => c.status !== 'deactivated'));
  readonly known = computed(() => (this.m()?.mobile ? this.open().find((c) => c.mobile === this.m()!.mobile) : undefined));
  readonly others = computed(() => this.open().filter((c) => c.id !== this.known()?.id && !this.g()?.members.some((m) => m.customer_id === c.id)));
  readonly suggested = computed(() => suggestUsername(this.m()?.full_name ?? '', new Set(this.customers.customers().map((c) => c.username))));

  constructor() {
    super();
    void this.customers.load();
  }
  ionViewWillEnter(): void {
    void this.svc.load();
  }

  monthOf(cycle: string): string { return this.month(this.g()!.cycles.find((c) => c.id === cycle)!.month); }
  async create(): Promise<void> {
    const name = normalizeUsername(this.user() || this.suggested());
    if (!this.known() && !name) return this.error.set('The username needs 3 to 30 letters, numbers, dots or underscores.');
    if (await this.act(() => this.svc.createLogin(this.mid(), name ?? ''), this.known() ? 'Added to their login' : 'Login created. Now send the link.')) await this.customers.load();
  }
  async link(customer: string): Promise<void> { if (await this.act(() => this.svc.linkLogin(this.mid(), customer), 'Login linked')) this.picking.set(false); }
  unlink(): Promise<unknown> { return this.act(() => this.svc.unlinkLogin(this.mid()), 'They no longer see this group'); }
  async reverse(p: ChitGroupPayment, reason: string): Promise<void> { if (await this.act(() => this.svc.reversePayment(p.id, reason), 'Payment reversed')) this.reversing.set(null); }
  async remove(): Promise<void> { if (await this.act(() => this.svc.removeMember(this.mid()), 'Member removed')) await this.back(`/chit-groups/${this.id()}?tab=members`); }
}
