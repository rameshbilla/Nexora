import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { DUE_STATE_LABEL, DueState, suggestedLateFee } from '../../shared/domain/rentals';
import { RentPayment } from '../../shared/models/domain';
import { ReceiptSheetComponent } from '../portal/receipt-sheet.component';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CountUpComponent } from '../../shared/ui/count-up.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { DUE_TONE, modeLabel, phoneDigits, rupeesInput, VERIFY_LABEL } from './rental-labels';
import { DueView, RentalsService } from './rentals.service';

type Tab = 'dues' | 'payments' | 'tenants' | 'terms' | 'history';

/** One agreement: balance, rent dues, payments (verify / reject / reverse), tenants, terms, revisions and history. */
@Component({
  selector: 'nx-agreement-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, CountUpComponent, EmptyStateComponent, InrPipe, ShortDatePipe, ReceiptSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Agreement" [fallback]="a() ? '/rentals/unit/' + a()!.unit_id : '/rentals'">
        @if (a(); as ag) {
          @if (ag.status !== 'ended') {
            <a class="nx-icon-btn" [routerLink]="['/rentals/agreement', ag.id, 'edit']" aria-label="Edit terms"><ion-icon name="create-outline"></ion-icon></a>
          }
        }
      </nx-back-header>
      <main class="nx-page">
        @if (a(); as ag) {
          <section class="rn-hero" aria-label="Balance">
            <ion-icon class="art" name="document-text-outline" aria-hidden="true"></ion-icon>
            <div class="top">
              <a class="k unit" [routerLink]="['/rentals/unit', ag.unit_id]">{{ svc.unitLabel(ag.unit_id) }}</a>
              <span class="st">{{ ag.status === 'active' ? 'Active' : ag.status === 'draft' ? 'Draft' : 'Ended' }}</span>
            </div>
            <div class="s">{{ ag.status === 'ended' ? svc.tenantNamesEver(ag.id) : svc.tenantNames(ag.id) }}</div>
            <div class="k" style="margin-top:12px">OUTSTANDING</div>
            <div class="v"><nx-count-up [value]="bal().outstanding" /></div>
            <div class="row">
              <span>Received<b>{{ bal().received | inr }}</b></span>
              <span>Advance<b>{{ bal().unallocated | inr }}</b></span>
              <span>To verify<b>{{ bal().pending | inr }}</b></span>
            </div>
          </section>

          @if (ag.status === 'draft') {
            <p class="rn-note"><ion-icon name="information-circle-outline"></ion-icon><span>This is a draft. No rent is created until you start it.</span></p>
            <a class="nx-btn" [routerLink]="['/rentals/agreement', ag.id, 'edit']">Review and start</a>
          } @else if (ag.status === 'active') {
            <div class="acts">
              <a class="nx-btn" [routerLink]="['/rentals/payment/new']" [queryParams]="{ agreement: ag.id }"><ion-icon name="cash-outline"></ion-icon> Record rent</a>
            </div>
          }

          <div class="nx-segment" role="tablist">
            @for (t of tabs; track t.key) {
              <button type="button" role="tab" [class.active]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="tab.set(t.key); open.set(null)">{{ t.label }}</button>
            }
          </div>

          @switch (tab()) {
            @case ('dues') {
              <div class="nx-list">
                @for (d of dues(); track d.due.id) {
                  <article class="nx-card item" [class.dim]="d.state === 'waived'">
                    <button type="button" class="ih" (click)="toggle(d.due.id)" [attr.aria-expanded]="open() === d.due.id">
                      <span class="body">
                        <b>{{ period(d) }}</b>
                        <span class="nx-muted small">Due {{ d.due.due_date | shortDate }}@if (d.due.notes) { · {{ d.due.notes }} }</span>
                      </span>
                      <span class="tr">
                        <b>{{ d.total | inr }}</b>
                        <span class="nx-pill" [class]="tone(d.state)">{{ label(d.state) }}</span>
                      </span>
                    </button>
                    @if (d.paid > 0 && d.state !== 'paid') { <div class="bar"><i [style.width.%]="(d.paid / d.total) * 100"></i></div> }
                    @if (open() === d.due.id) {
                      <dl class="nx-kv">
                        <dt>Rent</dt><dd>{{ d.due.rent_amount | inr }}</dd>
                        @if (d.due.late_fee) { <dt>Late fee</dt><dd>{{ d.due.late_fee | inr }}</dd> }
                        @if (d.due.adjustment) { <dt>Adjustment</dt><dd>{{ d.due.adjustment | inr }}</dd> }
                        <dt>Paid</dt><dd class="nx-in">{{ d.paid | inr }}</dd>
                        <dt>Left</dt><dd [class.nx-due]="d.outstanding > 0">{{ d.outstanding | inr }}</dd>
                      </dl>
                      @if (d.due.status === 'open') {
                        @if (lateFee(d); as fee) {
                          <p class="rn-note"><ion-icon name="alert-circle-outline"></ion-icon><span>Late by the terms: suggested fee {{ inr(fee) }}. Nothing is added unless you add it.</span></p>
                        }
                        <div class="mini">
                          <input inputmode="decimal" aria-label="Late fee ₹" placeholder="Late fee ₹" [value]="fee()" (input)="fee.set($any($event.target).value)" />
                          <button class="nx-btn sm" type="button" (click)="setFee(d)">Set late fee</button>
                        </div>
                        <div class="mini">
                          <input inputmode="decimal" aria-label="Adjustment ₹ (minus for discount)" placeholder="Adjust ₹ (−500 for discount)" [value]="adj()" (input)="adj.set($any($event.target).value)" />
                          <button class="nx-btn sm" type="button" (click)="setAdj(d)">Adjust</button>
                        </div>
                        @if (d.paid === 0) { <button class="nx-btn outline" type="button" (click)="waive(d, true)">Waive this rent</button> }
                      } @else if (d.due.status === 'waived') {
                        <button class="nx-btn outline" type="button" (click)="waive(d, false)">Charge this rent again</button>
                      }
                    }
                  </article>
                } @empty {
                  <nx-empty-state icon="calendar-outline" title="No rent yet" [text]="ag.status === 'draft' ? 'Start the agreement to create rent.' : 'Rent appears 10 days before it is due.'" />
                }
              </div>
            }

            @case ('payments') {
              <div class="nx-list">
                @for (p of payments(); track p.id) {
                  <article class="nx-card item" [class.dim]="p.status === 'reversed' || p.verification === 'rejected'">
                    <button type="button" class="ih" (click)="toggle(p.id)" [attr.aria-expanded]="open() === p.id">
                      <span class="nx-tile" [class.green]="p.verification === 'verified' && p.status === 'active'" [class.amber]="p.verification === 'unverified'" [class.red]="p.status === 'reversed' || p.verification === 'rejected'">
                        <ion-icon [name]="p.entry_type === 'reference' ? 'phone-portrait-outline' : 'cash-outline'"></ion-icon></span>
                      <span class="body">
                        <b>{{ mode(p) }}@if (payer(p)) { · {{ payer(p) }} }</b>
                        <span class="nx-muted small">{{ p.payment_date | shortDate }}@if (p.txn_reference) { · Ref {{ p.txn_reference }} }</span>
                      </span>
                      <span class="tr">
                        <b [class.strike]="p.status === 'reversed'">{{ p.amount | inr }}</b>
                        @if (p.status === 'reversed') { <span class="nx-pill bad">Reversed</span> }
                        @else { <span class="nx-pill" [class]="vl(p).tone">{{ vl(p).label }}</span> }
                      </span>
                    </button>
                    @if (open() === p.id) {
                      <dl class="nx-kv">
                        @if (p.payer_name) { <dt>Paid by</dt><dd>{{ p.payer_name }}</dd> }
                        @if (p.upi_app) { <dt>UPI app</dt><dd>{{ p.upi_app }}</dd> }
                        @if (p.bank_name) { <dt>Bank</dt><dd>{{ p.bank_name }}</dd> }
                        @if (p.txn_date) { <dt>Transaction date</dt><dd>{{ p.txn_date | shortDate }}</dd> }
                        @if (p.received_by) { <dt>Received by</dt><dd>{{ p.received_by }}</dd> }
                        @for (x of allocs(p.id); track x.id) { <dt>Paid towards {{ dueLabel(x.due_id) }}</dt><dd>{{ x.amount | inr }}</dd> }
                        @if (p.status === 'active' && p.verification === 'verified' && unalloc(p)) { <dt>Kept as advance</dt><dd class="nx-in">{{ unalloc(p) | inr }}</dd> }
                        @if (p.reversal_reason) { <dt>Reason</dt><dd>{{ p.reversal_reason }}</dd> }
                      </dl>
                      @if (p.notes) { <p class="nx-muted small">{{ p.notes }}</p> }
                      @if (p.status === 'active' && p.verification === 'unverified') {
                        <p class="rn-note"><ion-icon name="shield-checkmark-outline"></ion-icon><span>Check your bank or UPI app for this reference. Nexora does not check banks; it counts this only after you verify it.</span></p>
                        <div class="two">
                          <button class="nx-btn sm" type="button" (click)="verify(p)">Verified, it came in</button>
                          <button class="nx-btn sm danger" type="button" (click)="ask.set({ kind: 'reject', id: p.id })">Reject</button>
                        </div>
                      } @else if (p.status === 'active' && p.verification === 'verified') {
                        <button class="nx-btn outline" type="button" (click)="receipt.set(p.id)"><ion-icon name="receipt-outline"></ion-icon> Rent receipt (PDF)</button>
                        <button class="nx-btn outline" type="button" (click)="ask.set({ kind: 'reverse', id: p.id })">Reverse this payment</button>
                      }
                      @if (ask()?.id === p.id) {
                        <div class="rn-confirm nx-card">
                          <b>{{ ask()!.kind === 'reject' ? 'Reject this payment?' : 'Reverse this payment?' }}</b>
                          <span class="nx-muted small">The record stays in the history; the rent it paid becomes unpaid again.</span>
                          <input class="reason" aria-label="Reason" placeholder="Reason (e.g. not received, entered twice)" [value]="reason()" (input)="reason.set($any($event.target).value)" />
                          <div class="btns">
                            <button class="nx-btn outline" type="button" (click)="ask.set(null)">Cancel</button>
                            <button class="nx-btn danger" type="button" (click)="confirmAsk()">{{ ask()!.kind === 'reject' ? 'Reject' : 'Reverse' }}</button>
                          </div>
                        </div>
                      }
                    }
                  </article>
                } @empty {
                  <nx-empty-state icon="cash-outline" title="No payments yet" />
                }
              </div>
            }

            @case ('tenants') {
              <div class="nx-list">
                @for (t of tenants(); track t.link.id) {
                  <article class="nx-card item" [class.dim]="!t.current">
                    <div class="ih static">
                      <span class="av">{{ initials(t.tenant?.full_name) }}</span>
                      <span class="body">
                        <a class="tn" [routerLink]="['/rentals/tenant', t.link.tenant_id]"><b>{{ t.tenant?.full_name ?? 'Tenant' }}</b>@if (t.link.is_primary) { <small class="star">★ Primary</small> }</a>
                        <span class="nx-muted small">{{ t.link.occupancy_start | shortDate }} – {{ t.link.occupancy_end ? (t.link.occupancy_end | shortDate) : 'now' }}
                          @if (share(t.link.tenant_id); as s) { · share {{ s }} }
                          @if (paidBy(t.link.tenant_id)) { · paid {{ inr(paidBy(t.link.tenant_id)) }} }</span>
                      </span>
                      @if (t.tenant?.mobile_number && t.link.contact_permission) {
                        <a class="round" [href]="'tel:' + t.tenant!.mobile_number" aria-label="Call"><ion-icon name="call-outline"></ion-icon></a>
                        <a class="round" [href]="'https://wa.me/' + digits(t.tenant!.mobile_number)" target="_blank" rel="noopener" aria-label="WhatsApp"><ion-icon name="logo-whatsapp"></ion-icon></a>
                      }
                    </div>
                    @if (t.current && ag.status === 'active') {
                      @if (moveOutId() === t.link.id) {
                        <div class="mini">
                          <input type="date" aria-label="Move-out date" [value]="moveOutOn()" (change)="moveOutOn.set($any($event.target).value)" />
                          <button class="nx-btn sm" type="button" (click)="moveOut(t.link.id)">Move out</button>
                        </div>
                      } @else {
                        <button type="button" class="link" (click)="moveOutId.set(t.link.id)">Tenant leaving?</button>
                      }
                    }
                  </article>
                }
              </div>
              @if (ag.status === 'active') {
                <section class="nx-card add">
                  <b>Add a tenant</b>
                  <select aria-label="Tenant" [value]="addTenantId()" (change)="addTenantId.set($any($event.target).value)">
                    <option value="">Choose a saved tenant…</option>
                    @for (t of svc.tenants(); track t.id) { <option [value]="t.id">{{ t.full_name }}</option> }
                  </select>
                  <div class="mini">
                    <input type="date" aria-label="Moving in on" [value]="addFrom()" (change)="addFrom.set($any($event.target).value)" />
                    <button class="nx-btn sm" type="button" [disabled]="!addTenantId()" (click)="addTenant()">Add</button>
                  </div>
                  <a class="link" routerLink="/rentals/tenant/new">+ Save a new tenant first</a>
                </section>
              }
            }

            @case ('terms') {
              <section class="nx-card">
                <dl class="nx-kv">
                  <dt>Rent</dt><dd>{{ ag.monthly_rent | inr }} / {{ ag.billing_frequency === 'weekly' ? 'week' : 'month' }}</dd>
                  <dt>Billing</dt><dd>{{ billing() }}</dd>
                  <dt>Start</dt><dd>{{ ag.start_date | shortDate }}</dd>
                  @if (ag.first_billing_date) { <dt>Bill from</dt><dd>{{ ag.first_billing_date | shortDate }}</dd> }
                  <dt>End</dt><dd>{{ ag.ended_on ? (ag.ended_on | shortDate) + ' (ended)' : ag.end_date ? (ag.end_date | shortDate) : 'Open' }}</dd>
                  <dt>Deposit</dt><dd>{{ ag.deposit_received | inr }} of {{ ag.deposit_amount | inr }}</dd>
                  <dt>Grace</dt><dd>{{ ag.grace_days }} days</dd>
                  <dt>Late fee</dt><dd>{{ lateTerms() }}</dd>
                  <dt>Part periods</dt><dd>{{ ag.proration === 'daily' ? 'By days stayed' : 'Full period' }}</dd>
                  <dt>Who pays</dt><dd>{{ ag.responsibility_type === 'joint' ? 'Jointly' : ag.responsibility_type === 'equal' ? 'Equal split' : 'Custom split' }}</dd>
                </dl>
              </section>

              <div class="nx-section-head"><h2>Rent revisions</h2></div>
              <div class="nx-list">
                @for (r of revisions(); track r.id) {
                  <div class="nx-row"><span class="nx-tile teal"><ion-icon name="trending-up-outline"></ion-icon></span>
                    <span class="body"><span class="title">{{ r.monthly_rent | inr }}</span><span class="sub">From {{ r.effective_date | shortDate }}@if (r.note) { · {{ r.note }} }</span></span></div>
                } @empty { <p class="nx-muted small">No revisions. The rent above applies throughout.</p> }
              </div>
              @if (ag.status === 'active') {
                <section class="nx-card add">
                  <b>Revise rent</b>
                  <div class="mini">
                    <input inputmode="decimal" aria-label="New rent ₹" placeholder="New rent ₹" [value]="revRent()" (input)="revRent.set($any($event.target).value)" />
                    <input type="date" aria-label="Effective from" [value]="revFrom()" (change)="revFrom.set($any($event.target).value)" />
                  </div>
                  <input class="reason" aria-label="Note" placeholder="Note (optional)" [value]="revNote()" (input)="revNote.set($any($event.target).value)" />
                  <button class="nx-btn sm" type="button" (click)="revise()">Save revision</button>
                  <span class="nx-muted small">Applies to rent periods starting on or after that date that are not created yet.</span>
                </section>

                <section class="nx-card add end">
                  <b>End agreement</b>
                  <div class="mini">
                    <input type="date" aria-label="Last day" [value]="endOn()" (change)="endOn.set($any($event.target).value)" />
                    <input aria-label="Reason" placeholder="Reason (optional)" [value]="endReason()" (input)="endReason.set($any($event.target).value)" />
                  </div>
                  <button class="nx-btn sm danger" type="button" (click)="endAgreement()">End on this date</button>
                  <span class="nx-muted small">Tenants move out and the unit becomes vacant. Unpaid rent for later periods is cancelled; everything stays in the history.</span>
                </section>
              }
            }

            @case ('history') {
              <ol class="log">
                @for (h of history(); track h.id) {
                  <li><b>{{ h.action }}</b>@if (h.detail) { <span> · {{ h.detail }}</span> }<small>{{ when(h.created_at) }}</small></li>
                } @empty { <li class="nx-muted">Nothing yet.</li> }
              </ol>
            }
          }
        } @else if (!svc.loading()) {
          <nx-empty-state icon="document-text-outline" title="Agreement not found" />
        }
      </main>
    </ion-content>
    @if (receipt(); as r) { <nx-receipt-sheet kind="rent" [paymentId]="r" (closed)="receipt.set(null)" /> }
  `,
  styles: `
    .top { display: flex; justify-content: space-between; align-items: center; }
    .unit { color: #fff; text-decoration: none; font-weight: 600; }
    .st { background: rgba(255,255,255,.22); border-radius: 99px; padding: 3px 10px; font-size: 11.5px; font-weight: 600; }
    .acts { display: flex; gap: 8px; }
    .item { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; }
    .item.dim { opacity: .62; }
    .ih { display: flex; align-items: center; gap: 12px; background: none; border: 0; padding: 0; text-align: left; color: inherit; font: inherit; cursor: pointer; width: 100%; }
    .ih.static { cursor: default; }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .tr { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; font-family: var(--nx-font-display); font-variant-numeric: tabular-nums; }
    .strike { text-decoration: line-through; }
    .small { font-size: 12.5px; }
    .bar { height: 6px; border-radius: 99px; background: var(--nx-surface-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--nx-warning); border-radius: inherit; }
    .mini { display: flex; gap: 6px; }
    .mini input, .reason, .add select { flex: 1; min-width: 0; font: 400 14px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 10px; }
    .mini .nx-btn { height: auto; white-space: nowrap; }
    .two { display: flex; gap: 8px; }
    .two .nx-btn { flex: 1; }
    .av { width: 40px; height: 40px; border-radius: 50%; background: var(--nx-primary-soft); color: var(--nx-primary); display: grid; place-items: center; font: 700 14px var(--nx-font-display); flex: none; }
    .tn { color: inherit; text-decoration: none; }
    .star { color: var(--nx-warning); margin-left: 6px; font-size: 11.5px; }
    .round { width: 38px; height: 38px; border-radius: 50%; border: 1.5px solid var(--nx-line); color: var(--nx-primary); display: grid; place-items: center; font-size: 18px; flex: none; }
    .link { background: none; border: 0; color: var(--nx-primary); font: 600 13px var(--nx-font-body); cursor: pointer; padding: 0; text-align: left; text-decoration: none; }
    .add { display: flex; flex-direction: column; gap: 10px; }
    .add .nx-btn.sm { align-self: flex-start; }
    .log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
    .log li { position: relative; padding: 0 0 14px 20px; border-left: 2px solid var(--nx-line); margin-left: 6px; font-size: 13.5px; }
    .log li::before { content: ''; position: absolute; left: -6px; top: 3px; width: 10px; height: 10px; border-radius: 50%; background: var(--nx-primary); }
    .log b { text-transform: capitalize; }
    .log small { display: block; color: var(--nx-muted); font-size: 11.5px; margin-top: 2px; }
  `,
})
export class AgreementDetailPage implements OnInit {
  protected readonly svc = inject(RentalsService);
  private readonly toast = inject(ToastService);
  readonly id = input.required<string>();

  protected readonly tabs: ReadonlyArray<{ key: Tab; label: string }> = [
    { key: 'dues', label: 'Rent' }, { key: 'payments', label: 'Payments' }, { key: 'tenants', label: 'Tenants' },
    { key: 'terms', label: 'Terms' }, { key: 'history', label: 'History' },
  ];
  protected readonly tab = signal<Tab>('dues');
  protected readonly open = signal<string | null>(null);
  protected readonly ask = signal<{ kind: 'reject' | 'reverse'; id: string } | null>(null);
  protected readonly receipt = signal<string | null>(null);
  protected readonly reason = signal('');
  protected readonly fee = signal('');
  protected readonly adj = signal('');
  protected readonly moveOutId = signal<string | null>(null);
  protected readonly moveOutOn = signal(todayIso());
  protected readonly addTenantId = signal('');
  protected readonly addFrom = signal(todayIso());
  protected readonly revRent = signal('');
  protected readonly revFrom = signal(todayIso());
  protected readonly revNote = signal('');
  protected readonly endOn = signal(todayIso());
  protected readonly endReason = signal('');

  protected readonly a = computed(() => this.svc.agreement(this.id()));
  protected readonly bal = computed(() => this.svc.balance(this.id()));
  protected readonly dues = computed(() => [...this.svc.dueViews(this.id())].reverse());
  protected readonly payments = computed(() => this.svc.paymentsOf(this.id()));
  protected readonly tenants = computed(() => this.svc.tenantLinks(this.id()));
  protected readonly revisions = computed(() => this.svc.revisionsOf(this.id()));
  protected readonly history = computed(() => this.svc.auditOf(this.id()));
  private readonly shareMap = computed(() => {
    const a = this.a();
    if (!a || a.responsibility_type === 'joint') return new Map<string, number>();
    return new Map(this.svc.shares(this.id(), a.monthly_rent).map(s => [s.tenant_id, s.share ?? 0]));
  });
  private readonly paidMap = computed(() => {
    const m = new Map<string, number>();
    for (const p of this.payments()) if (p.tenant_id && p.status === 'active' && p.verification === 'verified') m.set(p.tenant_id, (m.get(p.tenant_id) ?? 0) + p.amount);
    return m;
  });

  protected readonly digits = phoneDigits;
  protected readonly inr = formatInr;

  ngOnInit(): void {
    void this.svc.load();
  }

  protected toggle(id: string): void {
    this.open.set(this.open() === id ? null : id);
    this.ask.set(null);
    this.reason.set('');
    const d = this.svc.dueViews(this.id()).find(x => x.due.id === id);
    if (d) {
      this.fee.set(rupeesInput(d.due.late_fee || this.lateFee(d)));
      this.adj.set(rupeesInput(d.due.adjustment));
    }
  }

  protected tone(s: DueState): string { return DUE_TONE[s]; }
  protected label(s: DueState): string { return DUE_STATE_LABEL[s]; }
  protected vl(p: RentPayment) { return VERIFY_LABEL[p.verification]; }
  protected mode(p: RentPayment): string { return modeLabel(p.payment_mode); }
  protected payer(p: RentPayment): string { return p.tenant_id ? this.svc.tenant(p.tenant_id)?.full_name ?? '' : p.payer_name; }
  protected allocs(id: string) { return this.svc.allocationsOfPayment(id); }
  protected unalloc(p: RentPayment): number { return p.amount - this.allocs(p.id).reduce((s, x) => s + x.amount, 0); }
  protected share(tenantId: string): string { const s = this.shareMap().get(tenantId); return s ? formatInr(s) : ''; }
  protected paidBy(tenantId: string): number { return this.paidMap().get(tenantId) ?? 0; }

  protected period(d: DueView): string {
    const s = new Date(d.due.period_start + 'T00:00:00');
    const whole = d.due.notes !== 'Part period' && this.a()?.billing_frequency === 'monthly' && this.a()?.billing_cycle_type === 'calendar_month';
    return whole ? s.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : `${this.short(d.due.period_start)} – ${this.short(d.due.period_end)}`;
  }

  protected dueLabel(dueId: string): string {
    const d = this.svc.duesOf(this.id()).find(x => x.id === dueId);
    return d ? this.short(d.period_start) : 'rent';
  }

  private short(iso: string): string {
    return new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  protected when(ts: string): string {
    return new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  protected lateFee(d: DueView): number {
    const a = this.a();
    return a && d.due.status === 'open' ? suggestedLateFee(a, d.due, d.outstanding, todayIso()) : 0;
  }

  protected billing(): string {
    const a = this.a()!;
    if (a.billing_frequency === 'weekly') return 'Weekly';
    if (a.billing_cycle_type === 'move_in_date') return 'Monthly, from move-in day';
    return `Monthly, due on ${a.rent_due_day}${a.rent_due_day > 28 ? (a.month_end_fallback === 'last_day' ? ' (or month end)' : ' (or the 1st)') : ''}`;
  }

  protected lateTerms(): string {
    const a = this.a()!;
    switch (a.late_fee_type) {
      case 'flat': return `${formatInr(a.late_fee_amount)} once`;
      case 'per_day': return `${formatInr(a.late_fee_amount)} per day`;
      case 'percent': return `${a.late_fee_percent_bps / 100}% of unpaid`;
      default: return 'None';
    }
  }

  protected initials(name: string | undefined): string {
    return (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  }

  private async run(fn: () => Promise<unknown>, done: string): Promise<void> {
    try {
      await fn();
      void this.toast.show(done, 'success');
    } catch (e) {
      void this.toast.error(e);
    }
  }

  protected setFee(d: DueView) { return this.run(() => this.svc.setLateFee(d.due.id, parseRupees(this.fee()) ?? 0), 'Late fee saved'); }
  protected setAdj(d: DueView) {
    const v = this.adj().trim();
    const neg = v.startsWith('-') || v.startsWith('−');
    const amt = parseRupees(v.replace(/^[-−]/, '')) ?? 0;
    return this.run(() => this.svc.setAdjustment(d.due.id, neg ? -amt : amt, neg ? 'Discount' : 'Adjusted'), 'Rent adjusted');
  }
  protected waive(d: DueView, on: boolean) { return this.run(() => this.svc.waiveDue(d.due.id, on), on ? 'Rent waived' : 'Rent charged again'); }
  protected verify(p: RentPayment) { return this.run(() => this.svc.verifyPayment(p.id), 'Payment verified'); }

  protected async confirmAsk(): Promise<void> {
    const a = this.ask();
    if (!a) return;
    await this.run(() => (a.kind === 'reject' ? this.svc.rejectPayment(a.id, this.reason().trim()) : this.svc.reversePayment(a.id, this.reason().trim())),
      a.kind === 'reject' ? 'Payment rejected' : 'Payment reversed');
    this.ask.set(null);
  }

  protected async moveOut(linkId: string): Promise<void> {
    await this.run(() => this.svc.moveOut(linkId, this.moveOutOn()), 'Tenant moved out');
    this.moveOutId.set(null);
  }

  protected async addTenant(): Promise<void> {
    await this.run(() => this.svc.addTenant(this.id(), { tenant_id: this.addTenantId(), is_primary: false, contact_permission: true, rent_share_amount: null, rent_share_bps: null }, this.addFrom()), 'Tenant added');
    this.addTenantId.set('');
  }

  protected async revise(): Promise<void> {
    await this.run(() => this.svc.reviseRent(this.id(), this.revFrom(), parseRupees(this.revRent()) ?? 0, this.revNote().trim()), 'Rent revision saved');
    this.revRent.set('');
    this.revNote.set('');
  }

  protected async endAgreement(): Promise<void> {
    await this.run(() => this.svc.endAgreement(this.id(), this.endOn(), this.endReason().trim()), 'Agreement ended');
  }
}
