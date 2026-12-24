import { CountUpComponent } from '../../shared/ui/count-up.component';
import { MountainSceneComponent } from '../../shared/ui/mountain-scene.component';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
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
import { ToastService } from '../../core/ui/toast.service';
import { dueLabel } from '../../shared/domain/tasks';
import { todayIso } from '../../shared/domain/day-math';
import { Task } from '../../shared/models/domain';
import { formatInr } from '../../shared/domain/money';
import { BankBadgeComponent } from '../finance/bank-badge.component';
import { SmartLinksService } from '../smart-links/smart-links.service';
import { LINK_SOURCES, linkIcon } from '../../shared/domain/smart-links';
import { SmartLink } from '../../shared/models/domain';
import { InsightsService } from '../finance/insights.service';
import { DashboardService } from './dashboard.service';
import { HOME_SHORTCUTS } from './home-shortcuts';
import { MessagesService } from '../messages/messages.service';
import { arrangeItems } from '../../core/config/app-config';
import { AppConfigService } from '../../core/config/app-config.service';

@Component({
  selector: 'nx-home',
  imports: [CountUpComponent, MountainSceneComponent, TxnIconComponent, IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, InrPipe, ShortDatePipe, AvatarComponent, SparklineComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, BankBadgeComponent, TaskRowComponent, QuickAddComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>

      <header class="nx-header greet">
        <div class="who">
          <a class="me-link" routerLink="/tabs/profile" aria-label="Open your profile"><nx-avatar [name]="auth.profile()?.full_name ?? ''" [size]="50" [src]="photo.url()" /></a>
          <div>
            <h1>Hello, {{ auth.firstName() }}! <span aria-hidden="true">👋</span></h1>
            <p>Here's your financial overview</p>
          </div>
        </div>
        <div class="actions">
          <button class="nx-icon-btn" type="button" (click)="adding.set(true)" aria-label="Quick add"><ion-icon name="add"></ion-icon></button>
          <a class="nx-icon-btn msg" routerLink="/tabs/messages" [attr.aria-label]="'Messages' + (unreadMessages() ? ', ' + unreadMessages() + ' unread' : '')">
            <ion-icon name="chatbox-ellipses-outline"></ion-icon>
            @if (unreadMessages() > 0) { <span class="badge">{{ unreadMessages() > 99 ? '99+' : unreadMessages() }}</span> }
          </a>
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

        <section class="nx-hero balance" aria-label="Available balance">
          <nx-mountain-scene class="scene" tone="hero" />
          <div class="row">
            <button class="lbl" type="button" (click)="showSheet.set(!showSheet())" [attr.aria-expanded]="showSheet()">
              <ion-icon name="wallet-outline" aria-hidden="true"></ion-icon> Available Balance <ion-icon [name]="showSheet() ? 'chevron-up' : 'chevron-down'" aria-hidden="true"></ion-icon>
            </button>
            <button class="eye" type="button" (click)="hidden.set(!hidden())" [attr.aria-label]="hidden() ? 'Show balance' : 'Hide balance'">
              <ion-icon [name]="hidden() ? 'eye-off' : 'eye'"></ion-icon>
            </button>
          </div>
          <div class="row amt">
            <span class="big nx-amount" [class.minus]="available() < 0">@if (hidden()) { ₹ • • • • • } @else { <nx-count-up [value]="available()" /> }</span>
            @if (change() !== null) {
              <span class="chg" [class.neg]="change()! < 0"><ion-icon [name]="change()! < 0 ? 'arrow-down' : 'arrow-up'"></ion-icon>{{ change()! > 0 ? '+' : '' }}{{ change() }}%</span>
            }
          </div>
          <p class="formula">Bank balance − credit card bills = what you can spend</p>

          <div class="split">
            <a class="tile" routerLink="/finance/accounts">
              <span class="ti bank"><ion-icon name="business-outline" aria-hidden="true"></ion-icon></span>
              <span class="tb">
                <small>Bank balance</small>
                <b>{{ hidden() ? '•••' : (bankBalance() | inr) }}</b>
                <small>{{ dash.sheet().rows.length }} account{{ dash.sheet().rows.length === 1 ? '' : 's' }}</small>
              </span>
            </a>
            <a class="tile" routerLink="/finance/cards">
              <span class="ti card"><ion-icon name="card-outline" aria-hidden="true"></ion-icon></span>
              <span class="tb">
                <small>Card bills</small>
                <b>{{ hidden() ? '•••' : (cardDues() > 0 ? '−' : '') + (cardDues() | inr) }}</b>
                <small>@if (nextCardDue(); as d) { Next due {{ d | shortDate }} } @else { {{ finance.creditCards().length }} card{{ finance.creditCards().length === 1 ? '' : 's' }} }</small>
              </span>
            </a>
          </div>

          @if (bankBalance() > 0 && cardDues() > 0) {
            <div class="meter" role="img" [attr.aria-label]="duesPct() + '% of your bank balance is owed on credit cards'">
              <span [style.width.%]="duesPct()"></span>
            </div>
            <p class="meter-l">{{ duesPct() }}% of your bank balance is owed on credit cards</p>
          } @else if (available() < 0) {
            <p class="meter-l warn"><ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon> Card bills are more than your bank balance</p>
          }

          <nx-sparkline class="spark" [points]="dash.trend()" />

          @if (showSheet()) {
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

        <nav class="spot" aria-label="Money tools">
          @for (t of spots; track t.label) {
            <a class="sp" [routerLink]="t.link" [queryParams]="t.query ?? null" [attr.aria-label]="t.label">
              <span class="sq" [style.--a]="t.a" [style.--b]="t.b"><ion-icon [name]="t.icon" aria-hidden="true"></ion-icon></span>
              <span class="sl">{{ t.label }}</span>
            </a>
          }
        </nav>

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

        @if (finance.banks().length) {
          <div class="nx-section-head"><h2>Banks</h2><a routerLink="/finance/accounts">See all</a></div>
          <div class="banks" role="list" aria-label="Your banks">
            @for (b of finance.bankTiles(); track b.key) {
              <a class="bank nx-card" role="listitem" [class.cc]="b.kind === 'credit'" [routerLink]="b.link" [attr.aria-label]="bankLabel(b)">
                <span class="bh">
                  <nx-bank-badge [brand]="b.brand" [name]="b.name" [size]="40" />
                  @if (b.kind === 'credit') { <ion-icon name="card-outline" class="ccic" aria-hidden="true"></ion-icon> }
                </span>
                <span class="bn">{{ b.name }}</span>
                @if (b.kind === 'credit') {
                  <span class="cclabel">{{ b.label }}</span>
                  <b class="nx-amount" [class.nx-due]="b.payable > 0"><small>Payable</small> {{ hidden() ? '•••' : (b.payable | inr) }}</b>
                  @if (b.available !== null) { <small class="avl">Avl limit {{ hidden() ? '•••' : (b.available | inr) }}</small> }
                } @else {
                  <span class="cclabel acc">Bank account</span>
                  <b class="nx-amount" [class.nx-out]="(b.balance ?? 0) < 0">{{ b.balance === null ? '—' : hidden() ? '•••' : (b.balance | inr) }}</b>
                }
              </a>
            }
          </div>
        }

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
      </main>
      @if (adding()) { <nx-quick-add slot="fixed" (closed)="adding.set(false)" /> }
    </ion-content>
  `,
  styles: `
    .msg { position: relative; }
    .msg .badge { position: absolute; top: -4px; right: -6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--nx-danger); color: #fff; font: 700 10.5px/18px var(--nx-font-body); text-align: center; box-shadow: 0 0 0 2px var(--nx-bg); animation: nx-pop .4s cubic-bezier(.34,1.56,.64,1); }
    .spot { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
    .sp { display: flex; flex-direction: column; align-items: center; gap: 7px; padding: 12px 4px 10px; border-radius: 18px; background: var(--nx-surface); box-shadow: var(--nx-shadow-card); text-decoration: none; color: var(--nx-ink); transition: transform .2s cubic-bezier(.34,1.56,.64,1); }
    .sp:active { transform: scale(.94); }
    .sq { position: relative; width: 46px; height: 46px; border-radius: 15px; display: grid; place-items: center; color: #fff; font-size: 22px; background: linear-gradient(145deg, var(--a), var(--b)); box-shadow: 0 8px 16px color-mix(in srgb, var(--b) 40%, transparent), inset 0 -3px 0 rgba(0,0,0,.12), inset 0 2px 0 rgba(255,255,255,.35); }
    .sq::after { content: ''; position: absolute; inset: 4px 8px auto 8px; height: 12px; border-radius: 10px; background: linear-gradient(180deg, rgba(255,255,255,.45), rgba(255,255,255,0)); }
    .sp:nth-child(1) .sq { animation: nx-pop .5s .15s cubic-bezier(.34,1.56,.64,1) both; }
    .sp:nth-child(2) .sq { animation: nx-pop .5s .22s cubic-bezier(.34,1.56,.64,1) both; }
    .sp:nth-child(3) .sq { animation: nx-pop .5s .29s cubic-bezier(.34,1.56,.64,1) both; }
    .sp:nth-child(4) .sq { animation: nx-pop .5s .36s cubic-bezier(.34,1.56,.64,1) both; }
    .sl { font: 600 12px var(--nx-font-body); }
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
    .banks { display: flex; gap: 10px; overflow-x: auto; scroll-snap-type: x mandatory; padding: 2px 2px 6px; margin: 0 -2px; scrollbar-width: none; }
    .banks::-webkit-scrollbar { display: none; }
    .bank { flex: 0 0 132px; scroll-snap-align: start; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px; text-decoration: none; color: inherit; min-width: 0; }
    .bank nx-bank-badge { margin-bottom: 4px; }
    .bank .bn { font-weight: 600; font-size: 13px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bank b { font-size: 15px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .bank b small { font-size: 11px; font-weight: 500; color: var(--nx-muted); }
    .bank .bh { display: flex; align-items: center; justify-content: space-between; width: 100%; }
    .bank .ccic { font-size: 18px; color: var(--nx-danger); }
    .bank .cclabel { font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .03em; color: var(--nx-danger); background: var(--nx-danger-soft); padding: 1px 6px; border-radius: 6px; margin-top: -2px; }
    .bank .cclabel.acc { color: var(--nx-muted); background: var(--nx-surface-2); }
    .bank .avl { font-size: 11px; color: var(--nx-muted); font-variant-numeric: tabular-nums; }
    .greet { padding-top: calc(16px + env(safe-area-inset-top, 0px)); }
    .who { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .who h1 { font-family: var(--nx-font-display); font-size: 20px; font-weight: 600; margin: 0; }
    .who p { margin: 2px 0 0; color: var(--nx-muted); font-size: 13px; }
    .me-link { display: inline-flex; border-radius: 50%; flex: none; }
    .me-link:active { transform: scale(0.96); }
    .balance { padding-bottom: 0; overflow: hidden; }
    .balance > :not(.scene) { position: relative; z-index: 1; }
    .scene { position: absolute; right: -4px; bottom: 0; width: 72%; height: 128px; z-index: 0; }
    .balance::before { content: ''; position: absolute; width: 220px; height: 220px; right: -70px; top: -90px; border-radius: 50%; background: radial-gradient(circle, rgba(255,255,255,.22), rgba(255,255,255,0) 70%); pointer-events: none; }
    .balance .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; position: relative; }
    .lbl { display: inline-flex; gap: 6px; align-items: center; font-weight: 500; opacity: 0.95; background: none; border: 0; padding: 0; color: inherit; font: inherit; cursor: pointer; }
    .sheet { list-style: none; margin: 0 0 12px; padding: 10px 12px; border-radius: 14px; background: rgba(255,255,255,.14); position: relative; display: flex; flex-direction: column; gap: 8px; }
    .sheet li { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 13px; }
    .sheet li span { display: flex; flex-direction: column; }
    .sheet li b { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sheet li.owe b { color: #ffd1da; }
    .sheet li.tot { border-top: 1px dashed rgba(255,255,255,.4); padding-top: 8px; font-weight: 600; font-size: 14px; }
    .sheet small { font-size: 10.5px; opacity: .75; }
    .eye { background: none; border: 0; color: #fff; font-size: 22px; padding: 4px; cursor: pointer; }
    .amt { justify-content: flex-start; margin-top: 6px; }
    .big { font-size: 34px; letter-spacing: -0.01em; font-weight: 700; }
    .big.minus { color: #ffd1da; }
    .chg { display: inline-flex; align-items: center; gap: 2px; color: #3cf0a0; font-weight: 600; font-size: 14px; margin-left: 10px; }
    .chg.neg { color: #ffb3c0; }
    .formula { margin: 2px 0 12px; font-size: 11.5px; opacity: .8; position: relative; }
    .split { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; position: relative; }
    .tile { display: flex; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 16px; background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.22); color: #fff; text-decoration: none; backdrop-filter: blur(6px); min-width: 0; }
    .tile:active { background: rgba(255,255,255,.22); }
    .ti { width: 34px; height: 34px; border-radius: 11px; display: grid; place-items: center; font-size: 18px; flex: none; }
    .ti.bank { background: rgba(60, 240, 160, .25); color: #b9ffe0; }
    .ti.card { background: rgba(255, 120, 150, .25); color: #ffd1da; }
    .tb { display: flex; flex-direction: column; min-width: 0; }
    .tb small { font-size: 11px; opacity: .8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tb b { font-size: 15.5px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .meter { height: 6px; margin: 12px 0 4px; border-radius: 3px; background: rgba(60, 240, 160, .35); overflow: hidden; position: relative; }
    .meter span { display: block; height: 100%; max-width: 100%; border-radius: 3px; background: linear-gradient(90deg, #ff9db2, #ff6b8b); }
    .meter-l { margin: 0; font-size: 11px; opacity: .85; position: relative; display: flex; align-items: center; gap: 4px; }
    .meter-l.warn { margin-top: 10px; color: #ffd1da; opacity: 1; font-weight: 600; }
    .spark { height: 64px; margin: 46px -18px 0; }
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
  readonly insights = inject(InsightsService);
  readonly hidden = signal(false);
  private readonly messages = inject(MessagesService);
  readonly unreadMessages = computed(() => this.messages.unreadTotal());

  /** Colourful tiles under the balance: the money tools people open most. */
  readonly spots: ReadonlyArray<{ label: string; icon: string; link: string; query?: Record<string, string>; a: string; b: string }> = [
    { label: 'Analytics', icon: 'pie-chart', link: '/analytics', a: '#22c55e', b: '#15803d' },
    { label: 'Expenses', icon: 'bag-handle', link: '/analytics', query: { tab: 'expenses' }, a: '#fb7185', b: '#e11d48' },
    { label: 'Budgets', icon: 'wallet', link: '/finance/budgets', a: '#fbbf24', b: '#ea580c' },
    { label: 'Goals', icon: 'flag', link: '/goals', a: '#60a5fa', b: '#4f46e5' },
  ];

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
  readonly change = computed(() => this.dash.summary().incomeChangePct);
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

  ngOnInit(): void {
    void this.load();
    void this.insights.loadDismissed();
  }

  async load(force = false): Promise<void> {
    await Promise.all([this.dash.load(force), this.finance.load(force), this.bills.load(force), this.links.load(force).catch(() => undefined), this.tasks.load(force).catch(() => undefined)]);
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
    await this.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
