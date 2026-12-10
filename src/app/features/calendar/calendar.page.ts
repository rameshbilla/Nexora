import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { fromIsoDate, longDate, monthLabel, shortDate, toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { CalendarEvent, CalendarService, soonestFirst } from './calendar.service';

@Component({
  selector: 'nx-calendar',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, ReactiveFormsModule, InrPipe, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <header class="nx-header">
        <h1 class="nx-title longer">Calendar &amp; Reminders</h1>
        <div class="actions">
          <a class="nx-icon-btn" routerLink="/finance/bills" aria-label="Bills"><ion-icon name="receipt-outline"></ion-icon></a>
          <button class="nx-icon-btn" type="button" (click)="adding.set(!adding())" aria-label="Add reminder"><ion-icon name="ellipsis-vertical"></ion-icon></button>
        </div>
      </header>

      <main class="nx-page">
        <section class="nx-card cal" aria-label="Month calendar" data-no-tab-swipe (touchstart)="swipeStart($event)" (touchend)="swipeEnd($event)">
          <div class="mhead">
            <button class="nx-icon-btn" type="button" (click)="go(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
            <h2>{{ label() }}</h2>
            <button class="nx-icon-btn" type="button" (click)="go(1)" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
          </div>
          <div class="grid" role="grid" [class]="'grid ' + slide()">
            @for (d of weekdays; track d) { <span class="wd" role="columnheader">{{ d }}</span> }
            @for (c of svc.grid(); track c.date) {
              <button type="button" class="day" role="gridcell"
                [class.out]="!c.inMonth" [class.today]="c.isToday" [class.sel]="c.date === svc.selected()" [class.ev]="c.hasEvents" [attr.data-st]="svc.dayStatus().get(c.date) ?? null"
                [attr.aria-label]="ariaDay(c.date, c.hasEvents)" [attr.aria-selected]="c.date === svc.selected()"
                (click)="svc.selected.set(c.date)">{{ c.inMonth ? c.day : '' }}</button>
            }
          </div>
          <div class="legend" aria-hidden="true">
            <span><i class="overdue"></i>Overdue</span><span><i class="due"></i>Due today</span><span><i class="upcoming"></i>Upcoming</span><span><i class="paid"></i>Paid</span>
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

        <div class="nx-segment" role="tablist" aria-label="Which reminders">
          <button type="button" role="tab" [class.active]="view() === 'day'" [attr.aria-selected]="view() === 'day'" (click)="view.set('day')">{{ isToday() ? 'Today' : selShort() }}</button>
          <button type="button" role="tab" [class.active]="view() === 'all'" [attr.aria-selected]="view() === 'all'" (click)="view.set('all')">{{ windowLabel() }} ({{ svc.listed().length }})</button>
        </div>
        <div class="nx-section-head">
          <h2>{{ view() === 'all' ? 'Reminders · ' + windowLabel() : isToday() ? "Today's Reminders" : 'Reminders on ' + selLabel() }}</h2>
          @if (svc.hidden().size) {
            <button class="link" type="button" (click)="unhideAll()">Show {{ svc.hidden().size }} hidden</button>
          } @else {
            <a routerLink="/finance/bills">Bills <ion-icon name="arrow-forward"></ion-icon></a>
          }
        </div>
        <div class="paidbar">
          <label class="tg"><input type="checkbox" role="switch" [checked]="svc.hidePaid()" (change)="svc.setHidePaid($any($event.target).checked)" /> Hide paid</label>
          @if (paidInList().length) {
            <button class="link" type="button" (click)="clearPaid()"><ion-icon name="checkmark-done-outline"></ion-icon> Clear {{ paidInList().length }} paid</button>
          }
        </div>
        <div class="nx-list">
          @for (e of list(); track e.id) {
            <div class="itemrow" [class.open]="openId() === e.id">
              <div class="rowline">
                <a class="nx-row" [routerLink]="e.link">
                  <span [class]="'nx-tile ' + e.color"><ion-icon [name]="e.icon"></ion-icon></span>
                  <span class="body"><span class="title">{{ e.title }}</span>
                    <span class="sub">{{ e.subtitle }} · {{ short(e.date) }}</span></span>
                  <span class="trail st">
                    @if (e.amount !== null) { <b>{{ e.amount | inr }}</b> }
                    <span class="nx-pill" [class.ok]="e.status === 'paid'" [class.bad]="e.status === 'overdue'" [class.warn]="e.status === 'due'" [class.info]="e.status === 'upcoming'">{{ statusText(e) }}</span>
                  </span>
                </a>
                <button class="more" type="button" (click)="openId.set(openId() === e.id ? null : e.id)" [attr.aria-expanded]="openId() === e.id" [attr.aria-label]="'Actions for ' + e.title"><ion-icon name="ellipsis-vertical"></ion-icon></button>
              </div>
              @if (openId() === e.id) {
                <div class="acts">
                  @if (e.kind === 'warranty' || e.kind === 'document') {
                    <a [routerLink]="e.link"><ion-icon [name]="e.kind === 'warranty' ? 'shield-half-outline' : 'document-lock-outline'"></ion-icon> {{ e.kind === 'warranty' ? 'Open warranty' : 'Open document' }}</a>
                  } @else if (e.status === 'paid') {
                    <button type="button" (click)="unpay(e)" [disabled]="busy()"><ion-icon name="arrow-undo-outline"></ion-icon> Mark unpaid</button>
                  } @else {
                    <button type="button" class="primary" (click)="pay(e)" [disabled]="busy()"><ion-icon name="checkmark-done-outline"></ion-icon> {{ e.kind === 'reminder' ? 'Mark done' : 'Mark paid' }}</button>
                  }
                  @if (e.kind !== 'reminder' && e.kind !== 'warranty' && e.kind !== 'document') {
                    <a [routerLink]="e.link"><ion-icon name="create-outline"></ion-icon> Open / edit</a>
                  }
                  @if (svc.canStopRepeating(e)) {
                    <button type="button" (click)="stopRepeating(e)" [disabled]="busy()"><ion-icon name="close-circle-outline"></ion-icon> Not recurring</button>
                  }
                  <button type="button" class="danger" (click)="removeOne(e)" [disabled]="busy()"><ion-icon name="trash-outline"></ion-icon> Remove</button>
                </div>
              }
            </div>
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
    .day.ev::after { content: ''; position: absolute; bottom: 5px; left: 50%; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: var(--nx-primary); }
    .day.ev[data-st='overdue']::after { background: var(--nx-danger); }
    .day.ev[data-st='due']::after { background: var(--nx-warning); }
    .day.ev[data-st='paid']::after { background: var(--nx-success); }
    .day.ev[data-st='unknown']::after { background: var(--nx-muted); }
    .legend { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; font-size: 11px; color: var(--nx-muted); margin-top: 8px; }
    .legend span { display: inline-flex; align-items: center; gap: 4px; }
    .legend i { width: 7px; height: 7px; border-radius: 50%; display: inline-block; }
    .legend .overdue { background: var(--nx-danger); } .legend .due { background: var(--nx-warning); } .legend .upcoming { background: var(--nx-primary); } .legend .paid { background: var(--nx-success); }
    .st { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
    .st .nx-pill { padding: 1px 8px; font-size: 10.5px; }
    .grid { touch-action: pan-y; }
    .grid.next { animation: nx-in-r .22s ease-out; }
    .grid.prev { animation: nx-in-l .22s ease-out; }
    @keyframes nx-in-r { from { opacity: .2; transform: translateX(28px); } to { opacity: 1; transform: none; } }
    @keyframes nx-in-l { from { opacity: .2; transform: translateX(-28px); } to { opacity: 1; transform: none; } }
    .day.sel { background: var(--nx-primary); color: var(--nx-primary-contrast); box-shadow: 0 6px 14px rgba(91,63,228,.35); }
    .day.sel::after { background: #fff; }
    .nx-section-head a { display: inline-flex; gap: 4px; align-items: center; }
    .paidbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: -4px 2px 2px; font-size: 13px; }
    .paidbar .tg { display: inline-flex; gap: 8px; align-items: center; color: var(--nx-muted); cursor: pointer; }
    .paidbar .tg input { width: 36px; height: 20px; accent-color: var(--nx-primary); }
    .link { display: inline-flex; gap: 4px; align-items: center; background: none; border: 0; padding: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .itemrow { position: relative; }
    .rowline { position: relative; }
    .rowline .nx-row { padding-right: 44px; }
    .more { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 32px; height: 32px; border-radius: 50%; border: 0; background: none; color: var(--nx-muted); display: grid; place-items: center; font-size: 18px; cursor: pointer; }
    .itemrow.open .more { background: var(--nx-surface-2); color: var(--nx-primary); }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 12px 12px 60px; }
    .acts button, .acts a { display: inline-flex; gap: 5px; align-items: center; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); text-decoration: none; cursor: pointer; }
    .acts .primary { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .acts .danger { color: var(--nx-danger); border-color: var(--nx-danger); }
    .acts button:disabled { opacity: .5; }
  `,
})
export class CalendarPage implements OnInit, OnDestroy {
  readonly svc = inject(CalendarService);
  private readonly toast = inject(ToastService);
  readonly weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  readonly today = toIsoDate(new Date());
  readonly adding = signal(false);
  readonly label = computed(() => monthLabel(this.svc.month()));
  readonly isToday = computed(() => this.svc.selected() === this.today);
  readonly selLabel = computed(() => longDate(this.svc.selected()));
  readonly view = signal<'day' | 'all'>('day');
  readonly openId = signal<string | null>(null);
  readonly busy = signal(false);
  readonly selShort = computed(() => shortDate(this.svc.selected()));
  /**
   * "All": this month and next month (plus anything overdue). Day: that day's items; on today, also everything upcoming and
   * overdue. Always the coming dates first (overdue, today, then the next due dates).
   */
  readonly list = computed(() => {
    if (this.view() === 'all') return soonestFirst(this.svc.listed());
    const sel = this.svc.selectedEvents();
    if (!this.isToday()) return soonestFirst(sel);
    const extra = this.svc.upcomingEvents().filter((e) => !sel.some((s) => s.id === e.id));
    return soonestFirst([...sel, ...extra]).slice(0, 12);
  });
  /** e.g. "Dec – Jan": the months the reminders list covers. */
  readonly windowLabel = computed(() => {
    const w = this.svc.listWindow();
    const m = (iso: string) => fromIsoDate(iso).toLocaleDateString('en-IN', { month: 'short' });
    return `${m(w.from)} – ${m(w.to)}`;
  });
  readonly slide = signal<'' | 'next' | 'prev'>('');
  private touch: { x: number; y: number; t: number } | null = null;

  go(delta: number): void {
    this.slide.set('');
    this.svc.shiftMonth(delta);
    // Restart the slide-in animation on every change.
    requestAnimationFrame(() => this.slide.set(delta > 0 ? 'next' : 'prev'));
  }

  swipeStart(ev: TouchEvent): void {
    const p = ev.touches[0];
    this.touch = p ? { x: p.clientX, y: p.clientY, t: Date.now() } : null;
  }

  /** A clear sideways swipe on the calendar: left → next month, right → previous month. */
  swipeEnd(ev: TouchEvent): void {
    const s = this.touch;
    this.touch = null;
    const p = ev.changedTouches[0];
    if (!s || !p) return;
    const dx = p.clientX - s.x;
    const dy = p.clientY - s.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - s.t > 800) return;
    this.go(dx < 0 ? 1 : -1);
  }

  readonly paidInList = computed(() => this.list().filter((e) => e.status === 'paid'));

  private async act(fn: () => Promise<unknown>, done: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await fn();
      this.openId.set(null);
      await this.toast.show(done, 'success');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  pay(e: CalendarEvent) {
    return this.act(async () => {
      await this.svc.markPaid(e);
      await this.svc.scheduleNotifications().catch(() => 0);
    }, e.kind === 'reminder' ? `${e.title} done` : this.svc.hidePaid() ? `${e.title} marked paid and removed from the list` : `${e.title} marked paid`);
  }

  async unpay(e: CalendarEvent): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const ok = await this.svc.markUnpaid(e);
      this.openId.set(null);
      if (ok) await this.toast.show(`${e.title} marked unpaid`, 'success');
      else await this.toast.show('This payment was recorded on the bill. Open the bill to remove the payment.', 'info');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  stopRepeating(e: CalendarEvent) {
    return this.act(() => this.svc.stopRepeating(e), e.kind === 'subscription' ? `${e.title} switched off` : `${e.title} will not repeat`);
  }

  removeOne(e: CalendarEvent) {
    return this.act(() => this.svc.remove(e), e.kind === 'reminder' ? `${e.title} deleted` : `${e.title} removed from the calendar`);
  }

  unhideAll() {
    return this.act(() => this.svc.unhideAll(), 'Hidden items are shown again');
  }

  async clearPaid(): Promise<void> {
    const n = await this.svc.removePaid(this.paidInList());
    await this.toast.show(`Removed ${n} paid item${n === 1 ? '' : 's'}`, 'success');
  }

  readonly form = inject(NonNullableFormBuilder).group({
    title: ['', [Validators.required, Validators.maxLength(80)]],
    date: [this.today, Validators.required],
    amount: ['', rupeeAmount],
  });

  ngOnInit(): void {
    this.svc.startAuto();
  }

  /** Refresh whenever the tab is shown again, and keep refreshing while it is open. */
  ionViewWillEnter(): void {
    this.svc.startAuto();
  }

  ionViewDidLeave(): void {
    this.svc.stopAuto();
  }

  ngOnDestroy(): void {
    this.svc.stopAuto();
  }

  statusText(e: CalendarEvent) {
    if (e.kind === 'warranty') return e.date < this.today ? 'Expired' : e.date === this.today ? 'Ends today' : 'Cover ends';
    if (e.kind === 'document') return e.date < this.today ? 'Expired' : e.date === this.today ? 'Expires today' : 'Expires';
    switch (e.status) {
      case 'paid':
        return e.paidOn ? `Paid ${shortDate(e.paidOn)}` : e.kind === 'reminder' ? 'Done' : 'Paid';
      case 'overdue':
        return 'Overdue';
      case 'due':
        return 'Due today';
      case 'upcoming':
        return 'Upcoming';
      default:
        return 'Not recorded';
    }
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
