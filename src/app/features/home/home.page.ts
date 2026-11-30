import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { AuthService } from '../../core/auth/auth.service';
import { InrPipe } from '../../shared/ui/pipes';
import { AvatarComponent } from '../../shared/ui/avatar.component';
import { SparklineComponent } from '../../shared/ui/sparkline.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { BillsService } from '../bills/bills.service';
import { FinanceService } from '../finance/finance.service';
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
            <span class="lbl">Total Balance <ion-icon name="chevron-down" aria-hidden="true"></ion-icon></span>
            <button class="eye" type="button" (click)="hidden.set(!hidden())" [attr.aria-label]="hidden() ? 'Show balance' : 'Hide balance'">
              <ion-icon [name]="hidden() ? 'eye-off' : 'eye'"></ion-icon>
            </button>
          </div>
          <div class="row amt">
            <span class="big nx-amount">{{ hidden() ? '₹ • • • • •' : (dash.balance() | inr) }}</span>
            @if (change() !== null) {
              <span class="chg" [class.neg]="change()! < 0"><ion-icon [name]="change()! < 0 ? 'arrow-down' : 'arrow-up'"></ion-icon>{{ change()! > 0 ? '+' : '' }}{{ change() }}%</span>
            }
          </div>
          <nx-sparkline class="spark" [points]="dash.trend()" />
          <p class="est">Estimated from your bank alerts and opening balances</p>
        </section>

        <div class="nx-grid-2">
          <a class="nx-card stat" routerLink="/tabs/finance">
            <span class="nx-muted">Income</span>
            <span class="nx-amount nx-in">{{ dash.summary().income | inr }} <ion-icon name="arrow-up"></ion-icon></span>
          </a>
          <a class="nx-card stat" routerLink="/tabs/finance">
            <span class="nx-muted">Expenses</span>
            <span class="nx-amount nx-out">{{ dash.summary().expenses | inr }} <ion-icon name="arrow-down"></ion-icon></span>
          </a>
        </div>

        @if (finance.suggested().length > 0) {
          <a class="nx-banner info" routerLink="/review">
            <ion-icon name="sparkles"></ion-icon>
            <span style="flex:1"><b>{{ finance.suggested().length }} item{{ finance.suggested().length === 1 ? '' : 's' }}</b> found in your messages need a quick check</span>
            <ion-icon name="chevron-forward"></ion-icon>
          </a>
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
    .lbl { display: inline-flex; gap: 6px; align-items: center; font-weight: 500; opacity: 0.95; }
    .eye { background: none; border: 0; color: #fff; font-size: 22px; padding: 4px; cursor: pointer; }
    .amt { justify-content: flex-start; margin-top: 6px; }
    .big { font-size: 32px; letter-spacing: -0.01em; }
    .chg { display: inline-flex; align-items: center; gap: 2px; color: #3cf0a0; font-weight: 600; font-size: 14px; margin-left: 10px; }
    .chg.neg { color: #ffb3c0; }
    .spark { height: 72px; margin: 8px -18px 0; }
    .est { margin: 0 0 12px; font-size: 11px; opacity: 0.75; position: relative; }
    .stat { display: flex; flex-direction: column; gap: 6px; text-decoration: none; color: inherit; padding: 14px; }
    .stat .nx-amount { font-size: 19px; display: inline-flex; align-items: center; gap: 4px; }
    .nx-banner { text-decoration: none; color: var(--nx-ink); }
    .nx-section-head a { display: inline-flex; align-items: center; gap: 4px; }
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
  readonly hidden = signal(false);
  readonly topAlerts = computed(() => this.dash.alerts().slice(0, 4));
  readonly change = computed(() => this.dash.summary().incomeChangePct);

  ngOnInit(): void {
    void this.load();
  }

  async load(force = false): Promise<void> {
    await Promise.all([this.dash.load(force), this.finance.load(force), this.bills.load(force)]);
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
