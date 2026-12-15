import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { POLICY_TYPES } from '../../shared/domain/catalog';
import { relativeDue, shortDate } from '../../shared/domain/dates';
import { maskNumber, PolicyStatus, yearlyPremium } from '../../shared/domain/policy-schedule';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../shared/ui/pipes';
import { FinanceService } from '../finance/finance.service';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { PoliciesService } from './policies.service';

const STATUS: Record<PolicyStatus, { label: string; tone: string }> = {
  active: { label: 'Premiums ongoing', tone: 'info' },
  premiums_complete: { label: 'All premiums paid · awaiting maturity', tone: 'ok' },
  matured: { label: 'Matured', tone: 'ok' },
  expired: { label: 'Expired', tone: 'bad' },
  overdue: { label: 'Premium overdue', tone: 'bad' },
  renewal_due: { label: 'Renewal due', tone: 'warn' },
};

@Component({
  selector: 'nx-policy-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, LongDatePipe, TxnIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Policy" fallback="/finance/policies">
        @if (policy()) { <a class="nx-icon-btn" [routerLink]="['/finance/policies', id(), 'edit']" aria-label="Edit policy"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (policy(); as p) {
          <section class="nx-hero head">
            <ion-icon [name]="meta().icon"></ion-icon>
            <b class="name">{{ p.plan_name }}</b>
            <span>{{ p.insurer }} · Policy {{ mask(p.policy_no_last4) }}</span>
            <span class="nx-amount big">{{ p.sum_insured | inr }}</span>
            <span class="small">{{ p.policy_type === 'vehicle' || p.policy_type === 'health' ? 'Sum insured' : 'Sum assured' }}</span>
          </section>
          @if (p.status === 'suggested') {
            <div class="nx-banner warn"><ion-icon name="sparkles"></ion-icon><span style="flex:1">Found automatically. Check the details, then confirm.</span>
              <button class="nx-btn sm" type="button" (click)="confirm()">Confirm</button></div>
          }

          @if (schedule(); as s) {
            <section class="nx-card sched" aria-label="Premium status">
              <div class="sh"><h2>Premium status</h2><span class="nx-pill" [class]="'nx-pill ' + status(s.status).tone">{{ status(s.status).label }}</span></div>
              <div class="bar" role="progressbar" [attr.aria-valuenow]="s.progressPct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="s.dueSoFar + ' of ' + s.total + ' premiums due so far'"><i [style.width.%]="s.progressPct"></i></div>
              <div class="grid">
                <div><span>Premiums due so far</span><b>{{ s.dueSoFar }} of {{ s.total }}</b></div>
                <div><span>Pending premiums</span><b>{{ s.remaining }}</b></div>
                <div><span>Recorded as paid</span><b>{{ payments().length ? s.paid : '—' }}</b></div>
                <div><span>Missed / not recorded</span><b [class.nx-out]="s.missed > 0">{{ payments().length ? s.missed : '—' }}</b></div>
                <div><span>Next premium</span><b>{{ s.nextDue ? (s.nextDue | longDate) : 'None' }}</b>@if (s.nextDue) { <small>{{ due(s.nextDue) }}</small> }</div>
                <div><span>Premiums until</span><b>{{ s.premiumEnd | longDate }}</b>@if (s.monthsToPremiumEnd) { <small>{{ months(s.monthsToPremiumEnd) }} left</small> }</div>
                @if (s.maturity) { <div><span>Maturity</span><b>{{ s.maturity | longDate }}</b>@if (s.monthsToMaturity) { <small>in {{ months(s.monthsToMaturity) }}</small> }</div> }
                <div><span>Total premiums</span><b>{{ s.totalPayable | inr }}</b></div>
                <div><span>Still to pay</span><b>{{ s.pendingAmount | inr }}</b></div>
              </div>
              @if (!payments().length) { <p class="nx-muted small">Link your premium payments below to track which instalments are actually paid.</p> }
            </section>
          } @else if (!p.start_date) {
            <div class="nx-banner info"><ion-icon name="information-circle-outline"></ion-icon><span>Add the policy start date and when premiums stop to see paid, pending and due premiums. <a [routerLink]="['/finance/policies', id(), 'edit']">Edit policy</a></span></div>
          }

          <dl class="nx-card nx-kv">
            <dt>Type</dt><dd>{{ meta().label }}</dd>
            <dt>Policy number</dt><dd>{{ mask(p.policy_no_last4) }}</dd>
            <dt>Premium</dt><dd>{{ p.premium | inr }} / {{ freq(p.premium_frequency) }}</dd>
            @if (p.premium_frequency !== 'single' && p.premium_frequency !== 'yearly') { <dt>Per year</dt><dd>{{ perYear() | inr }}</dd> }
            @if (p.start_date) { <dt>Started</dt><dd>{{ p.start_date | longDate }}</dd> }
            @if (p.renewal_date) { <dt>Next renewal</dt><dd>{{ p.renewal_date | longDate }} <span class="nx-muted">· {{ due(p.renewal_date) }}</span></dd> }
            @if (p.expiry_date) { <dt>Cover ends</dt><dd>{{ p.expiry_date | longDate }}</dd> }
            @if (p.maturity_date) { <dt>Maturity</dt><dd>{{ p.maturity_date | longDate }}</dd> }
            <dt>Nominee</dt><dd>{{ p.nominee_name ?? '—' }}</dd>
          </dl>

          <div class="nx-section-head"><h2>Premium payments</h2><span class="nx-muted total">{{ paidTotal() | inr }} paid</span></div>
          <div class="nx-list">
            @for (t of payments(); track t.id) {
              <div class="nx-row">
                <nx-txn-icon [photo]="photos.photoOf('transaction', t.id)" [bank]="fin.describe(t).bank" icon="arrow-up" color="red" direction="debit" />
                <a class="body" [routerLink]="['/finance/transactions', t.id]"><span class="title">{{ fin.describe(t).label }}</span><span class="sub">{{ date(t.txn_at) }}{{ t.status === 'suggested' ? ' · to review' : '' }}</span></a>
                <span class="trail"><b class="nx-amount nx-out">−{{ t.amount | inr }}</b><button class="unlink" type="button" (click)="unlink(t.id)" aria-label="Remove from this policy">Remove</button></span>
              </div>
            } @empty {
              <nx-empty-state icon="receipt-outline" title="No payments linked yet" text="Payments for this policy appear here. Only expenses are shown." />
            }
          </div>

          @if (suggestions().length) {
            <section class="nx-card sugg" aria-label="Possible payments">
              <div class="sh"><h2>Possible premium payments</h2>
                @if (suggestions().length > 1) { <button class="nx-btn sm" type="button" (click)="linkAll()" [disabled]="busy()">Add all {{ suggestions().length }}</button> }</div>
              @for (c of suggestions(); track c.transaction.id) {
                <div class="cand">
                  <span class="body"><b>{{ fin.describe(c.transaction).label }}</b><small class="nx-muted">{{ date(c.transaction.txn_at) }} · {{ c.reasons.join(', ') }}</small></span>
                  <b class="nx-amount">{{ c.transaction.amount | inr }}</b>
                  <button class="nx-btn sm outline" type="button" (click)="link(c.transaction.id)" [disabled]="busy()">Add</button>
                </div>
              }
            </section>
          }

          @if (confirmDelete()) {
            <div class="nx-card" role="alertdialog"><p>Delete this policy and its renewal reminders? Linked payments stay in your transactions.</p>
              <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()">Delete</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div></div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete policy</button>
          }
        } @else {
          <nx-empty-state icon="shield-outline" title="Policy not found" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; gap: 2px; }
    .head ion-icon { font-size: 30px; margin-bottom: 6px; }
    .name { font-family: var(--nx-font-display); font-size: 18px; }
    .big { font-size: 28px; margin-top: 10px; }
    .small { font-size: 12px; opacity: .85; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .sched { display: flex; flex-direction: column; gap: 12px; }
    .sh { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .bar { height: 8px; border-radius: 4px; background: var(--nx-surface-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--nx-primary); border-radius: 4px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .grid div { background: var(--nx-surface-2); border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .grid span { font-size: 11px; color: var(--nx-muted); }
    .grid b { font-size: 14px; font-variant-numeric: tabular-nums; }
    .grid small { font-size: 11px; color: var(--nx-muted); }
    .total { font-size: 13px; }
    .nx-row .body { text-decoration: none; color: inherit; }
    .trail { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
    .unlink { background: none; border: 0; padding: 0; color: var(--nx-muted); font: 12px var(--nx-font-body); cursor: pointer; text-decoration: underline; }
    .sugg { display: flex; flex-direction: column; gap: 10px; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 40%, transparent); }
    .cand { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; }
    .cand .body { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 13.5px; }
    .cand small { font-size: 11.5px; }
  `,
})
export class PolicyDetailPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(PoliciesService);
  readonly fin = inject(FinanceService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly policy = computed(() => this.svc.policies().find((p) => p.id === this.id()));
  readonly meta = computed(() => POLICY_TYPES[this.policy()?.policy_type ?? 'general']);
  readonly payments = computed(() => this.svc.policyPayments(this.id()));
  readonly paidTotal = computed(() => this.payments().reduce((s, t) => s + t.amount, 0));
  readonly suggestions = computed(() => (this.policy() ? this.svc.policySuggestions(this.policy()!) : []));
  readonly schedule = computed(() => (this.policy() ? this.svc.schedule(this.policy()!) : null));
  readonly perYear = computed(() => (this.policy() ? yearlyPremium(this.policy()!) : 0));
  readonly confirmDelete = signal(false);
  readonly busy = signal(false);

  ngOnInit(): void {
    void this.svc.load();
  }

  mask(v: string | null) {
    return maskNumber(v);
  }

  status(s: PolicyStatus) {
    return STATUS[s];
  }

  freq(f: string) {
    return { yearly: 'year', half_yearly: 'half-year', quarterly: 'quarter', monthly: 'month', single: 'single premium' }[f] ?? f;
  }

  due(iso: string) {
    return relativeDue(iso);
  }

  date(iso: string) {
    return `${shortDate(iso)} ${new Date(iso).getFullYear()}`;
  }

  months(n: number) {
    const y = Math.floor(n / 12);
    const m = n % 12;
    return [y ? `${y} yr${y === 1 ? '' : 's'}` : '', m ? `${m} mo` : ''].filter(Boolean).join(' ') || 'under a month';
  }

  private async run(fn: () => Promise<unknown>, done: string) {
    this.busy.set(true);
    try {
      await fn();
      await this.toast.show(done, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  link(txnId: string) {
    return this.run(() => this.svc.linkPayment(txnId, { policyId: this.id() }), 'Payment added to this policy');
  }

  linkAll() {
    const ids = this.suggestions().map((c) => c.transaction.id);
    return this.run(async () => {
      for (const id of ids) await this.svc.linkPayment(id, { policyId: this.id() });
    }, `${ids.length} payments added`);
  }

  unlink(txnId: string) {
    return this.run(() => this.svc.unlinkPayment(txnId), 'Removed from this policy');
  }

  async confirm() {
    await this.run(() => this.svc.updatePolicy(this.id(), { status: 'confirmed' }), 'Policy confirmed');
  }

  async remove() {
    try {
      await this.svc.removePolicy(this.id());
      await this.toast.show('Policy deleted', 'success');
      await this.nav.navigateBack('/finance/policies');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
