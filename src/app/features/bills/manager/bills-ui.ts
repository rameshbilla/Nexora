import { ChangeDetectionStrategy, Component, computed, Directive, inject, input, model, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon, IonRouterOutlet, NavController } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { BillView } from '../../../shared/domain/bill-status';
import { billTitle, isOverdue, monthOf, pendingOf, shiftMonth } from '../../../shared/domain/bills-manager';
import { relativeDue } from '../../../shared/domain/dates';
import { todayIso } from '../../../shared/domain/day-math';
import { InrPipe, ShortDatePipe } from '../../../shared/ui/pipes';
import { goBack } from '../../../shared/ui/go-back';
import { FinSheetComponent } from '../../money/shared/fin-ui';
import { RECEIPT_MAX_MB, RECEIPT_TYPES, receiptError } from '../../money/shared/finance-files.service';
import { BillsManagerService } from './bills-manager.service';

/** What every Bills Manager screen needs: the service, and one action at a time with its message. */
@Directive()
export abstract class BillsScreen {
  readonly svc = inject(BillsManagerService);
  protected readonly toast = inject(ToastService);
  protected readonly nav = inject(NavController);
  private readonly outlet = inject(IonRouterOutlet, { optional: true });
  readonly today = todayIso();
  readonly busy = signal(false);
  /** False until the data has been read, so "not found" is never shown too early. */
  readonly ready = signal(false);

  protected async open(force = false): Promise<void> {
    await this.svc.open(force).catch(() => undefined);
    this.ready.set(true);
  }
  async refresh(ev: Event): Promise<void> {
    await this.open(true);
    await (ev.target as unknown as { complete(): Promise<void> }).complete();
  }
  protected async act(fn: () => Promise<unknown>, done?: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await fn();
      if (done) void this.toast.show(done, 'success');
      return true;
    } catch (e) {
      await this.toast.error(e);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
  protected back(fallback = '/bills'): Promise<void> {
    return goBack(this.outlet, this.nav, fallback);
  }
}

/** Green paid, orange pending, red overdue, grey cancelled. */
export function billPill(v: BillView): { label: string; cls: 'ok' | 'warn' | 'bad' | 'off' } {
  if (v.status === 'paid') return { label: 'Paid', cls: 'ok' };
  if (v.status === 'cancelled') return { label: 'Cancelled', cls: 'off' };
  if (isOverdue(v)) return { label: 'Overdue', cls: 'bad' };
  return { label: v.status === 'partially_paid' ? 'Partly paid' : 'Pending', cls: 'warn' };
}

@Component({
  selector: 'nx-bill-row',
  imports: [IonIcon, RouterLink, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    <a class="nx-row" [routerLink]="['/bills', v.bill.id]">
      <span [class]="'nx-tile ' + (cat()?.color ?? 'orange')" aria-hidden="true"><ion-icon [name]="cat()?.icon ?? 'receipt-outline'"></ion-icon></span>
      <span class="body">
        <span class="title">{{ title() }}</span>
        <span class="sub cut">{{ cat()?.name }}</span>
        <span class="sub" [class.late]="pill().cls === 'bad'">{{ v.status === 'paid' || v.status === 'cancelled' ? 'Due ' + (v.bill.due_date | shortDate) : due() }}</span>
      </span>
      <span class="trail">
        <span>{{ v.bill.amount_estimated ? '~' : '' }}{{ v.bill.expected_amount | inr }}</span>
        @if (v.status === 'partially_paid') { <small>{{ left() | inr }} left</small> }
        <span [class]="'nx-pill ' + pill().cls">{{ pill().label }}</span>
      </span>
    </a>
  `,
  styles: `
    :host { display: block; }
    .trail { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
    .trail small { font: 500 11.5px var(--nx-font-body); color: var(--nx-muted); }
    .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .late { color: var(--nx-danger); }
    .off { background: var(--nx-surface-2); color: var(--nx-muted); }
  `,
})
export class BillRowComponent {
  private readonly svc = inject(BillsManagerService);
  readonly view = input.required<BillView>();
  readonly cat = computed(() => this.svc.category(this.view().bill));
  readonly title = computed(() => billTitle(this.view().bill));
  readonly pill = computed(() => billPill(this.view()));
  readonly left = computed(() => pendingOf(this.view()));
  readonly due = computed(() => relativeDue(this.view().bill.due_date));
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Month and year, with arrows for the one before and after. Value is "2027-01". */
@Component({
  selector: 'nx-month-pick',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="nx-icon-btn" (click)="move(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
    <select aria-label="Month" (change)="set(year(), +$any($event.target).value)">
      @for (m of months; track m) { <option [value]="$index + 1" [selected]="$index + 1 === month()">{{ m }}</option> }
    </select>
    <select aria-label="Year" (change)="set(+$any($event.target).value, month())">
      @for (y of years(); track y) { <option [value]="y" [selected]="y === year()">{{ y }}</option> }
    </select>
    <button type="button" class="nx-icon-btn" (click)="move(1)" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
  `,
  styles: `
    :host { display: flex; align-items: center; justify-content: center; gap: 6px; }
    select { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 12px; padding: 9px 10px; font: 600 14px var(--nx-font-body); min-width: 0; }
  `,
})
export class MonthPickComponent {
  readonly value = model.required<string>();
  readonly months = MONTHS;
  readonly year = computed(() => Number(this.value().slice(0, 4)));
  readonly month = computed(() => Number(this.value().slice(5, 7)));
  readonly years = computed(() => {
    const now = Number(monthOf(todayIso()).slice(0, 4));
    const from = Math.min(now - 5, this.year());
    return Array.from({ length: Math.max(now + 2, this.year()) - from + 1 }, (_, i) => from + i);
  });
  move(n: number): void {
    this.value.set(shiftMonth(this.value(), n));
  }
  set(y: number, m: number): void {
    this.value.set(`${y}-${String(m).padStart(2, '0')}`);
  }
}

/** "Are you sure?" as a bottom sheet. */
@Component({
  selector: 'nx-bill-confirm',
  imports: [FinSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nx-fin-sheet [title]="title()" (closed)="closed.emit()">
      <p class="t" data-no-count>{{ text() }}</p>
      <div class="nx-grid-2">
        <button class="nx-btn outline" type="button" (click)="closed.emit()">{{ cancel() }}</button>
        <button class="nx-btn danger yes" type="button" (click)="confirmed.emit()" [disabled]="busy()">{{ busy() ? 'Please wait…' : action() }}</button>
      </div>
    </nx-fin-sheet>
  `,
  styles: `.t { margin: 0; font-size: 14px; line-height: 1.5; } .yes { height: 44px; font-size: 15px; }`,
})
export class BillConfirmComponent {
  readonly title = input.required<string>();
  readonly text = input.required<string>();
  readonly action = input('Delete');
  readonly cancel = input('Cancel');
  readonly busy = input(false);
  readonly confirmed = output<void>();
  readonly closed = output<void>();
}

/** Files chosen before the record exists; they are uploaded right after it is saved. */
@Component({
  selector: 'nx-file-pick',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="add"><ion-icon name="attach-outline"></ion-icon> {{ label() }}
      <input type="file" hidden multiple [attr.accept]="accept" (change)="pick($event)" /></label>
    <span class="hint">PDF, JPG or PNG, up to {{ max }} MB each. Stored privately.</span>
    @for (f of files(); track $index) {
      <span class="f"><ion-icon [name]="f.type === 'application/pdf' ? 'document-text-outline' : 'image-outline'"></ion-icon><span class="n">{{ f.name }}</span>
        <button type="button" (click)="drop($index)" [attr.aria-label]="'Remove ' + f.name"><ion-icon name="close"></ion-icon></button></span>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 6px; }
    .add { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 12px; border: 1.5px dashed var(--nx-line); border-radius: 14px; color: var(--nx-primary); font: 600 14px var(--nx-font-body); cursor: pointer; }
    .hint { font-size: 12px; color: var(--nx-muted); }
    .f { display: flex; align-items: center; gap: 8px; font-size: 13.5px; }
    .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .f button { width: 34px; height: 34px; border: 0; background: none; color: var(--nx-muted); font-size: 18px; cursor: pointer; }
  `,
})
export class FilePickComponent {
  private readonly toast = inject(ToastService);
  readonly label = input('Attach bill (photo or PDF)');
  readonly files = model<File[]>([]);
  readonly accept = RECEIPT_TYPES.join(',');
  readonly max = RECEIPT_MAX_MB;

  async pick(ev: Event): Promise<void> {
    const el = ev.target as HTMLInputElement;
    const picked = Array.from(el.files ?? []);
    el.value = '';
    const bad = picked.map(receiptError).find(Boolean);
    this.files.update((l) => [...l, ...picked.filter((f) => !receiptError(f) && !l.some((x) => x.name === f.name && x.size === f.size))]);
    if (bad) await this.toast.show(bad, 'error');
  }
  drop(i: number): void {
    this.files.update((l) => l.filter((_, k) => k !== i));
  }
}
