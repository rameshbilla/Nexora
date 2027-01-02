import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { formatPhone } from '../../core/auth/identifier';
import { ToastService } from '../../core/ui/toast.service';
import { inviteStatus } from '../../shared/domain/customer-invite';
import { todayIso } from '../../shared/domain/day-math';
import { PortalCustomer, portalOverview, RecentPayment } from '../../shared/domain/portal';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { PaymentRowComponent } from '../portal/payment-row.component';
import { ReceiptSheetComponent } from '../portal/receipt-sheet.component';
import { StatementComponent } from '../portal/statement.component';
import { phoneDigits } from '../rentals/rental-labels';
import { INVITE, noticeStatus, rolesText, STATUS } from './customer-labels';
import { CustomerActivity, CustomersService, NewInvite } from './customers.service';
import { InviteCardComponent } from './invite-card.component';

type Tab = 'account' | 'money' | 'activity';
const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const LOGIN: Record<string, string> = { signed_in: 'Signed in', signed_out: 'Signed out', sign_in_failed: 'Sign-in failed' };

/** Owner only: one customer's login, status, rent and loan summary, statements and activity. */
@Component({
  selector: 'nx-customer-detail',
  imports: [IonContent, IonIcon, RouterLink, AvatarComponent, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, PaymentRowComponent, ReceiptSheetComponent, StatementComponent, InviteCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header title="Customer" fallback="/customers">
        @if (c() && c()!.status !== 'deactivated') { <a class="nx-icon-btn" [routerLink]="['/customers', id(), 'edit']" aria-label="Edit customer"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (c(); as x) {
          <section class="me">
            <nx-avatar [name]="x.full_name" [size]="60" />
            <div><h1>{{ x.full_name }}</h1><p class="nx-muted">{{ x.customer_code }} · {{ roles(x.roles) }}</p><span [class]="'nx-pill ' + status[x.status].tone">{{ status[x.status].label }}</span></div>
          </section>
          <div class="pt-btns">
            <a class="nx-btn sm outline" [href]="'tel:' + x.mobile"><ion-icon name="call-outline"></ion-icon> Call</a>
            <a class="nx-btn sm outline" [href]="'https://wa.me/' + digits(x.mobile)" target="_blank" rel="noopener"><ion-icon name="logo-whatsapp"></ion-icon> WhatsApp</a>
          </div>
          @if (fresh(); as f) { <nx-invite-card [customer]="x" [invite]="f" [owner]="ownerName()" (closed)="fresh.set(null)" /> }

          <div class="nx-segment" role="tablist">
            @for (t of tabs; track t.key) { <button type="button" role="tab" [class.active]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="tab.set(t.key)">{{ t.label }}</button> }
          </div>

          @switch (tab()) {
            @case ('account') {
              @if (x.status === 'suspended' || x.status === 'deactivated') {
                <div class="nx-banner warn"><ion-icon name="ban-outline"></ion-icon><span><b>{{ status[x.status].label }} on {{ at(x.status_at) }}.</b> {{ x.status_reason }}</span></div>
              }
              <section class="nx-card">
                <dl class="nx-kv wide">
                  <dt>Mobile</dt><dd>{{ phone(x.mobile) }}</dd>
                  @if (x.email) { <dt>Email</dt><dd>{{ x.email }}</dd> }
                  <dt>Username</dt><dd>{{ x.username }}</dd>
                  @if (!x.has_login) { <dt>Login link</dt><dd>{{ inviteLabel() }}</dd> }
                  @if (x.invite?.shared_at; as s) { <dt>Shared</dt><dd>{{ at(s) }} ({{ x.invite?.shared_via }})</dd> }
                  @if (x.invite && !x.invite.used_at && !x.invite.revoked_at) { <dt>Valid until</dt><dd>{{ at(x.invite.expires_at) }}</dd> }
                  @if (x.activated_at) { <dt>Activated</dt><dd>{{ at(x.activated_at) }}</dd> }
                  @if (x.has_login) { <dt>Last sign-in</dt><dd>{{ x.last_sign_in_at ? at(x.last_sign_in_at) : x.created_account ? 'Never' : 'Uses their own account' }}</dd>
                    <dt>Last seen</dt><dd>{{ x.last_seen_at ? at(x.last_seen_at) : 'Never' }}</dd> }
                  @if (x.notes) { <dt>Notes</dt><dd>{{ x.notes }}</dd> }
                </dl>
              </section>

              @if (x.status === 'invited' || (x.status === 'active' && x.created_account)) {
                <button class="nx-btn" type="button" (click)="makeInvite()" [disabled]="busy()"><ion-icon name="key-outline"></ion-icon> {{ x.has_login ? 'Reset password' : x.invite ? 'Resend login link' : 'Make login link' }}</button>
                <p class="nx-muted small">{{ x.has_login ? 'Makes a one-time link, valid for 24 hours. The customer chooses the new password.' : 'Makes a new one-time link, valid for 7 days. Earlier links stop working.' }}</p>
              }

              @if (asking(); as a) {
                <section class="nx-card rn-confirm" role="alertdialog" [attr.aria-label]="a === 'suspended' ? 'Suspend account' : 'Close account'">
                  <b>{{ a === 'suspended' ? 'Suspend this account?' : 'Close this account for good?' }}</b>
                  <span class="small">{{ a === 'suspended' ? 'They are signed out and cannot sign in until you activate the account again.' : 'They can never use this account again, and it cannot be reopened.' }} All rent, loan, chit, payment and receipt records are kept.</span>
                  <div class="nx-field"><label for="cd-why">Reason (the customer sees it)</label><input id="cd-why" maxlength="300" [value]="reason()" (input)="reason.set($any($event.target).value)" /></div>
                  <div class="btns"><button class="nx-btn danger" type="button" (click)="setStatus(a)" [disabled]="busy() || reason().trim().length < 3">{{ busy() ? 'Working…' : a === 'suspended' ? 'Suspend' : 'Close account' }}</button><button class="nx-btn outline" type="button" (click)="asking.set(null)">Cancel</button></div>
                </section>
              } @else if (x.status !== 'deactivated') {
                @if (x.status === 'suspended') { <button class="nx-btn" type="button" (click)="setStatus('active')" [disabled]="busy()"><ion-icon name="checkmark-circle-outline"></ion-icon> {{ busy() ? 'Working…' : 'Activate again' }}</button> }
                @if (x.status === 'active') { <button class="nx-btn outline" type="button" (click)="ask('suspended')"><ion-icon name="ban-outline"></ion-icon> Suspend account</button> }
                <button class="nx-btn danger" type="button" (click)="ask('deactivated')">Close account for good</button>
              }
            }

            @case ('money') {
              @if (viewError(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="loadView()">Retry</button></nx-error-state> }
              @else if (view()) {
                @let o = overview()!;
                <p class="nx-muted small">This is exactly what {{ x.full_name }} can see.</p>
                <section class="pt-grid">
                  @if (o.tenant) { <div class="nx-card"><small>Pending rent</small><b [class.late]="o.overdueRent > 0">{{ o.pendingRent | inr }}</b></div><div class="nx-card"><small>Rent paid</small><b>{{ o.rentPaid | inr }}</b></div> }
                  @if (o.borrower) { <div class="nx-card"><small>Outstanding loan</small><b>{{ o.outstandingLoan | inr }}</b></div><div class="nx-card"><small>Pending interest</small><b>{{ o.pendingInterest | inr }}</b></div> }
                  @if (o.chitMember) { <div class="nx-card"><small>Chits to pay now</small><b [class.late]="chit().overdue > 0">{{ chit().pending | inr }}</b></div><div class="nx-card"><small>Chits paid</small><b>{{ chit().paid | inr }}</b></div> }
                </section>
                <div class="rn-chips wrap">
                  @for (v of o.chits; track v.chit.member.id) { <a class="go" [routerLink]="['/chit-groups', v.chit.group.id, 'members', v.chit.member.id]"><ion-icon name="people-outline"></ion-icon> {{ v.chit.group.name }}</a> }
                  @for (r of o.rents; track r.ag.agreement.id) { <a class="go" [routerLink]="['/rentals/agreement', r.ag.agreement.id]"><ion-icon name="home-outline"></ion-icon> {{ r.place }}</a> }
                  @for (l of o.loans; track l.loan.record.id) { <a class="go" [routerLink]="['/lending', l.loan.record.id]"><ion-icon name="cash-outline"></ion-icon> Loan {{ l.loan.record.principal | inr }}</a> }
                </div>
                <div class="nx-section-head"><h2>Payments and receipts</h2></div>
                <div class="nx-list">
                  @for (p of o.recent.slice(0, limit()); track p.id) { <nx-payment-row [payment]="p" (receipt)="sheet.set($event)" /> } @empty { <nx-empty-state icon="receipt-outline" title="No payments yet" /> }
                </div>
                @if (o.recent.length > limit()) { <button class="nx-btn ghost" type="button" (click)="limit.set(limit() + 20)">Show more</button> }
                <div class="nx-section-head"><h2>Statement</h2></div>
                @if (o.tenant || o.borrower) { <nx-statement [customers]="[view()!]" /> } @else { <p class="nx-muted small">Chit statements are in the member's own screens.</p> }
              } @else { <nx-skeleton-list [count]="3" /> }
            }

            @case ('activity') {
              @if (actError(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="loadActivity()">Retry</button></nx-error-state> }
              @else if (activity(); as a) {
                <div class="nx-section-head"><h2>Sign-ins</h2></div>
                <ul class="nx-card log">@for (l of a.logins; track $index) { <li><b>{{ login[l.event] || l.event }}</b><small>{{ at(l.at) }}</small></li> } @empty { <li class="nx-muted">{{ x.has_login && !x.created_account ? 'This customer uses their own Nexora account, so their sign-ins are private.' : 'No sign-ins yet.' }}</li> }</ul>
                <div class="nx-section-head"><h2>Reminders and notices</h2></div>
                <ul class="nx-card log">@for (n of a.notices; track $index) { <li><b>{{ n.title }}</b><span>{{ notice(n) }}</span><small>{{ at(n.at) }}</small></li> } @empty { <li class="nx-muted">None sent yet.</li> }</ul>
                <div class="nx-section-head"><h2>Account changes</h2></div>
                <ul class="nx-card log">@for (h of a.changes; track $index) { <li><b class="cap">{{ h.action }}{{ h.by_customer ? ' (by the customer)' : '' }}</b>@if (h.detail) { <span>{{ h.detail }}</span> }<small>{{ at(h.at) }}</small></li> } @empty { <li class="nx-muted">Nothing yet.</li> }</ul>
              } @else { <nx-skeleton-list [count]="3" /> }
            }
          }
        } @else if (svc.loading()) { <nx-skeleton-list /> }
        @else if (svc.error()) { <nx-error-state [message]="svc.error()!"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @else { <nx-empty-state icon="person-outline" title="Customer not found" /> }
      </main>
    </ion-content>
    @if (sheet(); as s) { <nx-receipt-sheet [kind]="s.kind" [paymentId]="s.id" (closed)="sheet.set(null)" /> }
  `,
  styles: `
    .me { display: flex; gap: 14px; align-items: center; }
    .me h1 { font: 700 19px var(--nx-font-display); margin: 0; }
    .me p { margin: 2px 0 6px; font-size: 13px; }
    .small { font-size: 12.5px; margin: -8px 0 0; }
    .rn-confirm .small { margin: 0; }
    .go { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 99px; background: var(--nx-primary-soft); color: var(--nx-primary); font: 600 13px var(--nx-font-body); text-decoration: none; }
    .log { list-style: none; margin: 0; padding: 4px 16px; font-size: 13.5px; }
    .log li { padding: 10px 0; display: flex; flex-direction: column; gap: 2px; }
    .log li + li { border-top: 1px solid var(--nx-line); }
    .log b { font-weight: 600; } .cap::first-letter { text-transform: uppercase; }
    .log span, .log small { color: var(--nx-muted); font-size: 12.5px; }
  `,
})
export class CustomerDetailPage {
  readonly svc = inject(CustomersService);
  private readonly toast = inject(ToastService);
  readonly id = input.required<string>();
  readonly c = computed(() => this.svc.byId(this.id()));
  readonly tab = signal<Tab>('account');
  readonly tabs = [{ key: 'account', label: 'Account' }, { key: 'money', label: 'Rent & loans' }, { key: 'activity', label: 'Activity' }] as const;
  readonly fresh = signal<NewInvite | null>(null);
  readonly ownerName = signal('');
  readonly asking = signal<'suspended' | 'deactivated' | null>(null);
  readonly reason = signal('');
  readonly busy = signal(false);
  readonly view = signal<PortalCustomer | null>(null);
  readonly viewError = signal<string | null>(null);
  readonly overview = computed(() => (this.view() ? portalOverview([this.view()!], todayIso()) : null));
  readonly activity = signal<CustomerActivity | null>(null);
  readonly actError = signal<string | null>(null);
  readonly sheet = signal<RecentPayment | null>(null);
  readonly limit = signal(5);
  readonly inviteLabel = computed(() => INVITE[inviteStatus(this.c()?.invite ?? null)].label);
  readonly status = STATUS;
  readonly login = LOGIN;
  readonly roles = rolesText;
  readonly chit = computed(() => (this.overview()?.chits ?? []).reduce((s, v) => ({ pending: s.pending + v.pending, overdue: s.overdue + v.overdue, paid: s.paid + v.totalPaid }), { pending: 0, overdue: 0, paid: 0 }));
  readonly notice = noticeStatus;
  readonly phone = formatPhone;
  readonly digits = phoneDigits;

  constructor() {
    // Just added: make the first link straight away.
    const first = (history.state as { invite?: boolean } | null)?.invite === true;
    void this.svc.load().then(() => { if (first && this.c()?.status === 'invited' && !this.c()?.invite) void this.makeInvite(); });
    void this.svc.settings().then((s) => this.ownerName.set(s.display_name)).catch(() => undefined);
    effect(() => {
      const t = this.tab();
      untracked(() => {
        if (t === 'money') void this.loadView();
        if (t === 'activity') void this.loadActivity();
      });
    });
  }

  at(iso: string): string {
    return when.format(new Date(iso));
  }

  async loadView(): Promise<void> {
    this.viewError.set(null);
    await this.svc.view(this.id()).then((v) => this.view.set(v), (e) => this.viewError.set(e instanceof Error ? e.message : 'Could not load.'));
  }

  async loadActivity(): Promise<void> {
    this.actError.set(null);
    await this.svc.activity(this.id()).then((v) => this.activity.set(v), (e) => this.actError.set(e instanceof Error ? e.message : 'Could not load.'));
  }

  ask(what: 'suspended' | 'deactivated'): void {
    this.reason.set('');
    this.asking.set(what);
  }

  async makeInvite(): Promise<void> {
    if (this.busy()) return;
    await this.run(async () => this.fresh.set(await this.svc.invite(this.id())));
  }

  async setStatus(to: 'active' | 'suspended' | 'deactivated'): Promise<void> {
    if (this.busy()) return;
    await this.run(async () => {
      await this.svc.setStatus(this.id(), to, this.reason().trim());
      this.asking.set(null);
      this.fresh.set(null);
      await this.toast.show(to === 'active' ? 'Account is active again' : to === 'suspended' ? 'Account suspended' : 'Account closed', 'success');
    });
  }

  private async run(job: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await job();
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
