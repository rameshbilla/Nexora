import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { csvBlob, deliverFile, shareText } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { upcomingCsv, upcomingReport, upcomingText } from '../../shared/domain/reports';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { CalendarService } from '../calendar/calendar.service';

const RANGES = [7, 30, 90] as const;

/** Bills, EMIs, premiums, subscriptions, chit instalments and loan dues: overdue and coming up. */
@Component({
  selector: 'nx-upcoming-report',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Upcoming payments" fallback="/reports">
        <button class="nx-icon-btn" type="button" (click)="share()" aria-label="Share list"><ion-icon name="share-social-outline"></ion-icon></button>
        <button class="nx-icon-btn" type="button" (click)="csv()" aria-label="Download CSV"><ion-icon name="download-outline"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        <div class="seg" role="radiogroup" aria-label="Range">
          @for (d of ranges; track d) {
            <button type="button" role="radio" [class.on]="days() === d" [attr.aria-checked]="days() === d" (click)="days.set(d)">Next {{ d }} days</button>
          }
        </div>

        <section class="nx-hero hero" aria-label="Total due">
          <span class="lbl">Due in the next {{ days() }} days</span>
          <b class="big">{{ r().total | inr }}</b>
          <span class="foot">{{ r().count }} item{{ r().count === 1 ? '' : 's' }}@if (r().noAmount) { · {{ r().noAmount }} without an amount }</span>
          @if (r().overdue.length) { <span class="od"><ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon> Overdue {{ r().overdueTotal | inr }} ({{ r().overdue.length }})</span> }
        </section>

        @if (r().overdue.length) {
          <div class="nx-section-head"><h2 class="late">Overdue</h2><span class="nx-muted small">{{ r().overdueTotal | inr }}</span></div>
          <div class="list">
            @for (e of r().overdue; track e.id) {
              <a class="nx-card row" [routerLink]="e.link">
                <span [class]="'nx-tile ' + e.color" aria-hidden="true"><ion-icon [name]="e.icon"></ion-icon></span>
                <span class="t"><b>{{ e.title }}</b><small class="late">Was due {{ e.date | shortDate }}{{ e.subtitle ? ' · ' + e.subtitle : '' }}</small></span>
                @if (e.amount !== null) { <b class="amt nx-out">{{ e.amount | inr }}</b> }
              </a>
            }
          </div>
        }

        @for (w of r().weeks; track w.from) {
          <div class="nx-section-head"><h2>{{ w.label }}</h2><span class="nx-muted small">{{ w.total | inr }}</span></div>
          <div class="list">
            @for (e of w.items; track e.id) {
              <a class="nx-card row" [routerLink]="e.link">
                <span [class]="'nx-tile ' + e.color" aria-hidden="true"><ion-icon [name]="e.icon"></ion-icon></span>
                <span class="t"><b>{{ e.title }}</b><small>{{ when(e.date) }}{{ e.subtitle ? ' · ' + e.subtitle : '' }}</small></span>
                @if (e.amount !== null) { <b class="amt">{{ e.amount | inr }}</b> }
              </a>
            }
          </div>
        } @empty {
          @if (!r().overdue.length && !r().toReceive.length) { <nx-empty-state icon="checkmark-done-outline" title="Nothing due" [text]="'No bills, EMIs or other payments in the next ' + days() + ' days.'" /> }
        }

        @if (r().toReceive.length) {
          <div class="nx-section-head"><h2>To receive</h2><span class="nx-muted small nx-in">{{ r().toReceiveTotal | inr }}</span></div>
          <div class="list" aria-label="Money to receive">
            @for (e of r().toReceive; track e.id) {
              <a class="nx-card row" [routerLink]="e.link">
                <span [class]="'nx-tile ' + e.color" aria-hidden="true"><ion-icon [name]="e.icon"></ion-icon></span>
                <span class="t"><b>{{ e.title }}</b><small [class.late]="e.status === 'overdue'">{{ e.status === 'overdue' ? 'Overdue since ' : '' }}{{ when(e.date) }}{{ e.subtitle ? ' · ' + e.subtitle : '' }}</small></span>
                @if (e.amount !== null) { <b class="amt nx-in">{{ e.amount | inr }}</b> }
              </a>
            }
          </div>
          <p class="nx-muted small">Not counted in the total above.</p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .seg button { padding: 9px 4px; border-radius: 12px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .seg button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .hero .lbl { font-size: 13px; opacity: .85; }
    .hero .big { font: 700 30px var(--nx-font-display); }
    .hero .foot { font-size: 12.5px; opacity: .85; }
    .hero .od { display: inline-flex; align-items: center; gap: 4px; margin-top: 6px; font-size: 13px; font-weight: 600; background: rgba(255,255,255,.18); padding: 4px 10px; border-radius: 999px; align-self: flex-start; }
    .list { display: flex; flex-direction: column; gap: 8px; }
    .row { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; padding: 12px 14px; }
    .t { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .t b { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .t small { font-size: 12px; color: var(--nx-muted); }
    .amt { font-variant-numeric: tabular-nums; font-size: 14px; }
    .late, .t small.late { color: var(--nx-danger); }
    .small { font-size: 12.5px; }
  `,
})
export class UpcomingReportPage implements OnInit {
  private readonly calendar = inject(CalendarService);
  private readonly toast = inject(ToastService);
  readonly ranges = RANGES;
  readonly days = signal<number>(30);
  private readonly today = todayIso();

  /** Overdue items from the last 90 days, then the range. */
  readonly r = computed(() => {
    const from = new Date(`${addDaysIso(this.today, -90)}T00:00:00`);
    const to = new Date(`${addDaysIso(this.today, this.days())}T00:00:00`);
    return upcomingReport(this.calendar.dueEventsBetween(from, to), this.today, this.days());
  });

  ngOnInit(): void {
    void this.calendar.load().catch(() => undefined);
  }

  when(d: string): string {
    if (d === this.today) return 'Today';
    if (d === addDaysIso(this.today, 1)) return 'Tomorrow';
    return new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  async share(): Promise<void> {
    const res = await shareText('Upcoming payments', upcomingText(this.r(), this.days())).catch(() => null);
    if (res === 'copied') await this.toast.show('Copied', 'success');
  }

  async csv(): Promise<void> {
    try {
      await deliverFile(csvBlob(upcomingCsv(this.r())), `upcoming-payments-${this.today}.csv`, 'text/csv');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
