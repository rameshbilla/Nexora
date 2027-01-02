import { ChangeDetectionStrategy, Component, computed, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { billTotals, monthEnd, monthOf, monthStart } from '../../../shared/domain/bills-manager';
import { addDaysIso, todayIso } from '../../../shared/domain/day-math';
import { fromIsoDate } from '../../../shared/domain/dates';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { InrPipe, LongDatePipe } from '../../../shared/ui/pipes';
import { billPill, BillRowComponent, BillsScreen, MonthPickComponent } from './bills-ui';

/** Bill due dates only. The app's Calendar tab shows the same bills among everything else. */
@Component({
  selector: 'nx-bills-calendar',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, BillRowComponent, MonthPickComponent, InrPipe, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <nx-back-header title="Bill calendar" fallback="/bills"><a class="nx-icon-btn" routerLink="/bills/new" aria-label="Add bill"><ion-icon name="add"></ion-icon></a></nx-back-header>
      <main class="nx-page">
        <nx-month-pick [value]="ym()" (valueChange)="go($event)" />
        <section class="nx-card">
          <div class="grid" aria-hidden="true">@for (d of ['S', 'M', 'T', 'W', 'T', 'F', 'S']; track $index) { <span class="wd">{{ d }}</span> }</div>
          <div class="grid">
            @for (b of lead(); track $index) { <span></span> }
            @for (d of days(); track d.date) {
              <button type="button" [class.today]="d.date === today" [class.sel]="d.date === day()" [attr.aria-pressed]="d.date === day()" [attr.aria-label]="(d.date | longDate) + (d.pills.length ? ', ' + d.pills.length + ' due' : '')" (click)="day.set(d.date === day() ? null : d.date)">
                {{ +d.date.slice(8) }}<span class="dots">@for (p of d.pills.slice(0, 3); track $index) { <i [class]="p"></i> }</span>
              </button>
            }
          </div>
          <div class="key small nx-muted"><span><i class="ok"></i>Paid</span><span><i class="warn"></i>Pending</span><span><i class="bad"></i>Overdue</span></div>
        </section>
        <div class="nx-section-head"><h2>@if (day(); as d) { {{ d | longDate }} } @else { All this month }</h2><span class="nx-muted small">{{ total() | inr }}</span></div>
        <div class="nx-list">@for (v of list(); track v.bill.id) { <nx-bill-row [view]="v" /> } @empty { <p class="nx-muted small center">No bills due{{ day() ? ' on this day' : ' this month' }}.</p> }</div>
      </main>
    </ion-content>
  `,
  styles: `
    .grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; text-align: center; }
    .wd { font-size: 12px; color: var(--nx-muted); padding-bottom: 6px; }
    .grid button { height: 46px; border: 1.5px solid transparent; border-radius: 12px; background: none; color: var(--nx-ink); font: 500 14px var(--nx-font-body); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 0; cursor: pointer; }
    .grid .today { background: var(--nx-primary-soft); color: var(--nx-primary); font-weight: 700; }
    .grid .sel { border-color: var(--nx-primary); }
    .dots { display: flex; gap: 2px; height: 6px; }
    i { width: 6px; height: 6px; border-radius: 50%; display: inline-block; background: var(--nx-muted); }
    i.ok { background: var(--nx-success); } i.warn { background: var(--nx-warning); } i.bad { background: var(--nx-danger); }
    .key { display: flex; justify-content: center; gap: 16px; margin-top: 10px; }
    .key i { margin-right: 5px; }
  `,
})
export class BillsCalendarPage extends BillsScreen implements OnInit {
  readonly ym = signal(monthOf(todayIso()));
  readonly day = signal<string | null>(null);
  private readonly bills = computed(() => this.svc.month(this.ym()));
  readonly lead = computed(() => Array.from({ length: fromIsoDate(monthStart(this.ym())).getDay() }));
  readonly days = computed(() => {
    const out: { date: string; pills: string[] }[] = [];
    for (let d = monthStart(this.ym()); d <= monthEnd(this.ym()); d = addDaysIso(d, 1)) out.push({ date: d, pills: this.bills().filter((v) => v.bill.due_date === d).map((v) => billPill(v).cls) });
    return out;
  });
  readonly list = computed(() => this.bills().filter((v) => !this.day() || v.bill.due_date === this.day()));
  readonly total = computed(() => billTotals(this.list()).total);

  ngOnInit(): void {
    void this.open();
  }
  go(ym: string): void {
    this.ym.set(ym);
    this.day.set(null);
  }
}
