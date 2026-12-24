import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { AppConfigService } from '../../core/config/app-config.service';
import { TileColor } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';

interface ReportLink {
  title: string;
  text: string;
  icon: string;
  color: TileColor;
  link: string;
  query?: Record<string, string>;
}

const GROUPS: ReadonlyArray<{ title: string; items: ReportLink[] }> = [
  {
    title: 'Summaries',
    items: [
      { title: 'Analytics', text: 'Spending by category, 12-month comparison, top expenses', icon: 'pie-chart-outline', color: 'violet', link: '/analytics' },
      { title: 'Today', text: "Today's income and expenses", icon: 'today-outline', color: 'blue', link: '/money/overview', query: { period: 'today' } },
      { title: 'This week', text: 'Income vs expenses, day by day', icon: 'calendar-number-outline', color: 'violet', link: '/money/overview', query: { period: 'week' } },
      { title: 'Monthly report', text: 'Where the money went, by category and payee · PDF / CSV', icon: 'document-text-outline', color: 'orange', link: '/finance/report' },
      { title: 'This year', text: 'Income, expenses and savings by month', icon: 'stats-chart-outline', color: 'teal', link: '/money/overview', query: { period: 'year' } },
    ],
  },
  {
    title: 'Money',
    items: [
      { title: 'Budgets', text: 'Limit vs spent by category, month by month · CSV', icon: 'pie-chart-outline', color: 'amber', link: '/reports/budgets' },
      { title: 'Upcoming payments', text: 'Bills, EMIs, premiums, chits and loans due · CSV', icon: 'alarm-outline', color: 'red', link: '/reports/upcoming' },
      { title: 'All transactions', text: 'Search, filter and export your daily money', icon: 'wallet-outline', color: 'blue', link: '/money' },
      { title: 'Lending & borrowing', text: 'Principal, interest, repayments, outstanding · CSV', icon: 'cash-outline', color: 'green', link: '/lending' },
      { title: 'Chit funds', text: 'Instalments paid and pending, per chit · CSV', icon: 'people-outline', color: 'violet', link: '/chits' },
      { title: 'Bank interest', text: 'Estimated vs credited interest · CSV', icon: 'business-outline', color: 'teal', link: '/bank-interest' },
      { title: 'Net worth', text: 'What you own minus what you owe', icon: 'trending-up-outline', color: 'green', link: '/finance/net-worth' },
    ],
  },
  {
    title: 'Tasks',
    items: [{ title: 'Task report', text: 'Done, on time vs late, by day and category · CSV', icon: 'checkbox-outline', color: 'green', link: '/reports/tasks' }],
  },
];

/** Every report in one place. Reports for switched-off features are hidden. */
@Component({
  selector: 'nx-reports',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Reports" fallback="/tabs/home" />
      <main class="nx-page">
        <p class="nx-muted intro">All figures come from what you recorded and what Nexora read from your bank messages. Nothing is predicted.</p>
        @for (g of groups(); track g.title) {
          <div class="nx-section-head"><h2>{{ g.title }}</h2></div>
          <div class="list" [attr.aria-label]="g.title + ' reports'">
            @for (r of g.items; track r.title) {
              <a class="nx-card row" [routerLink]="r.link" [queryParams]="r.query ?? {}">
                <span [class]="'nx-tile ' + r.color" aria-hidden="true"><ion-icon [name]="r.icon"></ion-icon></span>
                <span class="t"><b>{{ r.title }}</b><small>{{ r.text }}</small></span>
                <ion-icon name="chevron-forward" class="chev" aria-hidden="true"></ion-icon>
              </a>
            }
          </div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .intro { font-size: 12.5px; margin: 0; }
    .list { display: flex; flex-direction: column; gap: 8px; }
    .row { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; padding: 12px 14px; }
    .t { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .t b { font-size: 14.5px; }
    .t small { font-size: 12px; color: var(--nx-muted); }
    .chev { color: var(--nx-muted); }
  `,
})
export class ReportsPage {
  private readonly config = inject(AppConfigService);
  readonly groups = computed(() =>
    GROUPS.map((g) => ({ ...g, items: g.items.filter((r) => this.config.isAvailable(r.link)) })).filter((g) => g.items.length),
  );
}
