import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { LOAN_TYPES, POLICY_TYPES } from '../../shared/domain/catalog';
import { PolicyStatus } from '../../shared/domain/policy-schedule';
import { InsurancePolicy, Loan } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe, ShortDatePipe } from '../../shared/ui/pipes';
import { monthlyCost, PoliciesService } from './policies.service';
import { EmiRow } from '../../shared/domain/loan-math';
import { splitView } from '../../shared/domain/loan-split';
import { todayIso } from '../../shared/domain/day-math';

type Tab = 'insurance' | 'loans' | 'subscriptions';

@Component({
  selector: 'nx-policies',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, InrPipe, LongDatePipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Policies & Loans" fallback="/tabs/finance">
        <button class="nx-icon-btn" type="button" (click)="menu.set(!menu())" [attr.aria-expanded]="menu()" aria-label="Add"><ion-icon name="add"></ion-icon></button>
      </nx-back-header>

      <main class="nx-page">
        @if (menu()) {
          <div class="nx-settings-list" role="menu">
            <a routerLink="/finance/policies/new" role="menuitem"><ion-icon class="lead-icon" name="shield-checkmark-outline"></ion-icon><span>Add insurance policy</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
            <a routerLink="/finance/loans/new" role="menuitem"><ion-icon class="lead-icon" name="home-outline"></ion-icon><span>Add loan</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
            <a routerLink="/finance/subscriptions/new" role="menuitem"><ion-icon class="lead-icon" name="repeat-outline"></ion-icon><span>Add subscription</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          </div>
        }

        <div class="nx-segment" role="tablist">
          <button type="button" role="tab" [class.active]="tab() === 'insurance'" (click)="tab.set('insurance')">Insurance</button>
          <button type="button" role="tab" [class.active]="tab() === 'loans'" (click)="tab.set('loans')">Loans</button>
          <button type="button" role="tab" [class.active]="tab() === 'subscriptions'" (click)="tab.set('subscriptions')">Subscriptions</button>
        </div>

        @if (svc.loading()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          @switch (tab()) {
            @case ('insurance') {
              <div class="nx-list">
                @for (p of svc.policies(); track p.id) {
                  <article class="nx-card pol">
                    <div class="top">
                      <span class="ic"><ion-icon [name]="ptype(p).icon"></ion-icon></span>
                      <span class="body"><b>{{ p.plan_name }}</b><span class="nx-muted">{{ p.insurer }}{{ p.policy_no_last4 ? ' · •••• ' + p.policy_no_last4 : '' }}</span></span>
                      @if (p.status === 'suggested') { <span class="nx-pill warn">Check</span> }
                      @else if (svc.schedule(p); as sc) {
                        <span class="nx-pill" [class.ok]="sc.status === 'active' || sc.status === 'premiums_complete' || sc.status === 'matured'" [class.bad]="sc.status === 'overdue' || sc.status === 'expired'">{{ shortStatus(sc.status) }}</span>
                      }
                      @else if (svc.isActive(p)) { <span class="nx-pill ok">Active</span> }
                      @else { <span class="nx-pill bad">Expired</span> }
                    </div>
                    @if (svc.schedule(p); as sc) {
                      <div class="prog">
                        <div class="bar" role="progressbar" [attr.aria-valuenow]="sc.progressPct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="sc.dueSoFar + ' of ' + sc.total + ' premiums due'"><i [style.width.%]="sc.progressPct"></i></div>
                        <span class="nx-muted">Premiums {{ sc.dueSoFar }} of {{ sc.total }} · {{ sc.remaining }} pending{{ sc.nextDue ? ' · next ' + (sc.nextDue | shortDate) : '' }}</span>
                      </div>
                    }
                    <a class="mid" [routerLink]="['/finance/policies', p.id]">
                      <span><b class="nx-amount">{{ p.sum_insured | inr }}</b><span class="nx-muted">{{ p.policy_type === 'vehicle' ? 'Sum Insured' : 'Sum Assured' }}</span></span>
                      <span class="ren"><span class="nx-muted">{{ p.policy_type === 'vehicle' ? 'Expiry' : 'Renewal' }}</span><b>{{ (p.renewal_date ?? p.expiry_date) | longDate }}</b></span>
                      <ion-icon name="chevron-forward" class="nx-muted"></ion-icon>
                    </a>
                    <a class="nx-btn outline" [routerLink]="['/finance/policies', p.id]">View Details</a>
                  </article>
                } @empty {
                  <nx-empty-state icon="shield-checkmark-outline" title="No policies yet" text="Add a policy or upload the policy PDF and Nexora fills in the details for you to check.">
                    <a class="nx-btn sm" routerLink="/finance/policies/new">Add policy</a>
                  </nx-empty-state>
                }
              </div>
            }
            @case ('loans') {
              <div class="nx-grid-2">
                <div class="nx-card sm"><span class="nx-muted">Outstanding</span><b class="nx-amount">{{ svc.totalOutstanding() | inr }}</b></div>
                <div class="nx-card sm"><span class="nx-muted">EMIs / month</span><b class="nx-amount">{{ svc.monthlyEmi() | inr }}</b></div>
              </div>
            }
            @case ('subscriptions') {
              <div class="nx-grid-2">
                <div class="nx-card sm"><span class="nx-muted">Per month</span><b class="nx-amount">{{ svc.subscriptionMonthly() | inr }}</b></div>
                <div class="nx-card sm"><span class="nx-muted">Per year</span><b class="nx-amount">{{ svc.subscriptionYearly() | inr }}</b></div>
              </div>
              <div class="nx-list">
                @for (s of svc.subscriptions(); track s.id) {
                  <div class="nx-row">
                    <span class="nx-tile violet"><ion-icon name="repeat-outline"></ion-icon></span>
                    <span class="body"><span class="title">{{ s.service }}</span><span class="sub">{{ s.cycle }} · renews {{ s.next_renewal | shortDate }}{{ s.active ? '' : ' · inactive' }}</span></span>
                    <span class="trail">{{ s.amount | inr }}
                      @if (s.status === 'suggested') { <button class="nx-btn sm" type="button" (click)="confirmSub(s.id)">Confirm</button> }
                    </span>
                  </div>
                } @empty {
                  <nx-empty-state icon="repeat-outline" title="No subscriptions found" />
                }
              </div>
            }
          }

          @if (tab() !== 'subscriptions') {
            <div class="nx-section-head"><h2>My Loans</h2><a routerLink="/finance/loans/new">+ Add loan</a></div>
            @for (g of svc.loanGroups(); track g.lender) {
              @if (g.loans.length > 1) {
                <div class="lender">
                  <b>{{ g.lender }}</b>
                  <span class="nx-muted">{{ g.loans.length }} loans · EMIs {{ g.monthlyEmi | inr }}/month · outstanding {{ g.outstanding | inr }}</span>
                </div>
              }
            <div class="nx-list" [class.grouped]="g.loans.length > 1">
              @for (l of g.loans; track l.id) {
                <a class="nx-row" [routerLink]="['/finance/loans', l.id]">
                  <span [class]="'nx-tile ' + ltype(l.loan_type).color"><ion-icon [name]="ltype(l.loan_type).icon"></ion-icon></span>
                  <span class="body"><span class="title">{{ ltype(l.loan_type).label }}</span><span class="sub">{{ l.lender }}{{ l.account_last4 ? ' · •••• ' + l.account_last4 : '' }}</span>
                    @if (svc.latestEmi(l); as e) {
                      <span class="emi" [class]="'emi ' + e.state">{{ emiText(e) }}</span>
                    }
                    @if (splitOf(l); as s) {
                      <span class="sub">Split · your EMI {{ s.mine | inr }}{{ s.toCollect ? ' · to collect ' : '' }}@if (s.toCollect) { {{ s.toCollect | inr }} }</span>
                    }
                  </span>
                  <span class="trail loan"><span class="nx-muted">Outstanding</span>{{ l.outstanding | inr }}<span class="nx-muted">EMI: {{ l.emi_amount | inr }}</span></span>
                </a>
              }
            </div>
            } @empty {
              <nx-empty-state icon="home-outline" title="No loans" text="Add each loan (home loan, loan against property, insurance loan…) to track its EMIs." />
            }
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    .lender { display: flex; flex-direction: column; gap: 2px; margin: 10px 4px 6px; }
    .lender b { font: 600 14.5px var(--nx-font-display); }
    .lender span { font-size: 12px; }
    .nx-list.grouped { border-left: 3px solid var(--nx-primary-soft); padding-left: 4px; margin-bottom: 10px; }
    .emi { display: inline-block; margin-top: 4px; font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px; width: fit-content; }
    .emi.deducted { background: color-mix(in srgb, var(--nx-success) 15%, transparent); color: var(--nx-success); }
    .emi.overdue { background: color-mix(in srgb, var(--nx-danger) 15%, transparent); color: var(--nx-danger); }
    .emi.due, .emi.upcoming { background: color-mix(in srgb, var(--nx-warning) 18%, transparent); color: var(--nx-warning); }
    .pol { display: flex; flex-direction: column; gap: 14px; }
    .top { display: flex; gap: 12px; align-items: center; }
    .ic { font-size: 30px; color: var(--nx-tile-blue); display: grid; }
    .top .body { flex: 1; display: flex; flex-direction: column; font-size: 15px; }
    .top .nx-muted { font-size: 12.5px; }
    .mid { display: flex; align-items: center; gap: 12px; color: inherit; text-decoration: none; }
    .mid > span { flex: 1; display: flex; flex-direction: column; font-size: 12.5px; }
    .mid b { font-size: 17px; color: var(--nx-ink); }
    .ren b { font-size: 14px; }
    .nx-card.sm { display: flex; flex-direction: column; gap: 4px; padding: 14px; font-size: 13px; }
    .nx-card.sm b { font-size: 18px; }
    .loan { display: flex; flex-direction: column; align-items: flex-end; font-size: 14px; }
    .loan .nx-muted { font-size: 11px; font-weight: 400; font-family: var(--nx-font-body); }
    .trail .nx-btn { margin-left: 8px; }
    .prog { display: flex; flex-direction: column; gap: 6px; font-size: 12px; margin-top: -4px; }
    .prog .bar { height: 6px; border-radius: 3px; background: var(--nx-surface-2); overflow: hidden; }
    .prog .bar i { display: block; height: 100%; background: var(--nx-primary); border-radius: 3px; }
  `,
})
export class PoliciesPage implements OnInit {
  /** "Nov EMI deducted on 6 Nov", "Dec EMI due 5 Dec", "Nov EMI not deducted yet". */
  emiText(e: EmiRow): string {
    const d = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    const m = new Date(`${e.date}T12:00:00`).toLocaleDateString('en-IN', { month: 'short' });
    if (e.state === 'deducted') return `✓ ${m} EMI deducted on ${d(e.paidOn!)}`;
    if (e.state === 'overdue') return `⚠ ${m} EMI not deducted yet (due ${d(e.date)})`;
    return `${m} EMI due ${d(e.date)}`;
  }

  readonly svc = inject(PoliciesService);

  /** A split loan's figures for its row. */
  splitOf(l: Loan) {
    if (!l.split) return null;
    const v = splitView(l, l.split, todayIso());
    return { mine: v.mine?.emi ?? 0, toCollect: v.toCollect };
  }

  readonly tab = signal<Tab>('insurance');
  readonly menu = signal(false);
  readonly monthly = monthlyCost;

  ngOnInit(): void {
    void this.svc.load();
  }

  ptype(p: InsurancePolicy) {
    return POLICY_TYPES[p.policy_type];
  }
  ltype(t: keyof typeof LOAN_TYPES) {
    return LOAN_TYPES[t];
  }

  shortStatus(s: PolicyStatus) {
    return { active: 'Active', premiums_complete: 'Paid up', matured: 'Matured', expired: 'Expired', overdue: 'Overdue', renewal_due: 'Renewal due' }[s];
  }

  confirmSub(id: string) {
    return this.svc.updateSubscription(id, { status: 'confirmed' });
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
