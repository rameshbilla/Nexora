import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { fromIsoDate, longDate, monthLabel, toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { CalendarService } from './calendar.service';

@Component({
  selector: 'nx-calendar',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, ReactiveFormsModule, InrPipe, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <header class="nx-header">
        <h1 class="nx-title">Calendar &amp; Reminders</h1>
        <div class="actions">
          <a class="nx-icon-btn" routerLink="/finance/bills" aria-label="Bills"><ion-icon name="receipt-outline"></ion-icon></a>
          <button class="nx-icon-btn" type="button" (click)="adding.set(!adding())" aria-label="Add reminder"><ion-icon name="ellipsis-vertical"></ion-icon></button>
        </div>
      </header>

      <main class="nx-page">
        <section class="nx-card cal" aria-label="Month calendar">
          <div class="mhead">
            <button class="nx-icon-btn" type="button" (click)="svc.shiftMonth(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
            <h2>{{ label() }}</h2>
            <button class="nx-icon-btn" type="button" (click)="svc.shiftMonth(1)" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
          </div>
          <div class="grid" role="grid">
            @for (d of weekdays; track d) { <span class="wd" role="columnheader">{{ d }}</span> }
            @for (c of svc.grid(); track c.date) {
              <button type="button" class="day" role="gridcell"
                [class.out]="!c.inMonth" [class.today]="c.isToday" [class.sel]="c.date === svc.selected()" [class.ev]="c.hasEvents"
                [attr.aria-label]="ariaDay(c.date, c.hasEvents)" [attr.aria-selected]="c.date === svc.selected()"
                (click)="svc.selected.set(c.date)">{{ c.inMonth ? c.day : '' }}</button>
            }
          </div>
        </section>

        @if (adding()) {
          <form class="nx-card nx-form" [formGroup]="form" (ngSubmit)="addReminder()" novalidate>
            <div class="nx-field"><label for="cr-title">Personal reminder</label><input id="cr-title" formControlName="title" placeholder="e.g. Vehicle PUC renewal" />
              @if (titleErr(); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="cr-date">Date</label><input id="cr-date" type="date" formControlName="date" /></div>
              <div class="nx-field"><label for="cr-amt">Amount (₹, optional)</label><input id="cr-amt" formControlName="amount" inputmode="decimal" /></div>
            </div>
            <button class="nx-btn" type="submit">Add reminder</button>
          </form>
        }

        <div class="nx-section-head">
          <h2>{{ isToday() ? "Today's Reminders" : 'Reminders on ' + selLabel() }}</h2>
          <a routerLink="/finance/bills">See All <ion-icon name="arrow-forward"></ion-icon></a>
        </div>
        <div class="nx-list">
          @for (e of list(); track e.id) {
            <a class="nx-row" [routerLink]="e.link">
              <span [class]="'nx-tile ' + e.color"><ion-icon [name]="e.icon"></ion-icon></span>
              <span class="body"><span class="title">{{ e.title }}</span><span class="sub" [class.nx-due]="e.date === today">{{ e.date === today ? 'Due Today' : e.subtitle + ' · ' + short(e.date) }}</span></span>
              @if (e.amount !== null) { <span class="trail">{{ e.amount | inr }}</span> } @else { <ion-icon name="chevron-forward" class="nx-muted"></ion-icon> }
            </a>
          } @empty {
            <nx-empty-state icon="calendar-clear-outline" title="Nothing due" text="No bills, EMIs or renewals on this day." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .cal { padding: 12px; }
    .mhead { display: flex; align-items: center; justify-content: space-between; }
    .mhead h2 { font-family: var(--nx-font-display); font-size: 17px; margin: 0; }
    .grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; margin-top: 6px; }
    .wd { text-align: center; font-size: 11.5px; font-weight: 600; color: var(--nx-ink); padding: 6px 0; }
    .day { aspect-ratio: 1; max-width: 100%; border: 0; background: none; border-radius: 10px; font: 500 14px var(--nx-font-body); color: var(--nx-ink); position: relative; cursor: pointer; font-variant-numeric: tabular-nums; }
    .day.out { pointer-events: none; }
    .day.out::after { display: none; }
    .day.today { color: var(--nx-primary); font-weight: 700; }
    .day.ev::after { content: ''; position: absolute; bottom: 5px; left: 50%; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: var(--nx-danger); }
    .day.sel { background: var(--nx-primary); color: var(--nx-primary-contrast); box-shadow: 0 6px 14px rgba(91,63,228,.35); }
    .day.sel::after { background: #fff; }
    .nx-section-head a { display: inline-flex; gap: 4px; align-items: center; }
  `,
})
export class CalendarPage implements OnInit {
  readonly svc = inject(CalendarService);
  private readonly toast = inject(ToastService);
  readonly weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  readonly today = toIsoDate(new Date());
  readonly adding = signal(false);
  readonly label = computed(() => monthLabel(this.svc.month()));
  readonly isToday = computed(() => this.svc.selected() === this.today);
  readonly selLabel = computed(() => longDate(this.svc.selected()));
  /** Selected day's events; on today, also show the next few so the list is useful. */
  readonly list = computed(() => {
    const sel = this.svc.selectedEvents();
    if (!this.isToday()) return sel;
    const extra = this.svc.upcomingEvents().filter((e) => !sel.some((s) => s.id === e.id));
    return [...sel, ...extra].slice(0, 6);
  });
  readonly form = inject(NonNullableFormBuilder).group({
    title: ['', [Validators.required, Validators.maxLength(80)]],
    date: [this.today, Validators.required],
    amount: ['', rupeeAmount],
  });

  ngOnInit(): void {
    void this.svc.load();
  }

  short(iso: string) {
    return longDate(iso);
  }

  ariaDay(iso: string, has: boolean) {
    return `${fromIsoDate(iso).toDateString()}${has ? ', has reminders' : ''}`;
  }

  titleErr() {
    return errorText(this.form.controls.title, 'Title');
  }

  async addReminder(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    try {
      await this.svc.addPersonalReminder(v.title.trim(), v.date, parseRupees(v.amount));
      this.form.reset({ title: '', date: this.today, amount: '' });
      this.adding.set(false);
      await this.toast.show('Reminder added', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async refresh(ev: CustomEvent): Promise<void> {
    await this.svc.load(true);
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
