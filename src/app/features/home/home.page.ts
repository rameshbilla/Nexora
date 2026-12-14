import { ChangeDetectionStrategy, Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { InrPipe } from '../../shared/ui/pipes';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { SparklineComponent } from '../../shared/ui/sparkline.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { BillsService } from '../bills/bills.service';
import { FinanceService } from '../finance/finance.service';
import { InsightsService } from '../finance/insights.service';
import { DashboardService } from './dashboard.service';

@Component({
  selector: 'nx-home',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, InrPipe, AvatarComponent, SparklineComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>

      <header class="nx-header greet">
        <div class="who">
          <nx-avatar [name]="auth.profile()?.full_name ?? ''" [size]="50" />
          <div>
            <h1>Hello, {{ auth.firstName() }}! <span aria-hidden="true">👋</span></h1>
            <p>Here's your financial overview</p>
          </div>
        </div>
        <div class="actions">
          <a class="nx-icon-btn ai" routerLink="/assistant" aria-label="Ask the AI assistant"><ion-icon name="sparkles"></ion-icon></a>
          <a class="nx-icon-btn" routerLink="/notifications" [attr.aria-label]="'Notifications, ' + dash.unreadNotifications() + ' unread'">
            <ion-icon name="notifications-outline"></ion-icon>
            @if (dash.unreadNotifications() > 0) { <span class="dot"></span> }
          </a>
        </div>
      </header>

      <main class="nx-page">
        @if (dash.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state>
        }

        <section class="nx-hero balance" aria-label="Total balance">
          <div class="row">
            <button class="lbl" type="button" (click)="showSheet.set(!showSheet())" [attr.aria-expanded]="showSheet()">Total Balance <ion-icon [name]="showSheet() ? 'chevron-up' : 'chevron-down'" aria-hidden="true"></ion-icon></button>
            <button class="eye" type="button" (click)="hidden.set(!hidden())" [attr.aria-label]="hidden() ? 'Show balance' : 'Hide balance'">
              <ion-icon [name]="hidden() ? 'eye-off' : 'eye'"></ion-icon>
            </button>
          </div>
          <div class="row amt">
            <span class="big nx-amount">{{ hidden() ? '₹ • • • • •' : (shownBalance() | inr) }}</span>
            @if (change() !== null) {
              <span class="chg" [class.neg]="change()! < 0"><ion-icon [name]="change()! < 0 ? 'arrow-down' : 'arrow-up'"></ion-icon>{{ change()! > 0 ? '+' : '' }}{{ change() }}%</span>
            }
          </div>
          <nx-sparkline class="spark" [points]="dash.trend()" />
          @if (finance.creditCards().length) {
            <button class="afterc" type="button" [class.on]="afterCards()" [attr.aria-pressed]="afterCards()" (click)="afterCards.set(!afterCards())">
              <ion-icon [name]="afterCards() ? 'checkmark-circle' : 'card-outline'" aria-hidden="true"></ion-icon>
              {{ afterCards() ? 'After card bills' : 'Deduct card bills' }}
              <span>{{ hidden() ? '•••' : '−' + (finance.cardDues() | inr) }}</span>
            </button>
          }
          <p class="est">{{ afterCards() ? 'Bank / debit card balance minus all credit card bills owed.' : 'Bank / debit card accounts only (credit cards not included).' }} Tap "Total Balance" for details.</p>
          @if (showSheet()) {
            <ul class="sheet">
              @for (r of dash.sheet().rows; track r.account.id) {
                <li><span>{{ r.account.nickname || r.account.bank_name }} ••{{ r.account.last4 }}<small>{{ r.source === 'alert' ? 'Bank-reported balance' : 'Opening balance + alerts' }}</small></span><b>{{ hidden() ? '•••' : (r.balance | inr) }}</b></li>
              } @empty {
                <li><span>No bank account added<small>Add one in Profile → My Accounts</small></span></li>
              }
              @if (finance.creditCards().length) {
                <li><span>Credit card bills owed<small>{{ finance.creditCards().length }} card{{ finance.creditCards().length === 1 ? '' : 's' }} · deducted only with "Deduct card bills"</small></span><b>{{ hidden() ? '•••' : '−' + (finance.cardDues() | inr) }}</b></li>
              }
              @if (dash.sheet().unlinkedCount) {
                <li><span>Alerts not linked to an account<small>{{ dash.sheet().unlinkedCount }} transactions · not in the total · link them in Finance</small></span><b>{{ hidden() ? '•••' : (dash.sheet().unlinked | inr) }}</b></li>
              }
            </ul>
            @if (dash.sheet().rows.length) { <a class="sheet-link" routerLink="/finance/accounts"><ion-icon name="call-outline" aria-hidden="true"></ion-icon> Check latest balance by missed call (free)</a> }
          }
        </section>

        <div class="nx-grid-2">
          <a class="nx-card stat" routerLink="/tabs/finance">
            <span class="nx-muted">Income</span>
            <span class="nx-amount nx-in">{{ dash.summary().income | inr }} <ion-icon name="arrow-down"></ion-icon></span>
          </a>
          <a class="nx-card stat" routerLink="/tabs/finance">
            <span class="nx-muted">Expenses</span>
            <span class="nx-amount nx-out">{{ dash.summary().expenses | inr }} <ion-icon name="arrow-up"></ion-icon></span>
          </a>
        </div>

        @if (finance.suggested().length > 0) {
          <a class="nx-banner info" routerLink="/review">
            <ion-icon name="sparkles"></ion-icon>
            <span style="flex:1"><b>{{ finance.suggested().length }} item{{ finance.suggested().length === 1 ? '' : 's' }}</b> found in your messages need a quick check</span>
            <ion-icon name="chevron-forward"></ion-icon>
          </a>
        }

        @if (insights.anomalies().length) {
          <div class="nx-section-head"><h2>Needs your attention</h2></div>
          <div class="nx-list">
            @for (a of insights.anomalies().slice(0, 3); track a.key) {
              <div class="nx-card anomaly" [class]="'nx-card anomaly ' + a.kind">
                <span class="nx-tile" [class]="'nx-tile ' + (a.kind === 'duplicate' ? 'red' : a.kind === 'large' ? 'amber' : 'orange')"><ion-icon [name]="a.kind === 'duplicate' ? 'copy-outline' : a.kind === 'large' ? 'alert-circle-outline' : 'trending-up-outline'"></ion-icon></span>
                <span class="body">
                  <b>{{ a.title }}</b>
                  <span class="nx-muted">{{ a.detail }}</span>
                  <span class="links">
                    @if (a.transactionId) { <a [routerLink]="['/finance/transactions', a.transactionId]">View</a> }
                    <button type="button" (click)="insights.dismiss(a.key)">Looks fine</button>
                  </span>
                </span>
              </div>
            }
          </div>
        }

        <nav class="nx-card quick" aria-label="Shortcuts">
          @for (q of quick; track q.link) {
            <a class="qk" [routerLink]="q.link" [attr.aria-label]="q.label + ': ' + q.hint" [title]="q.hint">
              <span [class]="'nx-tile ' + q.color"><ion-icon [name]="q.icon" aria-hidden="true"></ion-icon></span>
              <span class="ql">{{ q.label }}</span>
            </a>
          }
        </nav>

        <div class="nx-section-head">
          <h2>Upcoming Alerts</h2>
          <a routerLink="/tabs/calendar">See All <ion-icon name="arrow-forward" aria-hidden="true"></ion-icon></a>
        </div>

        @if (dash.loading()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          <div class="nx-list">
            @for (a of topAlerts(); track a.id) {
              <a class="nx-row" [routerLink]="a.link">
                <span class="nx-tile" [class]="'nx-tile ' + a.color"><ion-icon [name]="a.icon"></ion-icon></span>
                <span class="body">
                  <span class="title">{{ a.title }}</span>
                  <span class="sub" [class.nx-due]="a.daysToDue < 0">{{ a.subtitle }}</span>
                </span>
                @if (a.amount !== null) { <span class="trail">{{ a.amount | inr }}</span> }
              </a>
            } @empty {
              <nx-empty-state icon="checkmark-done-circle-outline" title="You're all caught up" text="No bills, EMIs or renewals in the next 30 days." />
            }
          </div>
        }

        <a class="nx-card ask" routerLink="/assistant">
          <span class="nx-tile violet"><ion-icon name="sparkles"></ion-icon></span>
          <span class="body">
            <b>Ask Nexora AI</b>
            <span class="nx-muted">"How much should I keep aside for upcoming payments?"</span>
          </span>
          <ion-icon name="chevron-forward" class="nx-muted"></ion-icon>
        </a>
      </main>
    </ion-content>
  `,
  styles: `
    .greet { padding-top: calc(16px + env(safe-area-inset-top, 0px)); }
    .ai { background: var(--nx-hero-gradient); color: #fff; box-shadow: 0 6px 14px rgba(91, 63, 228, 0.3); }
    .who { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .who h1 { font-family: var(--nx-font-display); font-size: 20px; font-weight: 600; margin: 0; }
    .who p { margin: 2px 0 0; color: var(--nx-muted); font-size: 13px; }
    .balance { padding-bottom: 0; }
    .balance .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .lbl { display: inline-flex; gap: 6px; align-items: center; font-weight: 500; opacity: 0.95; background: none; border: 0; padding: 0; color: inherit; font: inherit; cursor: pointer; }
    .sheet { list-style: none; margin: 0 0 12px; padding: 8px 12px; border-radius: 14px; background: rgba(255,255,255,.14); position: relative; display: flex; flex-direction: column; gap: 8px; }
    .sheet li { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 13px; }
    .sheet li span { display: flex; flex-direction: column; }
    .sheet small { font-size: 10.5px; opacity: .75; }
    .eye { background: none; border: 0; color: #fff; font-size: 22px; padding: 4px; cursor: pointer; }
    .amt { justify-content: flex-start; margin-top: 6px; }
    .big { font-size: 32px; letter-spacing: -0.01em; }
    .chg { display: inline-flex; align-items: center; gap: 2px; color: #3cf0a0; font-weight: 600; font-size: 14px; margin-left: 10px; }
    .chg.neg { color: #ffb3c0; }
    .spark { height: 72px; margin: 8px -18px 0; }
    .afterc { display: inline-flex; align-items: center; gap: 6px; margin: 4px 0 8px; padding: 6px 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,.45); background: rgba(255,255,255,.12); color: #fff; font: 500 12.5px var(--nx-font-body); cursor: pointer; position: relative; }
    .afterc span { opacity: .85; font-variant-numeric: tabular-nums; }
    .afterc.on { background: #fff; color: var(--nx-primary); border-color: #fff; }
    .est { margin: 0 0 12px; font-size: 11px; opacity: 0.75; position: relative; }
    .stat { display: flex; flex-direction: column; gap: 6px; text-decoration: none; color: inherit; padding: 14px; }
    .stat .nx-amount { font-size: 19px; display: inline-flex; align-items: center; gap: 4px; }
    .nx-banner { text-decoration: none; color: var(--nx-ink); }
    .nx-section-head a { display: inline-flex; align-items: center; gap: 4px; }
    .anomaly { display: flex; gap: 12px; align-items: flex-start; }
    .anomaly.duplicate { border-left: 3px solid var(--nx-danger); }
    .anomaly .body { display: flex; flex-direction: column; gap: 3px; font-size: 14px; min-width: 0; }
    .anomaly .nx-muted { font-size: 12.5px; }
    .anomaly .links { display: flex; gap: 16px; margin-top: 4px; }
    .anomaly .links a, .anomaly .links button { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; text-decoration: none; }
    .sheet-link { display: flex; align-items: center; gap: 6px; margin-top: 10px; font-size: 12.5px; color: inherit; opacity: .9; text-decoration: underline; }
    .quick { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 6px; padding: 14px 8px; }
    @media (min-width: 720px) { .quick { grid-template-columns: repeat(7, minmax(0, 1fr)); } }
    .qk { display: flex; flex-direction: column; align-items: center; gap: 6px; text-decoration: none; color: inherit; border-radius: 12px; padding: 2px 0; -webkit-tap-highlight-color: transparent; }
    .qk:active .nx-tile { transform: scale(.94); }
    .qk .nx-tile { transition: transform .12s; }
    .qk .ql { font-size: 11.5px; font-weight: 600; line-height: 1.25; text-align: center; overflow-wrap: anywhere; }
    .ask { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
    .ask .body { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .ask .nx-muted { font-size: 12.5px; }
  `,
})
export class HomePage implements OnInit {
  readonly auth = inject(AuthService);
  readonly dash = inject(DashboardService);
  readonly finance = inject(FinanceService);
  private readonly bills = inject(BillsService);
  readonly insights = inject(InsightsService);
  readonly hidden = signal(false);
  /** Shortcut icons: every feature at a glance, in a grid (no sideways scrolling). */
  readonly quick = [
    { link: '/finance/report', icon: 'document-text-outline', color: 'orange', label: 'Report', hint: 'Where your money went this month' },
    { link: '/finance/net-worth', icon: 'trending-up-outline', color: 'violet', label: 'Net worth', hint: 'Own − owe' },
    { link: '/vault', icon: 'document-lock-outline', color: 'blue', label: 'Vault', hint: 'IDs, certificates, RC' },
    { link: '/documents', icon: 'folder-open-outline', color: 'teal', label: 'Documents', hint: 'Uploaded files' },
    { link: '/warranties', icon: 'shield-half-outline', color: 'green', label: 'Warranties', hint: 'Cover and claims' },
    { link: '/settings/passwords', icon: 'key-outline', color: 'amber', label: 'Passwords', hint: 'Saved logins' },
    { link: '/notes', icon: 'create-outline', color: 'red', label: 'Notes', hint: 'Lists, ideas, reminders' },
  ] as const;
  readonly topAlerts = computed(() => this.dash.alerts().slice(0, 4));
  readonly change = computed(() => this.dash.summary().incomeChangePct);
  readonly showSheet = signal(false);
  /** Show the bank balance minus everything owed on credit cards. Remembered on this device. */
  readonly afterCards = signal(localStorage.getItem('nx.home.afterCards') === '1');
  readonly shownBalance = computed(() => this.dash.balance() - (this.afterCards() ? this.finance.cardDues() : 0));
  private readonly keepAfterCards = effect(() => localStorage.setItem('nx.home.afterCards', this.afterCards() ? '1' : '0'));

  ngOnInit(): void {
    void this.load();
    void this.insights.loadDismissed();
  }

  async load(force = false): Promise<void> {
    await Promise.all([this.dash.load(force), this.finance.load(force), this.bills.load(force)]);
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
