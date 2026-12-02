import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { shareText } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { shortDate } from '../../shared/domain/dates';
import { RefundCase, refundComplaint } from '../../shared/domain/money-care';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { MoneyCareService } from './money-care.service';

type Tab = 'fees' | 'refunds' | 'autopay';
type Period = 'year' | 'fy' | '12m';

@Component({
  selector: 'nx-money-care',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Money care" fallback="/tabs/finance" />
      <main class="nx-page">
        <div class="nx-segment" role="tablist" aria-label="Money care">
          <button type="button" role="tab" [class.active]="tab() === 'fees'" [attr.aria-selected]="tab() === 'fees'" (click)="tab.set('fees')">Bank fees</button>
          <button type="button" role="tab" [class.active]="tab() === 'refunds'" [attr.aria-selected]="tab() === 'refunds'" (click)="tab.set('refunds')">
            Refunds @if (mc.overdueRefunds().length) { <span class="badge">{{ mc.overdueRefunds().length }}</span> }</button>
          <button type="button" role="tab" [class.active]="tab() === 'autopay'" [attr.aria-selected]="tab() === 'autopay'" (click)="tab.set('autopay')">AutoPay ({{ mc.activeMandates().length }})</button>
        </div>

        @switch (tab()) {
          @case ('fees') {
            <section class="nx-hero sum">
              <span class="k">Bank charges you paid {{ periodLabel() }}</span>
              <span class="nx-amount big">{{ fees().total | inr }}</span>
              <span class="k">{{ fees().count }} charge{{ fees().count === 1 ? '' : 's' }} found in your bank SMS</span>
            </section>
            <div class="nx-segment small-seg" role="radiogroup" aria-label="Period">
              <button type="button" role="radio" [attr.aria-checked]="period() === 'year'" [class.active]="period() === 'year'" (click)="period.set('year')">This year</button>
              <button type="button" role="radio" [attr.aria-checked]="period() === 'fy'" [class.active]="period() === 'fy'" (click)="period.set('fy')">This FY</button>
              <button type="button" role="radio" [attr.aria-checked]="period() === '12m'" [class.active]="period() === '12m'" (click)="period.set('12m')">Last 12 months</button>
            </div>
            <div class="nx-list">
              @for (k of fees().byKind; track k.kind) {
                <div class="nx-card fee">
                  <div class="top"><b>{{ k.label }}</b><span class="nx-amount nx-out">{{ k.amount | inr }}</span></div>
                  <span class="nx-muted small">{{ k.count }} time{{ k.count === 1 ? '' : 's' }}</span>
                  <p class="tip"><ion-icon name="bulb-outline"></ion-icon> {{ k.tip }}</p>
                </div>
              } @empty {
                <nx-empty-state icon="checkmark-done-circle-outline" title="No bank charges found" text="Nice. Nexora checks every bank SMS for SMS, ATM, minimum-balance, late-fee, interest and other charges." />
              }
            </div>
            @if (fees().byBank.length > 1) {
              <div class="nx-section-head"><h2>By bank</h2></div>
              <div class="nx-list">
                @for (b of fees().byBank; track b.bank) { <div class="nx-row"><span class="body"><span class="title">{{ b.bank }}</span></span><span class="trail nx-out">{{ b.amount | inr }}</span></div> }
              </div>
            }
            @if (recentFees().length) {
              <div class="nx-section-head"><h2>Recent charges</h2></div>
              <div class="nx-list">
                @for (f of recentFees(); track f.key) {
                  <a class="nx-row" [routerLink]="f.transactionId ? ['/finance/transactions', f.transactionId] : ['/messages', f.messageId]">
                    <span class="body"><span class="title">{{ label(f.kind) }}{{ f.bank ? ' · ' + f.bank : '' }}</span><span class="sub">{{ date(f.at) }}</span></span>
                    <span class="trail nx-out">−{{ f.amount | inr }}</span>
                  </a>
                }
              </div>
            }
            <p class="nx-muted small">Tip: banks often reverse a first-time penalty if you ask. Call or chat with your bank and quote the date and amount.</p>
          }

          @case ('refunds') {
            <div class="nx-grid-3">
              <div class="nx-card sm"><span class="nx-muted">Late</span><b class="nx-out">{{ mc.overdueRefunds().length }}</b></div>
              <div class="nx-card sm"><span class="nx-muted">Waiting</span><b>{{ waitingCount() }}</b></div>
              <div class="nx-card sm"><span class="nx-muted">Pending amount</span><b class="nx-amount">{{ pendingAmount() | inr }}</b></div>
            </div>
            <div class="nx-list">
              @for (r of mc.refunds(); track r.key) {
                <div class="nx-card refund" [class.late]="r.state === 'overdue'">
                  <div class="top"><b>{{ r.merchant }}</b><span class="nx-amount">{{ r.amount | inr }}</span></div>
                  <span class="nx-muted small">Started {{ date(r.initiatedAt) }}{{ r.reference ? ' · Ref ' + r.reference : '' }}</span>
                  @switch (r.state) {
                    @case ('received') { <span class="nx-pill ok">Received{{ r.creditAt ? ' on ' + date(r.creditAt) : '' }}</span> }
                    @case ('waiting') { <span class="nx-pill info">Expected by {{ date(r.expectedBy) }}</span> }
                    @case ('overdue') { <span class="nx-pill bad">Late: was due {{ date(r.expectedBy) }}</span> }
                  }
                  @if (r.state !== 'received') {
                    <div class="acts">
                      @if (r.state === 'overdue') { <button class="link" type="button" (click)="complain(r)"><ion-icon name="chatbox-ellipses-outline"></ion-icon> Complaint message</button> }
                      <button class="link" type="button" (click)="received(r)">I got it</button>
                      <a class="link" [routerLink]="['/messages', r.messageId]">Message</a>
                    </div>
                  } @else if (r.creditId) {
                    <div class="acts"><a class="link" [routerLink]="['/finance/transactions', r.creditId]">View credit</a></div>
                  }
                </div>
              } @empty {
                <nx-empty-state icon="return-down-back-outline" title="No refunds to track" text="When a merchant or bank says a refund is initiated, Nexora watches for the money and tells you if it is late." />
              }
            </div>
            <p class="nx-muted small">A refund is marked received when a credit of the same amount arrives. If it went to a card or wallet, tap "I got it". If a refund is very late, you can also complain to your bank or the RBI Ombudsman (cms.rbi.org.in) after 30 days.</p>
          }

          @case ('autopay') {
            @if (mc.upcomingAutopay().length) {
              <div class="nx-banner info" role="status"><ion-icon name="time-outline"></ion-icon>
                <span>{{ mc.upcomingAutopay().length }} AutoPay debit{{ mc.upcomingAutopay().length === 1 ? '' : 's' }} in the next 7 days. Keep enough balance.</span></div>
            }
            <div class="nx-list">
              @for (m of mc.mandates(); track m.key) {
                <div class="nx-card mandate" [class.off]="m.status !== 'active'">
                  <div class="top"><b>{{ m.merchant }}</b>
                    <span class="nx-pill" [class.ok]="m.status === 'active'" [class.warn]="m.status === 'paused'" [class.bad]="m.status === 'cancelled'">{{ m.status === 'active' ? 'Active' : m.status === 'paused' ? 'Paused' : 'Cancelled' }}</span></div>
                  <span class="nx-muted small">{{ typeLabel(m.type) }}{{ m.bank ? ' · ' + m.bank : '' }}{{ m.frequency ? ' · ' + m.frequency : '' }}@if (m.maxAmount) { · up to {{ m.maxAmount | inr }} }</span>
                  @if (m.nextDebitOn) { <span class="next"><ion-icon name="calendar-outline"></ion-icon> Next debit {{ date(m.nextDebitOn) }}@if (m.nextDebitAmount) { · {{ m.nextDebitAmount | inr }}}</span> }
                  @if (m.lastDebitAt) { <span class="nx-muted small">Last debit {{ date(m.lastDebitAt) }}@if (m.lastDebitAmount) { · {{ m.lastDebitAmount | inr }}}</span> }
                  @if (m.status !== 'cancelled') {
                    <button class="link" type="button" (click)="open.set(open() === m.key ? null : m.key)">{{ open() === m.key ? 'Hide' : 'How to cancel or pause' }}</button>
                    @if (open() === m.key) { <p class="tip">{{ m.howToCancel }}</p> }
                  }
                </div>
              } @empty {
                <nx-empty-state icon="repeat-outline" title="No AutoPay mandates found" text="UPI AutoPay, e-NACH (SIPs, loans, insurance) and card standing instructions appear here from your bank SMS." />
              }
            </div>
            <p class="nx-muted small">Built from your bank's setup, pre-debit and cancellation SMS. A mandate set up before your SMS history may be missing; check the AutoPay section of your UPI app too.</p>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .badge { display: inline-grid; place-items: center; min-width: 18px; height: 18px; border-radius: 9px; background: var(--nx-danger); color: #fff; font-size: 11px; margin-left: 4px; padding: 0 5px; }
    .sum { display: flex; flex-direction: column; gap: 4px; padding-bottom: 16px; }
    .sum .k { font-size: 12.5px; opacity: .9; }
    .big { font-size: 30px; }
    .small-seg button { font-size: 12px; }
    .fee, .refund, .mandate { display: flex; flex-direction: column; gap: 6px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 14.5px; }
    .tip { display: flex; gap: 6px; align-items: flex-start; margin: 2px 0 0; font-size: 12.5px; color: var(--nx-muted); line-height: 1.45; }
    .tip ion-icon { flex: none; margin-top: 2px; color: var(--nx-warning); }
    .small { font-size: 12px; margin: 0; }
    p.small { margin: 8px 2px; }
    .refund.late { border-left: 3px solid var(--nx-danger); }
    .mandate.off { opacity: .7; }
    .next { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; font-weight: 600; color: var(--nx-primary); }
    .acts { display: flex; gap: 16px; flex-wrap: wrap; }
    .link { display: inline-flex; gap: 4px; align-items: center; align-self: flex-start; background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; text-decoration: none; }
    .nx-pill { align-self: flex-start; }
    .nx-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .sm { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; min-width: 0; }
    .sm b { font-size: 16px; overflow-wrap: anywhere; }
  `,
})
export class MoneyCarePage implements OnInit {
  readonly mc = inject(MoneyCareService);
  private readonly toast = inject(ToastService);
  /** `?tab=refunds|autopay` from notifications. */
  readonly tabQ = input<string | undefined>(undefined, { alias: 'tab' });
  readonly tab = signal<Tab>('fees');
  readonly period = signal<Period>('year');
  readonly open = signal<string | null>(null);

  readonly from = computed(() => {
    const n = new Date();
    switch (this.period()) {
      case 'year':
        return new Date(n.getFullYear(), 0, 1);
      case 'fy':
        return new Date(n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1, 3, 1);
      case '12m':
        return new Date(n.getFullYear() - 1, n.getMonth(), n.getDate());
    }
  });
  readonly periodLabel = computed(() => ({ year: 'this year', fy: 'this financial year', '12m': 'in the last 12 months' })[this.period()]);
  readonly fees = computed(() => this.mc.feeSummary(this.from()));
  readonly recentFees = computed(() => this.mc.fees().filter((f) => new Date(f.at) >= this.from()).slice(0, 10));
  readonly waitingCount = computed(() => this.mc.refunds().filter((r) => r.state === 'waiting').length);
  readonly pendingAmount = computed(() => this.mc.pendingRefunds().reduce((s, r) => s + r.amount, 0));

  ngOnInit(): void {
    const t = this.tabQ();
    if (t === 'refunds' || t === 'autopay' || t === 'fees') this.tab.set(t);
    void this.mc.load();
  }

  date(iso: string) {
    return shortDate(iso);
  }

  label(kind: string) {
    return FEE_LABELS[kind] ?? 'Bank charge';
  }

  typeLabel(t: string) {
    return t === 'upi' ? 'UPI AutoPay' : t === 'nach' ? 'e-NACH / ECS' : 'Card standing instruction';
  }

  async complain(r: RefundCase) {
    try {
      if ((await shareText(`${r.merchant} refund`, refundComplaint(r))) === 'copied') await this.toast.show('Complaint message copied. Paste it in the merchant’s support chat or email.', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async received(r: RefundCase) {
    await this.mc.markReceived(r.key);
    await this.toast.show(`${r.merchant} refund marked as received`, 'success');
  }
}

const FEE_LABELS: Record<string, string> = {
  sms: 'SMS charges', atm: 'ATM charges', min_balance: 'Minimum balance penalty', late_fee: 'Late fee', interest: 'Interest charged', annual: 'Annual fee', forex: 'Forex markup', bounce: 'Bounce charges', transfer: 'Transfer charges', convenience: 'Convenience fee', gst: 'GST on charges', other: 'Bank charge',
};
