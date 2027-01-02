import { CountUpComponent } from '../../shared/ui/count-up.component';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { ProfilePhotoService } from '../profile/profile-photo.service';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { isOpen } from '../../shared/domain/bill-status';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { SparklineComponent } from '../../shared/ui/sparkline.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { BillsService } from '../bills/bills.service';
import { BankTile, FinanceService } from '../finance/finance.service';
import { TasksService } from '../tasks/tasks.service';
import { TaskRowComponent } from '../tasks/task-row.component';
import { QuickAddComponent } from './quick-add.component';
import { EventsService } from '../events/events.service';
import { EventBannerComponent } from '../today/event-banner.component';
import { PortalDashboardComponent } from '../portal/portal-dashboard.component';
import { PortalService } from '../portal/portal.service';
import { TodayPopupComponent } from '../today/today-popup.component';
import { TodayService } from '../today/today.service';
import { ToastService } from '../../core/ui/toast.service';
import { dueLabel } from '../../shared/domain/tasks';
import { todayIso } from '../../shared/domain/day-math';
import { Task } from '../../shared/models/domain';
import { formatInr } from '../../shared/domain/money';
import { BankLogoComponent } from '../../shared/ui/bank-logo.component';
import { MiniTrendComponent } from '../../shared/ui/mini-trend.component';
import { AmountComponent } from '../../shared/ui/amount.component';
import { AutoSlideDirective } from '../../shared/ui/auto-slide.directive';
import { FitTextDirective } from '../../shared/ui/fit-text.directive';
import { ThemeBulbComponent } from '../../shared/ui/theme-bulb.component';
import { MoneyArtComponent } from '../../shared/ui/money-art.component';
import { monthSeries } from '../../shared/domain/analytics';
import { monthGrowth } from '../../shared/domain/summary';
import { SmartLinksService } from '../smart-links/smart-links.service';
import { LINK_SOURCES, linkIcon } from '../../shared/domain/smart-links';
import { SmartLink } from '../../shared/models/domain';
import { InsightsService } from '../finance/insights.service';
import { DashboardService } from './dashboard.service';
import { HOME_SHORTCUTS } from './home-shortcuts';
import { MessagesService } from '../messages/messages.service';
import { arrangeItems } from '../../core/config/app-config';
import { AppConfigService } from '../../core/config/app-config.service';
import { DataStore } from '../../core/state/data-store';

const TODAY = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const TYPE: Partial<Record<string, string>> = { savings: 'Savings account', current: 'Current account', debit_card: 'Debit card', wallet: 'Wallet', cash: 'Cash' };

/** Greeting for the time of day. */
export function greetingFor(d: Date): string {
  const h = d.getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** "•••• 4521", "•••• 4521, •••• 1187", "•••• 4521 +2": which accounts a tile adds up. */
export function maskedNumbers(accounts: readonly { last4: string | null }[]): string {
  const n = accounts.map((a) => a.last4).filter(Boolean).map((x) => `•••• ${x}`);
  return n.length > 2 ? `${n[0]} +${n.length - 1}` : n.join(', ');
}

/** Whole days from today to an ISO date (negative when past). */
function daysUntil(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const t = new Date();
  return Math.round((new Date(y, m - 1, d).getTime() - new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()) / 86_400_000);
}

@Component({
  selector: 'nx-home',
  imports: [ThemeBulbComponent, AutoSlideDirective, AmountComponent, FitTextDirective, CountUpComponent, TxnIconComponent, IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, InrPipe, ShortDatePipe, AvatarComponent, SparklineComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, BankLogoComponent, MiniTrendComponent, MoneyArtComponent, TaskRowComponent, QuickAddComponent, EventBannerComponent, TodayPopupComponent, PortalDashboardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>

      <header class="top">
        <div class="brandrow">
          <span class="brand">
            <img src="brand/nexora-mark.png" alt="" aria-hidden="true" />
            <span class="bt"><b>Nexora</b><small>Your Everyday Life Manager</small></span>
          </span>
          <div class="actions">
            <a class="nx-icon-btn hb" routerLink="/tabs/messages" [attr.aria-label]="'Messages' + (unreadMessages() ? ', ' + unreadMessages() + ' unread' : '')">
              <ion-icon name="chatbox-ellipses-outline"></ion-icon>
              @if (unreadMessages() > 0) { <span class="badge">{{ unreadMessages() > 99 ? '99+' : unreadMessages() }}</span> }
            </a>
            <a class="nx-icon-btn hb" routerLink="/notifications" [attr.aria-label]="'Notifications, ' + dash.unreadNotifications() + ' unread'">
              <ion-icon name="notifications-outline"></ion-icon>
              @if (dash.unreadNotifications() > 0) { <span class="badge">{{ dash.unreadNotifications() > 99 ? '99+' : dash.unreadNotifications() }}</span> }
            </a>
            <nx-theme-bulb />
          </div>
        </div>
        <div class="hello">
          <a class="me-link" routerLink="/tabs/profile" aria-label="Open your profile"><nx-avatar [name]="auth.profile()?.full_name ?? ''" [size]="46" [src]="photo.url()" /></a>
          <div class="hi">
            <h1>{{ greeting() }}, {{ auth.firstName() }} <span class="wave" aria-hidden="true">👋</span></h1>
            <p><ion-icon name="calendar-outline" aria-hidden="true"></ion-icon> {{ todayLabel() }}</p>
          </div>
          <button class="add" type="button" (click)="adding.set(true)" aria-label="Quick add"><ion-icon name="add"></ion-icon></button>
        </div>
      </header>

      <main class="nx-page">
        @if (dash.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state>
        }

        @if (day.banners().length) {
          <section class="evb" [class.many]="day.banners().length > 1" aria-label="Today's events" data-no-tab-swipe>
            @for (b of day.banners(); track b.id) { <nx-event-banner [b]="b" /> }
          </section>
        }

        @if (portal.isCustomer()) {
          <nx-portal-dashboard />
          <div class="nx-section-head"><h2>My own money</h2></div>
        }

        <section class="nx-hero balance" aria-label="Available balance">
          <svg class="waves" viewBox="0 0 400 70" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <path d="M0 44 C70 18 130 26 200 46 S330 66 400 30 V70 H0 Z" /><path d="M0 62 C90 40 170 66 250 54 S360 30 400 40 V70 H0 Z" />
          </svg>
          <nx-money-art class="art" />
          <div class="headline">
            <div class="row">
              <button class="lbl" type="button" (click)="showSheet.set(!showSheet())" [attr.aria-expanded]="showSheet()">
                <span nxFit><span>Available Balance</span></span> <ion-icon [name]="showSheet() ? 'chevron-up' : 'chevron-down'" aria-hidden="true"></ion-icon>
              </button>
              <button class="eye" type="button" (click)="hidden.set(!hidden())" [attr.aria-label]="hidden() ? 'Show balance' : 'Hide balance'" [attr.aria-pressed]="hidden()">
                <ion-icon [name]="hidden() ? 'eye-off-outline' : 'eye-outline'"></ion-icon>
              </button>
            </div>
            <span class="big nx-amount" nxFit [class.minus]="available() < 0"><span>@if (hidden()) { ₹ • • • • • } @else { <nx-count-up [value]="available()" /> }</span></span>
            @if (growth() !== null) {
              <span class="chg" [class.neg]="growth()! < 0" [attr.aria-label]="'Bank balance ' + (growth()! < 0 ? 'down ' : 'up ') + abs(growth()!) + '% this month'"><ion-icon [name]="growth()! < 0 ? 'trending-down' : 'trending-up'" aria-hidden="true"></ion-icon><b>{{ growth()! > 0 ? '+' : '' }}{{ growth() }}%</b> this month</span>
            }
          </div>

          <div class="split">
            <a class="tile" routerLink="/finance/accounts" [attr.aria-label]="'Bank balance' + (hidden() ? '' : ', ' + inr(bankBalance()))">
              <span class="ti tb-bank"><ion-icon name="business" aria-hidden="true"></ion-icon></span>
              <span class="tb">
                <small nxFit><span>Bank Balance</span></small>
                <nx-amount class="tv" [value]="bankBalance()" [hidden]="hidden()" [room]="9" />
                <small>{{ dash.sheet().rows.length }} account{{ dash.sheet().rows.length === 1 ? '' : 's' }}</small>
              </span>
              <ion-icon class="tc" name="chevron-forward" aria-hidden="true"></ion-icon>
            </a>
            <a class="tile" routerLink="/finance/cards" [attr.aria-label]="'Card outstanding' + (hidden() ? '' : ', ' + inr(cardDues()))">
              <span class="ti tb-card"><ion-icon name="card" aria-hidden="true"></ion-icon></span>
              <span class="tb">
                <small nxFit><span>Card Outstanding</span></small>
                <nx-amount class="tv" [value]="cardDues()" [hidden]="hidden()" [room]="9" />
                <small>@if (nextCardDue(); as d) { Due {{ d | shortDate }} } @else { {{ finance.creditCards().length }} card{{ finance.creditCards().length === 1 ? '' : 's' }} }</small>
              </span>
              <ion-icon class="tc" name="chevron-forward" aria-hidden="true"></ion-icon>
            </a>
          </div>

          @if (bankBalance() > 0 && cardDues() > 0) {
            <div class="meter" [class.mid]="duesPct() >= 50" [class.high]="duesPct() >= 80" role="img" [attr.aria-label]="duesPct() + '% of your bank balance is owed on credit cards'">
              <span [style.width.%]="duesPct()"></span>
            </div>
            <p class="meter-l"><ion-icon name="information-circle-outline" aria-hidden="true"></ion-icon> {{ duesPct() }}% of your bank balance is owed on credit cards</p>
          } @else if (available() < 0) {
            <p class="meter-l warn"><ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon> Card bills are more than your bank balance</p>
          }

          @if (showSheet()) {
            <p class="formula">Bank balance − credit card bills = what you can spend<span><ion-icon name="link-outline" aria-hidden="true"></ion-icon> {{ linkedCount() }} linked account{{ linkedCount() === 1 ? '' : 's' }}</span></p>
            <nx-sparkline class="spark" [points]="dash.trend()" />
            <ul class="sheet">
              @for (r of dash.sheet().rows; track r.account.id) {
                <li><span>{{ r.account.nickname || r.account.bank_name }} ••{{ r.account.last4 }}<small>{{ r.source === 'alert' ? 'Bank-reported balance' : 'Opening balance + alerts' }}</small></span><b>{{ hidden() ? '•••' : (r.balance | inr) }}</b></li>
              } @empty {
                <li><span>No bank account added<small>Add one in Profile → My Accounts</small></span></li>
              }
              @for (c of finance.cardSummaries(); track c.card.id) {
                <li class="owe"><span>{{ c.card.nickname || c.card.bank_name }} Credit Card ••{{ c.card.last4 }}<small>Amount owed (spends − payments)</small></span><b>{{ hidden() ? '•••' : (c.outstanding > 0 ? '−' : '') + (c.outstanding | inr) }}</b></li>
              }
              <li class="tot"><span>Available balance</span><b>{{ hidden() ? '•••' : (available() | inr) }}</b></li>
              @if (dash.sheet().unlinkedCount) {
                <li><span>Alerts not linked to an account<small>{{ dash.sheet().unlinkedCount }} transactions · not in the total · link them in Finance</small></span><b>{{ hidden() ? '•••' : (dash.sheet().unlinked | inr) }}</b></li>
              }
            </ul>
            @if (dash.sheet().rows.length) { <a class="sheet-link" routerLink="/finance/accounts"><ion-icon name="call-outline" aria-hidden="true"></ion-icon> Check latest balance by missed call (free)</a> }
          }
        </section>

        <section aria-label="Quick access">
          <div class="nx-section-head"><h2>Quick Access</h2></div>
          <nav class="spot" aria-label="Money tools">
            @for (t of spots; track t.label) {
              <a class="sp" [routerLink]="t.link" [queryParams]="t.query ?? null" [attr.aria-label]="t.label">
                <span class="sq" [style.--a]="t.a"><ion-icon [name]="t.icon" aria-hidden="true"></ion-icon></span>
                <span class="sl" nxFit><span>{{ t.label }}</span></span>
              </a>
            }
          </nav>
        </section>

        <section aria-label="Bank accounts">
          <div class="nx-section-head"><h2>Bank Accounts</h2>@if (bankCards().length) { <a routerLink="/finance/accounts">View All <ion-icon name="arrow-forward" aria-hidden="true"></ion-icon></a> }</div>
          @if (bankCards().length) {
            <div class="banks" nxAutoSlide data-no-tab-swipe role="list" aria-label="Your banks and cards">
              @for (b of bankCards(); track b.tile.key) {
                <a class="bank" role="listitem" [class.cc]="b.tile.kind === 'credit'" [routerLink]="b.tile.link" [attr.aria-label]="bankLabel(b.tile)">
                  <span class="bh"><nx-bank-logo [brand]="b.tile.brand" [name]="b.tile.name" [size]="32" variant="wide" /></span>
                  <span class="bn">{{ b.tile.name }}</span>
                  <span class="bty">{{ b.type }}</span>
                  <span class="bty num">{{ b.masked || '&nbsp;' }}</span>
                  <small class="bl">{{ b.tile.kind === 'credit' ? 'Outstanding' : 'Available balance' }}</small>
                  <nx-amount class="ba" [class.nx-due]="b.tile.kind === 'credit' ? b.tile.payable > 0 : (b.tile.balance ?? 0) < 0" [value]="b.tile.kind === 'credit' ? b.tile.payable : b.tile.balance" [hidden]="hidden()" />
                  <span class="st" [class]="'st ' + b.tone"><i aria-hidden="true"></i>{{ b.status }}</span>
                </a>
              }
              <a class="bank add-bank" routerLink="/finance/accounts" aria-label="Add or manage accounts">
                <span class="plus"><ion-icon name="add" aria-hidden="true"></ion-icon></span>
                <span>Add account</span>
              </a>
            </div>
          } @else {
            <a class="nx-card nobank" routerLink="/finance/accounts">
              <span class="nx-tile blue"><ion-icon name="business-outline" aria-hidden="true"></ion-icon></span>
              <span class="body"><b>Add your bank accounts</b><small class="nx-muted">See every balance and card bill in one place. Balances update from your bank SMS.</small></span>
              <ion-icon name="chevron-forward" class="nx-muted" aria-hidden="true"></ion-icon>
            </a>
          }
        </section>

        <section class="ie" aria-label="Income and expenses this month">
          <a class="nx-card iec in" routerLink="/analytics" [queryParams]="{ tab: 'income' }">
            <span class="ieh"><span class="iic"><ion-icon name="arrow-down" aria-hidden="true"></ion-icon></span>Income</span>
            <nx-amount class="iev" [value]="dash.summary().income" [room]="10" />
            @if (dash.summary().incomeChangePct; as c) {
              <small class="iechg" [class.good]="c > 0" [class.bad]="c < 0"><ion-icon [name]="c > 0 ? 'arrow-up' : 'arrow-down'" aria-hidden="true"></ion-icon>{{ abs(c) }}% <span>vs last month</span></small>
            } @else {
              <small class="iechg">This month</small>
            }
            <nx-mini-trend class="mt" [points]="incomeTrend()" color="#12a150" label="Income, last 6 months" />
          </a>
          <a class="nx-card iec out" routerLink="/analytics" [queryParams]="{ tab: 'expenses' }">
            <span class="ieh"><span class="iic"><ion-icon name="arrow-up" aria-hidden="true"></ion-icon></span>Expenses</span>
            <nx-amount class="iev" [value]="dash.summary().expenses" [room]="10" />
            @if (dash.summary().expenseChangePct; as c) {
              <small class="iechg" [class.good]="c < 0" [class.bad]="c > 0"><ion-icon [name]="c > 0 ? 'arrow-up' : 'arrow-down'" aria-hidden="true"></ion-icon>{{ abs(c) }}% <span>vs last month</span></small>
            } @else {
              <small class="iechg">This month</small>
            }
            <nx-mini-trend class="mt" [points]="expenseTrend()" color="#e5383b" label="Expenses, last 6 months" />
          </a>
        </section>

        @if (tasksOn() && (tasks.tasks().length || tasks.history().length)) {
          <section class="today" aria-label="Today's tasks">
            <div class="nx-section-head">
              <h2>Today</h2>
              <a routerLink="/tasks">{{ tasks.todayList().length ? 'All tasks' : 'Open Tasks' }}</a>
            </div>
            @if (tasks.todayList().length) {
              <div class="tlist">
                @for (t of tasks.todayList().slice(0, 4); track t.id) { <nx-task-row [task]="t" [busy]="ticking() === t.id" (toggle)="tick($event)" /> }
              </div>
              @if (tasks.todayList().length > 4) { <a class="more" routerLink="/tasks">+ {{ tasks.todayList().length - 4 }} more</a> }
            } @else {
              <a class="nx-card tdone" routerLink="/tasks/new" [queryParams]="{ date: today }">
                <ion-icon name="checkmark-done-outline" aria-hidden="true"></ion-icon>
                <span>{{ tasks.doneToday().length ? 'All done for today · ' + tasks.doneToday().length + ' completed' : 'Nothing due today' }}<small>Tap to add a task</small></span>
              </a>
            }
          </section>
        }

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
          @for (q of quick(); track q.id) {
            <a class="qk" [routerLink]="q.link" [attr.aria-label]="q.label + ': ' + q.hint" [title]="q.hint">
              <span [class]="'nx-tile ' + q.color"><ion-icon [name]="q.icon" aria-hidden="true"></ion-icon></span>
              <span class="ql">{{ q.label }}</span>
            </a>
          }
        </nav>
        <a class="customise" routerLink="/settings/dashboard"><ion-icon name="grid-outline" aria-hidden="true"></ion-icon> Customise shortcuts</a>

        @if (links.quickAccess().length && linksOn()) {
          <div class="nx-section-head"><h2>My Quick Access</h2><a routerLink="/links/quick-access">Manage</a></div>
          <div class="qa" role="list" aria-label="My Quick Access">
            @for (l of links.quickAccess(); track l.id) {
              <button type="button" class="qa-item nx-card" role="listitem" (click)="openLink(l)" [attr.aria-label]="'Open ' + l.title">
                <span [class]="'nx-tile ' + linkColor(l)" aria-hidden="true"><ion-icon [name]="linkIcon(l)"></ion-icon></span>
                <span class="qa-t">{{ l.title }}</span>
              </button>
            }
          </div>
        }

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

        @if (recent().length) {
          <section aria-label="Recent transactions">
            <div class="nx-section-head"><h2>Recent Transactions</h2><a routerLink="/tabs/finance">See All</a></div>
            <div class="nx-card recent">
              @for (t of recent(); track t.id) {
                <a class="rt" [routerLink]="['/finance/transactions', t.id]">
                  <nx-txn-icon [bank]="finance.describe(t).bank" [icon]="t.direction === 'credit' ? 'arrow-down-outline' : 'bag-handle-outline'" [color]="t.direction === 'credit' ? 'green' : 'violet'" [direction]="t.direction" />
                  <span class="rb"><b>{{ finance.describe(t).label }}</b><small class="nx-muted">{{ t.txn_at | shortDate }} · {{ finance.categoryName(t.category_id) }}</small></span>
                  <b class="ra" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">{{ t.direction === 'credit' ? '+' : '−' }}{{ hidden() ? '•••' : (t.amount | inr) }}</b>
                </a>
              }
            </div>
          </section>
        }
      </main>
      @if (adding()) { <nx-quick-add slot="fixed" (closed)="adding.set(false)" /> } @else if (day.popupOpen()) { <nx-today-popup slot="fixed" /> }
    </ion-content>
  `,
  styles: `
    /* header */
    .top { padding: calc(14px + env(safe-area-inset-top, 0px)) 16px 4px; display: flex; flex-direction: column; gap: 14px; max-width: 720px; margin: 0 auto; }
    .brandrow { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .brand { display: flex; align-items: center; gap: 9px; min-width: 0; }
    .brand img { width: 38px; height: 38px; flex: none; filter: drop-shadow(0 4px 8px rgba(var(--nx-primary-rgb), .3)); }
    .brand .bt { display: flex; flex-direction: column; min-width: 0; line-height: 1.15; }
    .brand b { font: 800 19px var(--nx-font-display); letter-spacing: -.01em; background: linear-gradient(90deg, var(--nx-primary), var(--nx-primary-strong)); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .brand small { font-size: 11px; color: var(--nx-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .actions { display: flex; gap: 4px; flex: none; }
    .hb { position: relative; }
    .hb .badge { position: absolute; top: -4px; right: -6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #d42a32; color: #fff; font: 700 10.5px/18px var(--nx-font-body); text-align: center; box-shadow: 0 0 0 2px var(--nx-bg); animation: nx-pop .4s cubic-bezier(.34,1.56,.64,1); }
    .hello { display: flex; align-items: center; gap: 12px; }
    .hi { flex: 1; min-width: 0; }
    .hi h1 { font: 600 clamp(15px, 4.6vw, 19px) var(--nx-font-display); margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hi p { margin: 2px 0 0; color: var(--nx-muted); font-size: 12.5px; display: flex; align-items: center; gap: 5px; }
    .wave { display: inline-block; transform-origin: 70% 70%; animation: wave 2.4s 1s ease-in-out 2; }
    @keyframes wave { 0%, 60%, 100% { transform: rotate(0); } 10%, 30% { transform: rotate(14deg); } 20%, 40% { transform: rotate(-8deg); } }
    .add { flex: none; width: 42px; height: 42px; border-radius: 14px; border: 0; display: grid; place-items: center; font-size: 22px; color: #fff; background: var(--nx-hero-gradient); box-shadow: 0 8px 18px rgba(var(--nx-primary-rgb), .35); cursor: pointer; transition: transform .2s cubic-bezier(.34,1.56,.64,1); }
    .add:active { transform: scale(.92); }

    .evb.many { display: flex; gap: 12px; overflow-x: auto; scroll-snap-type: x mandatory; margin: 0 -16px; padding: 0 16px 10px; scroll-padding: 0 16px; scrollbar-width: none; }
    .evb.many > * { flex: 0 0 90%; scroll-snap-align: start; }
    .spot { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
    .sp { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px 1px 10px; border-radius: 18px; background: var(--nx-surface); border: 1px solid var(--nx-line); box-shadow: var(--nx-shadow-card); text-decoration: none; color: var(--nx-ink); min-width: 0; transition: transform .2s cubic-bezier(.34,1.56,.64,1); }
    .sp:active { transform: scale(.94); }
    .sq { width: 44px; height: 44px; border-radius: 14px; display: grid; place-items: center; font-size: 22px; color: color-mix(in srgb, var(--a) 82%, var(--nx-ink)); background: color-mix(in srgb, var(--a) 15%, var(--nx-surface)); }
    .sl { font: 600 clamp(10px, 2.9vw, 12px)/1.3 var(--nx-font-body); width: 100%; text-align: center; }
    @media (max-width: 359px) { .spot { gap: 5px; } .sq { width: 38px; height: 38px; font-size: 19px; border-radius: 12px; } }
    .recent { display: flex; flex-direction: column; padding: 6px 14px; }
    .rt { display: flex; align-items: center; gap: 12px; padding: 10px 0; text-decoration: none; color: inherit; }
    .rt + .rt { border-top: 1px solid var(--nx-line); }
    .rb { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .rb b { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rb small { font-size: 12px; }
    .ra { font-size: 14px; white-space: nowrap; }
    .qa { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
    .qa-item { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 6px; border: 0; font: inherit; color: inherit; cursor: pointer; min-width: 0; }
    .qa-t { font-size: 12px; font-weight: 500; text-align: center; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; max-width: 100%; }
    .tlist { display: flex; flex-direction: column; gap: 8px; }
    .more { display: block; text-align: center; font-size: 13px; color: var(--nx-primary); text-decoration: none; padding: 4px; }
    .tdone { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
    .tdone ion-icon { font-size: 26px; color: var(--nx-success); flex: none; }
    .tdone span { display: flex; flex-direction: column; font-size: 14px; font-weight: 500; }
    .tdone small { font-size: 12px; color: var(--nx-muted); font-weight: 400; }
    .banks { display: flex; gap: 12px; overflow-x: auto; scroll-snap-type: x mandatory; padding: 4px 16px 10px; margin: 0 -16px; scrollbar-width: none; scroll-padding: 0 16px; -webkit-overflow-scrolling: touch; }
    .banks::-webkit-scrollbar { display: none; }
    .bank { flex: 0 0 clamp(150px, 45vw, 188px); scroll-snap-align: start; display: flex; flex-direction: column; align-items: stretch; gap: 2px; padding: 14px; border-radius: 18px; background: var(--nx-surface); border: 1px solid var(--nx-line); box-shadow: var(--nx-shadow-card); text-decoration: none; color: inherit; min-width: 0; transition: transform .2s cubic-bezier(.34,1.56,.64,1); }
    .bank:active { transform: scale(.97); }
    .bank .bh { display: flex; align-items: center; margin-bottom: 8px; min-height: 32px; min-width: 0; }
    .bank .bn { font-weight: 700; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bank .bty { font-size: 12px; color: var(--nx-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bank .num { font-variant-numeric: tabular-nums; }
    .bank .bl { font-size: 11.5px; color: var(--nx-muted); margin-top: 8px; }
    .bank .ba { font: 700 19px/1.3 var(--nx-font-display); }
    .st { display: inline-flex; align-items: center; align-self: flex-start; gap: 5px; margin-top: 8px; font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 12px; max-width: 100%; box-sizing: border-box; }
    .st i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }
    .st.ok { color: var(--nx-success); background: var(--nx-success-soft); }
    .st.warn { color: color-mix(in srgb, var(--nx-warning) 75%, var(--nx-ink)); background: var(--nx-warning-soft); }
    .st.bad { color: var(--nx-danger); background: var(--nx-danger-soft); }
    .add-bank { flex-basis: 110px; align-items: center; justify-content: center; gap: 8px; font-size: 12.5px; font-weight: 600; color: var(--nx-primary); border: 2px dashed var(--nx-line); background: transparent; box-shadow: none; }
    .add-bank .plus { width: 38px; height: 38px; border-radius: 13px; display: grid; place-items: center; font-size: 22px; background: var(--nx-primary-soft); }
    .nobank { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
    .nobank .body { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .nobank small { font-size: 12px; }

    .ie { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .iec { display: flex; flex-direction: column; gap: 4px; padding: 14px 14px 10px; text-decoration: none; color: inherit; min-width: 0; overflow: hidden; }
    .ieh { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--nx-muted); }
    .iic { width: 28px; height: 28px; border-radius: 10px; display: grid; place-items: center; font-size: 15px; }
    .in .iic { color: var(--nx-success); background: var(--nx-success-soft); }
    .out .iic { color: var(--nx-danger); background: var(--nx-danger-soft); }
    .iev { font: 700 19px/1.3 var(--nx-font-display); margin-top: 4px; }
    .iechg { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px; font-size: 11.5px; font-weight: 600; color: var(--nx-muted); }
    .iechg span { font-weight: 500; color: var(--nx-muted); margin-left: 2px; }
    .iechg.good { color: var(--nx-success); } .iechg.bad { color: var(--nx-danger); }
    .mt { height: 40px; margin: 6px -2px 0; }
    .me-link { display: inline-flex; border-radius: 50%; flex: none; }
    .me-link:active { transform: scale(0.96); }
    .balance { padding: 16px 16px 18px; border-radius: 24px; }
    .balance > :not(.art):not(.waves) { position: relative; z-index: 1; }
    .waves { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: 64px; pointer-events: none; }
    .waves path { fill: #7cc0ff; opacity: .16; }
    .art { position: absolute; top: 14px; right: 12px; width: 112px; height: 92px; z-index: 0; }
    .headline { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; max-width: calc(100% - 112px); min-height: 92px; }
    .balance .row { display: flex; align-items: center; gap: 8px; max-width: 100%; }
    .lbl ion-icon { flex: none; }
    .lbl { display: inline-flex; gap: 6px; align-items: center; background: none; border: 0; padding: 0; color: inherit; font: 500 15px var(--nx-font-body); min-width: 0; white-space: nowrap; cursor: pointer; }
    .sheet { list-style: none; margin: 0; padding: 10px 12px; border-radius: 14px; background: rgba(6, 22, 70, .42); display: flex; flex-direction: column; gap: 8px; }
    .sheet li { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 13px; }
    .sheet li span { display: flex; flex-direction: column; }
    .sheet li b { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sheet li.owe b { color: #ffd1da; }
    .sheet li.tot { border-top: 1px dashed rgba(255,255,255,.4); padding-top: 8px; font-weight: 600; font-size: 14px; }
    .sheet small { font-size: 11px; opacity: .85; }
    .eye { flex: none; background: rgba(255,255,255,.18); border: 0; color: #fff; font-size: 18px; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; }
    .big { width: 100%; font-size: clamp(28px, 9.4vw, 38px); line-height: 1.2; letter-spacing: -0.02em; font-weight: 700; }
    .big.minus { color: #ffd1da; }
    .chg { display: inline-flex; align-items: center; gap: 5px; color: #fff; font-weight: 500; font-size: 12.5px; padding: 4px 10px; border-radius: 999px; background: #0b7a45; white-space: nowrap; }
    .chg.neg { background: #b4233c; }
    .formula { margin: 14px 0 0; font-size: 12px; opacity: .92; display: flex; flex-direction: column; gap: 4px; }
    .formula span { display: inline-flex; align-items: center; gap: 4px; }
    @media (max-width: 359px) { .art { width: 88px; height: 72px; } .headline { max-width: calc(100% - 84px); min-height: 80px; } .ti { display: none !important; } }
    .split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 14px; }
    .tile { position: relative; display: flex; gap: 8px; align-items: center; padding: 10px; border-radius: 16px; background: var(--db-tile); border: 1px solid var(--db-tile-line); color: var(--db-tile-ink); text-decoration: none; min-width: 0; transition: transform .15s; }
    .tile:active { transform: scale(.98); }
    .ti { width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center; font-size: 17px; flex: none; color: #fff; }
    .ti.tb-bank { background: #1d63e6; }
    .ti.tb-card { background: #6d4be0; }
    .tb { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .tb small { font-size: 11px; line-height: 1.35; color: var(--db-tile-muted); overflow-wrap: anywhere; }
    .tv { font: 700 16px/1.35 var(--nx-font-display); }
    .tv { padding-right: 14px; box-sizing: border-box; }
    .tc { position: absolute; right: 8px; top: calc(50% - 7px); font-size: 14px; }
    .meter { height: 8px; margin: 14px 0 8px; border-radius: 4px; background: rgba(255,255,255,.28); overflow: hidden; }
    .meter span { display: block; height: 100%; min-width: 6px; max-width: 100%; border-radius: 4px; background: #4be08c; }
    .meter.mid span { background: #ffb45c; }
    .meter.high span { background: #ff8d97; }
    .meter-l { margin: 0; font-size: 12px; display: flex; align-items: center; gap: 6px; }
    .meter-l ion-icon { flex: none; font-size: 16px; }
    .meter-l.warn { margin-top: 12px; color: #ffdfe4; font-weight: 600; }
    .spark { height: 48px; margin: 8px -16px 10px; }
    .nx-banner { text-decoration: none; color: var(--nx-ink); }
    section > .nx-section-head { margin-bottom: 10px; }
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
    .customise { display: inline-flex; align-items: center; gap: 6px; align-self: flex-end; margin-top: -6px; font-size: 12.5px; font-weight: 600; color: var(--nx-primary); text-decoration: none; }
    .ask { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
    .ask .body { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .ask .nx-muted { font-size: 12.5px; }
  `,
})
export class HomePage implements OnInit {
  readonly auth = inject(AuthService);
  readonly photo = inject(ProfilePhotoService);
  readonly dash = inject(DashboardService);
  readonly finance = inject(FinanceService);
  private readonly bills = inject(BillsService);
  private readonly store = inject(DataStore);
  readonly insights = inject(InsightsService);
  readonly day = inject(TodayService);
  private readonly events = inject(EventsService);
  readonly portal = inject(PortalService);
  readonly hidden = signal(false);
  private readonly messages = inject(MessagesService);
  readonly unreadMessages = computed(() => this.messages.unreadTotal());

  /** Colourful tiles under the balance: the money tools people open most. */
  readonly spots: ReadonlyArray<{ label: string; icon: string; link: string; query?: Record<string, string>; a: string }> = [
    { label: 'Analytics', icon: 'pie-chart', link: '/analytics', a: '#16a34a' },
    { label: 'Expenses', icon: 'bag-handle', link: '/analytics', query: { tab: 'expenses' }, a: '#e5484d' },
    { label: 'Budgets', icon: 'wallet', link: '/finance/budgets', a: '#e8790c' },
    { label: 'Calculator', icon: 'calculator', link: '/calculator', a: '#2f6bff' },
    { label: 'Reports', icon: 'document-text', link: '/reports', a: '#0d9488' },
  ];

  /** "Good morning" … by the hour (re-read on each change detection is cheap; refreshes on open). */
  readonly greeting = signal(greetingFor(new Date()));
  readonly todayLabel = signal(TODAY.format(new Date()));
  /** Bank balance growth since the 1st of this month. */
  readonly growth = computed(() => monthGrowth(this.bankBalance(), this.finance.accounts(), this.finance.transactions()));
  /** Own accounts and cards the user has added. */
  readonly linkedCount = computed(() => this.finance.banks().reduce((n, g) => n + g.accounts.length, 0));
  private readonly series = computed(() => monthSeries(new Date(), 6, this.finance.transactions(), this.store.expenses.items()));
  readonly incomeTrend = computed(() => this.series().map((p) => p.income));
  readonly expenseTrend = computed(() => this.series().map((p) => p.expense));

  /** Bank and credit card tiles with their account type and status line. */
  readonly bankCards = computed(() => {
    const groups = new Map(this.finance.banks().map((g) => [g.key, g]));
    return this.finance.bankTiles().map((tile) => {
      const g = groups.get(tile.key.replace(/~cc$/, ''));
      if (tile.kind === 'credit') {
        const cards = g?.accounts.filter((a) => a.account_type === 'credit_card') ?? [];
        const due = cards
          .map((c) => this.bills.cardBill(c))
          .filter((v) => v && isOpen(v.status))
          .map((v) => v!.bill.due_date)
          .sort()[0];
        const days = due ? daysUntil(due) : null;
        const status = tile.payable <= 0 ? 'No dues' : days === null ? 'Bill not in yet' : days < 0 ? 'Overdue' : days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`;
        const tone = tile.payable <= 0 ? 'ok' : days !== null && days <= 3 ? 'bad' : 'warn';
        return { tile, type: cards.length > 1 ? `${cards.length} credit cards` : 'Credit card', masked: maskedNumbers(cards), status, tone };
      }
      const held = g?.accounts.filter((a) => a.account_type !== 'credit_card') ?? [];
      const type = held.length === 1 ? (TYPE[held[0].account_type] ?? 'Account') : `${held.length} accounts · ${[...new Set(held.map((a) => TYPE[a.account_type] ?? 'Account'))].join(', ')}`;
      const status = tile.balance === null ? 'Balance not set' : tile.estimated ? 'Estimated' : 'Bank-reported';
      return { tile, type, masked: maskedNumbers(held), status, tone: tile.balance === null || tile.estimated ? 'warn' : 'ok' };
    });
  });

  /** Last few transactions (newest first), like a bank app's home. */
  readonly recent = computed(() =>
    this.finance
      .transactions()
      .filter((t) => t.status !== 'rejected' && !t.deleted_at)
      .sort((a, b) => b.txn_at.localeCompare(a.txn_at))
      .slice(0, 4),
  );

  /** Screen-reader text for a bank tile; amounts are left out while they are hidden. */
  bankLabel(b: BankTile): string {
    const name = b.kind === 'credit' ? `${b.name} ${b.label}` : `${b.name} bank account`;
    if (this.hidden()) return name;
    if (b.kind === 'bank') return b.balance === null ? name : `${name}, balance ${formatInr(b.balance)}`;
    return `${name}, payable ${formatInr(b.payable)}${b.available !== null ? `, available limit ${formatInr(b.available)}` : ''}`;
  }
  private readonly config = inject(AppConfigService);
  readonly links = inject(SmartLinksService);
  private readonly router = inject(Router);
  /** Hidden when an admin has switched Smart Links off. */
  readonly linksOn = computed(() => this.config.isAvailable('/links'));
  readonly tasksOn = computed(() => this.config.isAvailable('/tasks'));
  readonly tasks = inject(TasksService);
  private readonly toast = inject(ToastService);
  readonly today = todayIso();
  readonly adding = signal(false);
  readonly ticking = signal<string | null>(null);

  /** Ticks a task off from Home, with Undo. */
  async tick(t: Task): Promise<void> {
    if (this.ticking()) return;
    this.ticking.set(t.id);
    try {
      const { next } = await this.tasks.complete(t);
      const c = this.tasks.lastCompletion(t.id);
      const msg = next ? `Done. Next: ${dueLabel(next, todayIso())}` : 'Done';
      if (c) await this.toast.withAction(msg, 'Undo', () => this.tasks.undo(c));
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.ticking.set(null);
    }
  }
  /** Shortcut icons in a grid, in the user's chosen order, without hidden or switched-off features. */
  readonly quick = computed(() => {
    const p = this.config.prefs();
    return arrangeItems(HOME_SHORTCUTS, (q) => q.id, p.order, p.hidden).filter((q) => this.config.isAvailable(q.link));
  });
  readonly topAlerts = computed(() => this.dash.alerts().slice(0, 4));
  readonly showSheet = signal(false);
  /** Money in bank / debit card accounts. */
  readonly bankBalance = computed(() => this.dash.balance());
  /** Everything owed on credit cards right now. */
  readonly cardDues = computed(() => this.finance.cardDues());
  /** What the user can really spend: bank balance minus credit card bills. */
  readonly available = computed(() => this.bankBalance() - this.cardDues());
  readonly duesPct = computed(() => {
    const bank = this.bankBalance();
    return bank > 0 ? Math.min(100, Math.round((this.cardDues() / bank) * 100)) : 0;
  });
  /** Earliest due date among unpaid credit card bills. */
  readonly nextCardDue = computed(() => {
    const dates = this.finance
      .creditCards()
      .map((c) => this.bills.cardBill(c))
      .filter((v) => v && isOpen(v.status))
      .map((v) => v!.bill.due_date)
      .sort();
    return dates[0] ?? null;
  });

  inr(paise: number): string {
    return formatInr(paise);
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  ngOnInit(): void {
    void this.load().finally(() => this.day.dataReady());
    void this.insights.loadDismissed();
  }

  private readonly bulb = viewChild(ThemeBulbComponent);

  ionViewWillEnter(): void {
    this.day.checkDay();
  }

  /** Once the screen is visible, so the whole swing is seen. */
  ionViewDidEnter(): void {
    this.bulb()?.greet();
  }

  async load(force = false): Promise<void> {
    await Promise.all([this.dash.load(force), this.finance.load(force), this.bills.load(force), this.links.load(force).catch(() => undefined), this.tasks.load(force).catch(() => undefined), this.events.load(force).catch(() => undefined)]);
  }

  linkIcon(l: SmartLink): string {
    return linkIcon(l);
  }

  linkColor(l: SmartLink): string {
    return LINK_SOURCES[l.source_type].color;
  }

  /** One tap: opens the original (Drive, Gmail, website…), or the saved text when there is no link. */
  async openLink(l: SmartLink): Promise<void> {
    if (!(await this.links.open(l))) await this.router.navigate(['/links', l.id]);
  }

  async refresh(ev: CustomEvent): Promise<void> {
    this.greeting.set(greetingFor(new Date()));
    this.todayLabel.set(TODAY.format(new Date()));
    await this.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
