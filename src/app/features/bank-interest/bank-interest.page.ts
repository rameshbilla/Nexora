import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { isShareCancel } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { ACCOUNT_TYPE_LABEL, periodReport } from '../../shared/domain/bank-interest';
import { todayIso } from '../../shared/domain/day-math';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinSheetComponent, HBarsComponent } from '../money/shared/fin-ui';
import { csvAmount, financePdf, pdfInr, saveExport } from '../money/shared/finance-export';
import { BankInterestService } from './bank-interest.service';

/** Bank Interest Tracker: every interest-earning account, estimated vs credited interest, bank-wise. */
@Component({
  selector: 'nx-bank-interest',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, HBarsComponent, FinSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content></ion-refresher-content></ion-refresher>
      <nx-back-header title="Bank Interest" fallback="/tabs/home">
        <button class="nx-icon-btn" type="button" (click)="showExport.set(true)" aria-label="Export"><ion-icon name="download-outline"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        @let c = svc.combined();
        <section class="nx-hero hero">
          <span class="lbl">Estimated interest today</span>
          <b class="big">{{ c.today | inr }}</b>
          <div class="grid">
            <div><span>This month (est.)</span><b>{{ c.month | inr }}</b></div>
            <div><span>This year (est.)</span><b>{{ c.year | inr }}</b></div>
            <div><span>Credited this month</span><b>{{ c.creditedThisMonth | inr }}</b></div>
            <div><span>Credited this year</span><b>{{ c.creditedThisYear | inr }}</b></div>
          </div>
          <span class="foot">Balance tracked {{ c.balance | inr }} · Estimates are not what the bank pays; record credited interest from your statement or app.</span>
        </section>

        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state>
        }

        <div class="nx-section-head"><h2>Accounts</h2></div>
        @if (svc.loading()) {
          <nx-skeleton-list [count]="3" />
        } @else {
          <div class="nx-list">
            @for (i of svc.items(); track i.acc.id) {
              <a class="nx-row" [routerLink]="['/bank-interest', i.acc.id]">
                <span [class]="'nx-tile ' + tone(i.acc.account_type)"><ion-icon [name]="i.acc.account_type === 'fd' ? 'lock-closed-outline' : i.acc.account_type === 'rd' ? 'repeat-outline' : 'business-outline'"></ion-icon></span>
                <span class="body">
                  <span class="title">{{ i.acc.nickname || i.acc.institution }}</span>
                  <span class="sub">{{ i.acc.nickname ? i.acc.institution + ' · ' : '' }}{{ typeLabel[i.acc.account_type] }} · {{ i.totals.balance | inr }}</span>
                  <span class="sub">{{ i.totals.todayEstimate | inr }}/day · {{ i.totals.monthEstimate | inr }}/month · credited {{ i.totals.creditedThisMonth | inr }} this month</span>
                </span>
                <span class="trail">{{ i.totals.yearEstimate | inr }}<small>a year (est.)</small></span>
              </a>
            } @empty {
              <nx-empty-state icon="business-outline" title="No accounts yet" text="Add a savings account, FD, RD or a daily-interest account like Slice to see what it earns each day." />
            }
          </div>
        }

        @if (svc.byBank().length > 1) {
          <div class="nx-section-head"><h2>Bank-wise</h2>
            <div class="seg" role="radiogroup" aria-label="Compare by">
              <button type="button" role="radio" [class.on]="compare() === 'year'" [attr.aria-checked]="compare() === 'year'" (click)="compare.set('year')">Yearly interest</button>
              <button type="button" role="radio" [class.on]="compare() === 'balance'" [attr.aria-checked]="compare() === 'balance'" (click)="compare.set('balance')">Balance</button>
            </div>
          </div>
          <section class="nx-card"><nx-hbars [bars]="bankBars()" /></section>
        }
      </main>
      <a slot="fixed" class="fab" routerLink="/bank-interest/new" aria-label="Add account"><ion-icon name="add"></ion-icon></a>

      @if (showExport()) {
        <nx-fin-sheet title="Export interest report" (closed)="showExport.set(false)">
          <p class="hint">Every account with estimated and credited interest, month by month.</p>
          <button class="nx-btn" type="button" (click)="export('pdf')" [disabled]="busy()"><ion-icon name="document-text-outline"></ion-icon> PDF report</button>
          <button class="nx-btn outline" type="button" (click)="export('csv')" [disabled]="busy()"><ion-icon name="grid-outline"></ion-icon> Spreadsheet (CSV, opens in Excel)</button>
        </nx-fin-sheet>
      }
    </ion-content>
  `,
  styles: `
    main { padding-bottom: 96px; }
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .lbl { font-size: 13px; opacity: .85; }
    .big { font: 700 28px var(--nx-font-display); }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .grid div { display: flex; flex-direction: column; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .grid span { font-size: 11.5px; opacity: .85; }
    .grid b { font: 600 14px var(--nx-font-display); }
    .foot { font-size: 11.5px; opacity: .8; margin-top: 6px; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .seg { display: flex; gap: 4px; }
    .seg button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 4px 10px; font: 500 12px var(--nx-font-body); cursor: pointer; }
    .seg button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .trail small { display: block; font: 400 11px var(--nx-font-body); color: var(--nx-muted); }
    .hint { margin: 0; font-size: 13px; color: var(--nx-muted); }
    .fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 28px; box-shadow: var(--nx-shadow-hero); text-decoration: none; }
  `,
})
export class BankInterestPage implements OnInit {
  readonly svc = inject(BankInterestService);
  private readonly toast = inject(ToastService);
  readonly typeLabel = ACCOUNT_TYPE_LABEL;
  readonly compare = signal<'year' | 'balance'>('year');
  readonly busy = signal(false);
  readonly showExport = signal(false);
  readonly bankBars = computed(() =>
    this.svc.byBank().map((b) => ({
      label: b.bank,
      amount: this.compare() === 'year' ? b.year : b.balance,
      color: 'teal' as const,
      note: `${b.accounts} ${b.accounts === 1 ? 'account' : 'accounts'}`,
    })),
  );

  ngOnInit(): void {
    void this.load();
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  load(force = false): Promise<unknown> {
    return this.svc.load(force).catch(() => undefined);
  }

  async refresh(ev: Event): Promise<void> {
    await this.load(true);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  tone(t: string): string {
    return t === 'fd' ? 'violet' : t === 'rd' ? 'amber' : 'teal';
  }

  async export(kind: 'pdf' | 'csv'): Promise<void> {
    this.busy.set(true);
    const name = `Nexora bank interest ${todayIso()}`;
    const items = this.svc.items();
    const label = (i: (typeof items)[number]) => `${i.acc.institution}${i.acc.nickname ? ' - ' + i.acc.nickname : ''}`;
    try {
      const monthly = items.flatMap((i) => periodReport(this.svc.history(i.acc), 'month').map((p) => ({ i, p })));
      if (kind === 'csv') {
        await saveExport('csv', name, [
          ['Account', 'Type', 'Month', 'Estimated interest (INR)', 'Credited interest (INR)', 'Accrued as shown by bank (INR)'],
          ...monthly.map(({ i, p }) => [label(i), ACCOUNT_TYPE_LABEL[i.acc.account_type], p.key, csvAmount(p.estimated), csvAmount(p.credited), csvAmount(p.accrued)]),
        ]);
      } else {
        const c = this.svc.combined();
        const blob = await financePdf('Bank interest report', `As of ${todayIso()}`, [
          {
            title: 'All accounts',
            pairs: [
              ['Balance tracked', pdfInr(c.balance)],
              ['Estimated today', pdfInr(c.today)],
              ['Estimated this month', pdfInr(c.estimatedThisMonth)],
              ['Credited this month', pdfInr(c.creditedThisMonth)],
              ['Estimated this year', pdfInr(c.estimatedThisYear)],
              ['Credited this year', pdfInr(c.creditedThisYear)],
            ],
          },
          {
            title: 'Accounts',
            columns: [
              { label: 'Account', width: 0.34 },
              { label: 'Balance', width: 0.18, align: 'right' },
              { label: 'Per day', width: 0.14, align: 'right' },
              { label: 'Per year (est.)', width: 0.17, align: 'right' },
              { label: 'Credited (yr)', width: 0.17, align: 'right' },
            ],
            rows: items.map((i) => [label(i), pdfInr(i.totals.balance), pdfInr(i.totals.todayEstimate), pdfInr(i.totals.yearEstimate), pdfInr(i.totals.creditedThisYear)]),
          },
          {
            title: 'Monthly',
            columns: [
              { label: 'Account', width: 0.4 },
              { label: 'Month', width: 0.14 },
              { label: 'Estimated', width: 0.23, align: 'right' },
              { label: 'Credited', width: 0.23, align: 'right' },
            ],
            rows: monthly.map(({ i, p }) => [label(i), p.key, pdfInr(p.estimated), pdfInr(p.credited)]),
          },
        ]);
        await saveExport('pdf', name, blob);
      }
      this.showExport.set(false);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not create the export. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
