import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { entryAmount, monthEnd, monthOf, monthStart, parseQty, pendingOf } from '../../../shared/domain/bills-manager';
import { formatInr, parseRupees } from '../../../shared/domain/money';
import { minIso, todayIso } from '../../../shared/domain/day-math';
import { BillDailyEntry } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../../shared/ui/pipes';
import { FinSheetComponent, rupeesText } from '../../money/shared/fin-ui';
import { BillConfirmComponent, billPill, BillsScreen, MonthPickComponent } from './bills-ui';

/** Daily entries of milk, newspaper and the like, with the month's total. */
@Component({
  selector: 'nx-daily-item',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, ReactiveFormsModule, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, FinSheetComponent, BillConfirmComponent, MonthPickComponent, InrPipe, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header [title]="tpl()?.name ?? 'Daily item'" fallback="/bills">
        @if (tpl()) { <a class="nx-icon-btn" [routerLink]="['/bills/recurring', id(), 'edit']" aria-label="Edit daily item"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (tpl(); as t) {
          <nx-month-pick [(value)]="ym" />
          <section class="nx-hero">
            <span>{{ month()?.days ?? 0 }} {{ month()?.days === 1 ? 'day' : 'days' }} · {{ month()?.quantity ?? 0 }} {{ t.unit }}</span>
            <b class="nx-amount big">{{ month()?.amount ?? 0 | inr }}</b>
            @if (bill(); as b) { <span class="small">{{ pill() }} · paid {{ b.paidAmount | inr }} · pending {{ pending() | inr }}</span> }
          </section>
          @if (bill(); as b) {
            <div class="nx-grid-2">
              <a class="nx-btn outline" [routerLink]="['/bills', b.bill.id]">Open bill</a>
              @if (pending()) { <a class="nx-btn pay" [routerLink]="['/bills', b.bill.id, 'pay']">Pay month</a> }
            </div>
          }
          <button class="nx-btn" type="button" (click)="start(null)"><ion-icon name="add"></ion-icon> Add a day</button>
          <div class="nx-list">
            @for (e of entries(); track e.id) {
              <div class="nx-row">
                <button class="body plain" type="button" (click)="start(e)" [attr.aria-label]="'Edit entry'"><span class="title">{{ e.entry_date | longDate }}</span><span class="sub">{{ e.quantity }} {{ t.unit }} × {{ e.unit_price | inr }}{{ e.vendor ? ' · ' + e.vendor : '' }}</span>@if (e.notes) { <span class="sub">{{ e.notes }}</span> }</button>
                <span class="trail">{{ e.amount | inr }}<br />
                  @if (svc.entryPaid(e)) { <span class="nx-pill ok">Paid</span> } @else if (bill()) { <a class="link" [routerLink]="['/bills', bill()!.bill.id, 'pay']" [queryParams]="{ entry: e.id }">Pay day</a> }</span>
              </div>
            } @empty { <nx-empty-state icon="basket-outline" title="No entries this month" text="Add the days you received it. The month's total is worked out for you." /> }
          </div>
          @if (months().length > 1) {
            <div class="nx-section-head"><h2>Monthly summary</h2></div>
            <section class="nx-card"><dl class="nx-kv">@for (m of months(); track m.ym) { <dt>{{ m.ym.slice(5) }}/{{ m.ym.slice(0, 4) }} · {{ m.days }} days · {{ m.quantity }} {{ t.unit }}</dt><dd>{{ m.amount | inr }}</dd> }</dl></section>
          }
        } @else if (!ready()) { <nx-skeleton-list /> } @else { <nx-empty-state icon="basket-outline" title="Not found" text="It may have been deleted." /> }
      </main>

      @if (sheet(); as s) {
        <nx-fin-sheet [title]="s.entry ? 'Edit day' : 'Add a day'" (closed)="sheet.set(null)">
          <form class="nx-form" data-no-count [formGroup]="form" (ngSubmit)="save()" novalidate>
            <div class="nx-field"><label for="di-date">Date</label><input id="di-date" type="date" formControlName="date" [max]="today" /></div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="di-qty">Quantity ({{ tpl()!.unit || 'units' }})</label><input id="di-qty" formControlName="qty" inputmode="decimal" /></div>
              <div class="nx-field"><label for="di-price">Price each (₹)</label><input id="di-price" formControlName="price" inputmode="decimal" /></div>
            </div>
            <p><b>Total {{ total() }}</b></p>
            <div class="nx-field"><label for="di-vendor">Vendor (optional)</label><input id="di-vendor" formControlName="vendor" maxlength="80" /></div>
            <div class="nx-field"><label for="di-notes">Notes (optional)</label><input id="di-notes" formControlName="notes" maxlength="200" /></div>
            @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
            @if (s.entry) { <button class="nx-btn danger" type="button" (click)="deleting.set(s.entry); sheet.set(null)">Delete this day</button> }
          </form>
        </nx-fin-sheet>
      }
      @if (deleting(); as e) { <nx-bill-confirm title="Delete this day?" text="The month's total is worked out again without it." [busy]="busy()" (confirmed)="remove(e)" (closed)="deleting.set(null)" /> }
    </ion-content>
  `,
  styles: `
    .big { display: block; font-size: 30px; }
    .pay { height: 44px; font-size: 15px; }
    .plain { background: none; border: 0; padding: 0; text-align: left; color: inherit; font: inherit; cursor: pointer; }
    .trail { line-height: 1.7; }
  `,
})
export class DailyItemPage extends BillsScreen implements OnInit {
  readonly id = input.required<string>();
  readonly ym = signal(monthOf(todayIso()));
  readonly sheet = signal<{ entry: BillDailyEntry | null } | null>(null);
  readonly deleting = signal<BillDailyEntry | null>(null);
  readonly error = signal<string | null>(null);
  readonly form = inject(NonNullableFormBuilder).group({ date: this.today, qty: '', price: '', vendor: '', notes: '' });
  private readonly v = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly tpl = computed(() => this.svc.template(this.id()));
  readonly entries = computed(() => this.svc.entriesOf(this.id(), this.ym()));
  readonly months = computed(() => this.svc.monthsOf(this.id()));
  readonly month = computed(() => this.months().find((m) => m.ym === this.ym()));
  readonly bill = computed(() => this.svc.monthBill(this.id(), this.ym()));
  readonly pending = computed(() => (this.bill() ? pendingOf(this.bill()!) : 0));
  readonly pill = computed(() => billPill(this.bill()!).label);
  readonly total = computed(() => {
    const q = parseQty(this.v().qty);
    const p = parseRupees(this.v().price);
    return q && p ? formatInr(entryAmount(q, p)) : '–';
  });

  ngOnInit(): void {
    void this.open();
  }
  start(e: BillDailyEntry | null): void {
    const t = this.tpl()!;
    this.error.set(null);
    const day = this.ym() === monthOf(this.today) ? this.today : minIso(this.today, this.ym() < monthOf(this.today) ? monthEnd(this.ym()) : monthStart(this.ym()));
    this.form.reset({ date: e?.entry_date ?? day, qty: String(e?.quantity ?? t.default_qty ?? ''), price: rupeesText(e?.unit_price ?? t.unit_price), vendor: e?.vendor ?? (t.provider === t.name ? '' : t.provider), notes: e?.notes ?? '' });
    this.sheet.set({ entry: e });
  }
  async save(): Promise<void> {
    const t = this.tpl()!;
    const f = this.form.getRawValue();
    const quantity = parseQty(f.qty);
    const unitPrice = parseRupees(f.price);
    const e = this.sheet()!.entry;
    this.error.set(!f.date || f.date > this.today ? 'Choose today or an earlier date.' : !quantity ? 'Enter a quantity, like 1 or 0.5.' : !unitPrice ? 'Enter the price.' : null);
    if (this.error() || !quantity || !unitPrice) return;
    const row = { date: f.date, quantity, unitPrice, vendor: f.vendor, notes: f.notes };
    if (await this.act(() => (e ? this.svc.updateEntry(t, e, row) : this.svc.addEntry(t, row)), 'Saved')) {
      this.ym.set(monthOf(f.date));
      this.sheet.set(null);
    }
  }
  async remove(e: BillDailyEntry): Promise<void> {
    await this.act(() => this.svc.removeEntry(this.tpl()!, e), 'Day deleted');
    this.deleting.set(null);
  }
}
