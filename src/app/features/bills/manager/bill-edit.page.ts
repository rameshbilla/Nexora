import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { BILL_PAY_METHODS, createUntil, cyclesBetween, DEFAULT_REMIND_DAYS, entryAmount, FREQUENCIES, parseQty, REMINDER_CHOICES } from '../../../shared/domain/bills-manager';
import { addDaysIso } from '../../../shared/domain/day-math';
import { formatInr, parseRupees } from '../../../shared/domain/money';
import { refLast4 } from '../../../shared/domain/utility-bill';
import { BillFrequency, BillPayMethod, BillTemplate, IsoDate } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { rupeesText } from '../../money/shared/fin-ui';
import { FinanceFilesComponent } from '../../money/shared/finance-files.component';
import { FinanceFilesService } from '../../money/shared/finance-files.service';
import { PROVIDERS, REF_LABEL } from '../bill-providers';
import { ConsumerNumbersService } from '../consumer-numbers.service';
import { BillsScreen, FilePickComponent } from './bills-ui';

type Mode = 'new' | 'bill' | 'template';

/** Add a bill (one-time, repeating or daily), edit one bill, or edit what repeats. */
@Component({
  selector: 'nx-bill-edit',
  imports: [IonContent, IonIcon, ReactiveFormsModule, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, FinanceFilesComponent, FilePickComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <nx-back-header [title]="heading()" [fallback]="fallback()" />
      <main class="nx-page">
        @if (!ready()) {
          <nx-skeleton-list [count]="5" />
        } @else if (missing()) {
          <nx-empty-state icon="receipt-outline" title="Not found" text="It may have been deleted." />
        } @else {
          @if (mode() === 'bill' && bill()?.template_id) {
            <div class="nx-banner info"><ion-icon name="repeat-outline"></ion-icon><span>Only this bill changes. <a class="link" [routerLink]="['/bills/recurring', bill()!.template_id, 'edit']" replaceUrl>Edit future bills</a></span></div>
          }
          @if (mode() === 'template') {
            <div class="nx-banner info"><ion-icon name="information-circle-outline"></ion-icon><span>Changes apply to new bills. Bills already created stay as they are.</span></div>
          }
          <form class="nx-form" data-no-count [formGroup]="form" (ngSubmit)="save()" novalidate>
            <div class="nx-field"><label for="be-cat">Category</label>
              <select id="be-cat" formControlName="categoryId" (change)="categoryPicked()">
                @for (c of cats(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }
              </select>
              <a class="link" routerLink="/bills/categories">Manage categories</a></div>
            <div class="nx-field"><label for="be-name">Bill name</label><input id="be-name" formControlName="name" maxlength="80" placeholder="e.g. Home electricity" />
              @if (errs()['name']; as m) { <span class="err">{{ m }}</span> }</div>

            @if (mode() !== 'bill') {
              <div class="nx-field"><label for="be-freq">Repeats</label>
                <select id="be-freq" formControlName="frequency" (change)="frequencyPicked()">
                  @for (f of freqs(); track f.key) { <option [value]="f.key">{{ f.label }}</option> }
                </select></div>
              @if (v().frequency === 'custom') {
                <div class="nx-grid-2">
                  <div class="nx-field"><label for="be-every">Every</label><input id="be-every" formControlName="intervalCount" inputmode="numeric" maxlength="3" />
                    @if (errs()['interval']; as m) { <span class="err">{{ m }}</span> }</div>
                  <div class="nx-field"><label for="be-unit">Period</label>
                    <select id="be-unit" formControlName="intervalUnit"><option value="day">Days</option><option value="week">Weeks</option><option value="month">Months</option></select></div>
                </div>
              }
            }

            @if (daily()) {
              <div class="nx-grid-2">
                <div class="nx-field"><label for="be-qty">Usual quantity</label><input id="be-qty" formControlName="qty" inputmode="decimal" placeholder="1" />
                  @if (errs()['qty']; as m) { <span class="err">{{ m }}</span> }</div>
                <div class="nx-field"><label for="be-u">Unit</label><input id="be-u" formControlName="unit" maxlength="20" placeholder="litre" /></div>
              </div>
              <div class="nx-field"><label for="be-price">Price per {{ v().unit || 'unit' }} (₹)</label><input id="be-price" formControlName="price" inputmode="decimal" />
                @if (errs()['price']; as m) { <span class="err">{{ m }}</span> }
                @if (dayTotal(); as d) { <span class="hint">{{ d }} a day</span> }</div>
              <label class="check"><input type="checkbox" formControlName="autoEntries" /> Add this quantity every day by itself (edit or delete any day)</label>
              <div class="nx-grid-2">
                <div class="nx-field"><label for="be-start">Starts on</label><input id="be-start" type="date" formControlName="billingDate" />
                  @if (errs()['billingDate']; as m) { <span class="err">{{ m }}</span> }</div>
                <div class="nx-field"><label for="be-after">Pay within (days after month end)</label><input id="be-after" formControlName="dueAfter" inputmode="numeric" maxlength="2" />
                  @if (errs()['dueAfter']; as m) { <span class="err">{{ m }}</span> }</div>
              </div>
              <p class="hint">Each day is saved on its own, and the days of a month add up to one bill.</p>
            } @else {
              @if (repeating()) {
                <div class="nx-field"><label>Amount type</label>
                  <div class="nx-chips" role="radiogroup" aria-label="Amount type">
                    <button type="button" role="radio" [attr.aria-checked]="v().amountType === 'fixed'" [class.on]="v().amountType === 'fixed'" (click)="form.controls.amountType.setValue('fixed')">Same every time</button>
                    <button type="button" role="radio" [attr.aria-checked]="v().amountType === 'variable'" [class.on]="v().amountType === 'variable'" (click)="form.controls.amountType.setValue('variable')">Changes each time</button>
                  </div>
                  @if (v().amountType === 'variable') { <span class="hint">New bills start with the last amount as an estimate. You enter the real amount when the bill arrives.</span> }</div>
              }
              <div class="nx-field"><label for="be-amt">{{ mode() === 'template' && v().amountType === 'variable' ? 'Usual amount (₹)' : 'Bill amount (₹)' }}</label><input id="be-amt" formControlName="amount" inputmode="decimal" placeholder="0" [readOnly]="dailyBill()" />
                @if (errs()['amount']; as m) { <span class="err">{{ m }}</span> }
                @if (dailyBill()) { <span class="hint">Adds up from the daily entries.</span> }</div>
              <div class="nx-grid-2">
                <div class="nx-field"><label for="be-bill">{{ mode() === 'template' ? 'First billing date' : 'Billing date' }}</label><input id="be-bill" type="date" formControlName="billingDate" [readOnly]="dailyBill()" />
                  @if (errs()['billingDate']; as m) { <span class="err">{{ m }}</span> }</div>
                <div class="nx-field"><label for="be-due">{{ mode() === 'template' ? 'First due date' : 'Due date' }}</label><input id="be-due" type="date" formControlName="dueDate" />
                  @if (errs()['dueDate']; as m) { <span class="err">{{ m }}</span> }</div>
              </div>
              @if (mode() === 'new' && backlog() > 0) {
                <div class="nx-banner warn"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ backlog() }} more {{ backlog() === 1 ? 'bill' : 'bills' }} since this date will also be added as unpaid. Choose the latest billing date if the older ones are already paid.</span></div>
              }
            }
            @if (repeating() || daily()) {
              <div class="nx-field"><label for="be-end">Ends on (optional)</label><input id="be-end" type="date" formControlName="endDate" />
                @if (errs()['endDate']; as m) { <span class="err">{{ m }}</span> }</div>
            }

            <div class="nx-field"><label for="be-prov">{{ daily() ? 'Vendor' : 'Provider' }} (optional)</label><input id="be-prov" formControlName="provider" maxlength="80" list="be-prov-list" autocomplete="off" [placeholder]="daily() ? 'e.g. Milk shop' : 'e.g. TSSPDCL, JioFiber'" />
              <datalist id="be-prov-list">@for (p of suggestions(); track p) { <option [value]="p"></option> }</datalist></div>
            @if (!daily()) {
              <div class="nx-field"><label for="be-ref">{{ refLabel() }} (optional)</label><input id="be-ref" formControlName="ref" maxlength="30" autocapitalize="characters" autocomplete="off" placeholder="As printed on your bill" />
                @if (errs()['ref']; as m) { <span class="err">{{ m }}</span> }
                <span class="hint">The full number stays on this phone. Nexora uses it to read your biller's SMS for new bill amounts.</span></div>
            }
            <div class="nx-field"><label for="be-pay">Usual payment method</label>
              <select id="be-pay" formControlName="method"><option value="">Not set</option>
                @for (m of methods; track m.key) { <option [value]="m.key">{{ m.label }}</option> }</select></div>
            @if (!daily()) { <label class="check"><input type="checkbox" formControlName="autopay" /> Paid by autopay (you still record the payment)</label> }

            <div class="nx-card stack">
              <label class="check"><input type="checkbox" formControlName="remindOn" /> <b>Remind me</b></label>
              @if (v().remindOn) {
                <div class="nx-chips wrap" role="group" aria-label="Reminder days">
                  @for (r of reminders; track r.days) { <button type="button" [class.on]="days().includes(r.days)" [attr.aria-pressed]="days().includes(r.days)" (click)="toggleDay(r.days)">{{ r.label }}</button> }
                </div>
              }
            </div>
            <div class="nx-field"><label for="be-notes">Notes (optional)</label><textarea id="be-notes" formControlName="notes" rows="2" maxlength="500"></textarea></div>
            @if (mode() === 'new' && !daily()) { <nx-file-pick [(files)]="files" /> }
            @if (failed()) { <p class="err" role="alert">Please correct the highlighted fields.</p> }
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : mode() === 'new' ? 'Save bill' : 'Save changes' }}</button>
          </form>
          @if (mode() === 'bill') { <section class="nx-card"><nx-finance-files type="bill" [entityId]="id()" label="Bill documents" [replaceable]="true" /></section> }
          @if (mode() === 'new') { <p class="nx-muted small center">Credit card statement? <a class="link" routerLink="/finance/bills/card">Add it under Cards</a></p> }
        }
      </main>
    </ion-content>
  `,
})
export class BillEditPage extends BillsScreen implements OnInit {
  private readonly numbers = inject(ConsumerNumbersService);
  private readonly fileSvc = inject(FinanceFilesService);
  readonly mode = input<Mode>('new');
  readonly id = input<string | null>(null);

  readonly methods = BILL_PAY_METHODS;
  readonly reminders = REMINDER_CHOICES;
  readonly files = signal<File[]>([]);
  readonly days = signal<number[]>([...DEFAULT_REMIND_DAYS]);
  readonly missing = signal(false);
  readonly failed = signal(false);

  readonly form = inject(NonNullableFormBuilder).group({
    categoryId: '', name: '', provider: '', ref: '', frequency: 'once' as BillFrequency | 'once', intervalCount: '1', intervalUnit: 'month' as BillTemplate['interval_unit'],
    amountType: 'fixed' as BillTemplate['amount_type'], amount: '', billingDate: this.today, dueDate: addDaysIso(this.today, 7), endDate: '', method: '' as BillPayMethod | '', autopay: false,
    remindOn: true, notes: '', qty: '1', unit: 'litre', price: '', autoEntries: false, dueAfter: '5',
  });
  readonly v = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly bill = computed(() => (this.mode() === 'bill' ? this.svc.view(this.id() ?? '')?.bill : undefined));
  readonly tpl = computed(() => (this.mode() === 'template' ? this.svc.template(this.id()) : undefined));
  readonly daily = computed(() => this.mode() !== 'bill' && this.v().frequency === 'daily');
  /** The month's bill of a daily item: its amount is the sum of its days. */
  readonly dailyBill = computed(() => this.svc.template(this.bill()?.template_id)?.frequency === 'daily');
  readonly repeating = computed(() => this.mode() !== 'bill' && !this.daily() && this.v().frequency !== 'once');
  readonly heading = computed(() => (this.mode() === 'new' ? 'Add bill' : this.mode() === 'bill' ? 'Edit bill' : 'Edit repeating bill'));
  readonly fallback = computed(() => (this.mode() === 'new' ? '/bills' : this.mode() === 'bill' ? `/bills/${this.id()}` : '/bills/recurring'));
  /** Active categories, plus the one already chosen. */
  readonly cats = computed(() => this.svc.categories().filter((c) => c.active || c.id === this.v().categoryId));
  /** A daily item and a dated bill are different things, so an existing one cannot switch. */
  readonly freqs = computed(() => (this.mode() === 'new' ? FREQUENCIES : FREQUENCIES.filter((f) => (this.tpl()?.frequency === 'daily' ? f.key === 'daily' : f.key !== 'daily' && f.key !== 'once'))));
  private readonly type = computed(() => this.svc.typeFor(this.v().categoryId ?? null));
  readonly suggestions = computed(() => [...new Set([...this.svc.providers(), ...(PROVIDERS[this.type()] ?? [])])]);
  readonly refLabel = computed(() => REF_LABEL[this.type()] ?? 'Consumer / account number');
  readonly dayTotal = computed(() => {
    const q = parseQty(this.v().qty);
    const p = parseRupees(this.v().price);
    return q && p ? formatInr(entryAmount(q, p)) : null;
  });
  readonly backlog = computed(() => {
    const v = this.v();
    if (!this.repeating() || !isDate(v.billingDate) || !isDate(v.dueDate)) return 0;
    const t = { frequency: v.frequency as BillFrequency, interval_count: Number(v.intervalCount) || 1, interval_unit: v.intervalUnit!, start_date: v.billingDate, first_due_date: v.dueDate, end_date: v.endDate || null };
    return cyclesBetween(t, v.billingDate, createUntil(this.today)).length;
  });
  /** Shown after the first try to save, and corrected while typing. */
  readonly errs = computed<Record<string, string>>(() => (this.failed() ? this.problems() : {}));

  async ngOnInit(): Promise<void> {
    await Promise.all([this.open(), this.numbers.load()]);
    const b = this.bill();
    const t = this.tpl();
    const src = b ?? t;
    if (this.mode() !== 'new' && !src) {
      this.missing.set(true);
      return;
    }
    if (!src) {
      const first = this.svc.activeCategories()[0];
      if (first) this.form.patchValue({ categoryId: first.id, name: first.name });
      return;
    }
    this.days.set([...(src.remind_days ?? DEFAULT_REMIND_DAYS)]);
    this.form.patchValue({
      categoryId: this.svc.category(src)?.id ?? '', name: src.name || src.provider, provider: src.provider, ref: this.numbers.get(src) ?? '', method: src.payment_method ?? '', autopay: src.autopay,
      remindOn: src.remind_on ?? true, notes: src.notes ?? '',
    });
    if (b) this.form.patchValue({ amount: rupeesText(b.expected_amount), billingDate: b.billing_date ?? b.due_date, dueDate: b.due_date });
    if (t)
      this.form.patchValue({
        frequency: t.frequency, intervalCount: String(t.interval_count), intervalUnit: t.interval_unit, amountType: t.amount_type, amount: rupeesText(t.amount), billingDate: t.start_date, dueDate: t.first_due_date,
        endDate: t.end_date ?? '', qty: String(t.default_qty ?? ''), unit: t.unit, price: rupeesText(t.unit_price), autoEntries: t.auto_entries, dueAfter: String(t.due_after_days),
      });
  }

  /** Name and frequency follow the category until the user types their own. */
  categoryPicked(): void {
    if (this.mode() !== 'new') return;
    const c = this.svc.categories().find((x) => x.id === this.form.controls.categoryId.value);
    const auto = !this.form.controls.name.dirty || this.svc.categories().some((x) => x.name === this.form.controls.name.value);
    if (c && auto) this.form.controls.name.setValue(c.name);
    if (this.form.controls.frequency.dirty) return;
    this.form.controls.frequency.setValue(c?.slug === 'milk' || c?.slug === 'newspaper' ? 'daily' : 'once');
    this.frequencyPicked(c?.slug === 'newspaper' ? 'paper' : 'litre');
  }
  frequencyPicked(unit?: string): void {
    if (unit && !this.form.controls.unit.dirty) this.form.controls.unit.setValue(unit);
  }
  toggleDay(d: number): void {
    this.days.update((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d].sort((a, b) => b - a)));
  }

  private readonly problems = computed<Record<string, string>>(() => {
    const v = { ...this.form.getRawValue(), ...this.v() };
    const e: Record<string, string> = {};
    if (!v.name.trim()) e['name'] = 'Enter a name for this bill.';
    if (!isDate(v.billingDate)) e['billingDate'] = 'Choose a date.';
    if (v.endDate && v.endDate < v.billingDate) e['endDate'] = 'The end date is before the start.';
    if (this.daily()) {
      if (!parseQty(v.qty)) e['qty'] = 'Enter a quantity, like 1 or 0.5.';
      if (!parseRupees(v.price)) e['price'] = 'Enter the price.';
      if (!/^\d{1,2}$/.test(v.dueAfter) || Number(v.dueAfter) > 28) e['dueAfter'] = 'Enter 0 to 28 days.';
      return e;
    }
    if (!this.dailyBill() && !parseRupees(v.amount)) e['amount'] = 'Enter an amount above zero.';
    if (!isDate(v.dueDate)) e['dueDate'] = 'Choose a date.';
    else if (isDate(v.billingDate) && v.dueDate < v.billingDate) e['dueDate'] = 'The due date is before the billing date.';
    if (v.frequency === 'custom' && !(/^\d{1,3}$/.test(v.intervalCount) && Number(v.intervalCount) >= 1 && Number(v.intervalCount) <= 365)) e['interval'] = 'Enter 1 to 365.';
    const ref = v.ref.trim();
    if (ref && !(/^[A-Za-z0-9][A-Za-z0-9 /-]{2,29}$/.test(ref) && refLast4(ref))) e['ref'] = 'Enter the number as printed on your bill (at least 4 digits).';
    return e;
  });

  async save(): Promise<void> {
    this.failed.set(Object.keys(this.problems()).length > 0);
    if (this.failed()) return;
    const f = this.form.getRawValue();
    const daily = this.daily();
    const ref = daily ? '' : f.ref.trim();
    const provider = f.provider.trim();
    const old = this.bill() ?? this.tpl();
    const common = {
      name: f.name.trim(), category_id: f.categoryId || null, bill_type: this.svc.typeFor(f.categoryId || null), provider: provider || f.name.trim(),
      // A number saved on another phone is known here only by its last digits: keep them.
      consumer_ref_last4: ref ? refLast4(ref) : old && !this.numbers.get(old) ? old.consumer_ref_last4 : null,
      payment_method: f.method || null, autopay: !daily && f.autopay, notes: f.notes.trim(), remind_on: f.remindOn, remind_days: this.days(),
    };
    const amount = parseRupees(f.amount) ?? 0;
    const saveRef = async () => {
      if (ref) await this.numbers.set(common, ref).catch(() => undefined);
    };

    if (this.mode() === 'bill') {
      const b = this.bill()!;
      if (!(await this.act(async () => {
        await this.svc.updateBill(b, { ...common, ...(this.dailyBill() ? {} : { expected_amount: amount, billing_date: f.billingDate, amount_estimated: b.amount_estimated && amount === b.expected_amount }), due_date: f.dueDate });
        await saveRef();
      }, 'Bill updated'))) return;
      await this.back(`/bills/${b.id}`);
      return;
    }
    const row = {
      ...common, frequency: f.frequency as BillFrequency, interval_count: f.frequency === 'custom' ? Number(f.intervalCount) : 1, interval_unit: f.intervalUnit, start_date: f.billingDate,
      first_due_date: daily ? f.billingDate : f.dueDate, end_date: f.endDate || null, amount_type: daily ? ('variable' as const) : f.amountType, amount: daily ? 0 : amount, unit: daily ? f.unit.trim() : '',
      default_qty: daily ? parseQty(f.qty) : null, unit_price: daily ? parseRupees(f.price) : null, auto_entries: daily && f.autoEntries, due_after_days: daily ? Number(f.dueAfter) : 5,
    };
    if (this.mode() === 'template') {
      if (!(await this.act(async () => {
        await this.svc.updateTemplate(this.tpl()!, row);
        await saveRef();
      }, 'Saved for future bills'))) return;
      await this.back('/bills/recurring');
      return;
    }
    let to = ['/bills'];
    let lost = false;
    const ok = await this.act(async () => {
      let billId: string | null = null;
      if (f.frequency === 'once') billId = (await this.svc.addBill({ ...common, expected_amount: amount, billing_date: f.billingDate, due_date: f.dueDate, recurrence: 'none', status: 'confirmed' })).id;
      else {
        const r = await this.svc.addTemplate({ ...row, status: 'active', generated_until: null }, daily ? null : { notes: common.notes });
        billId = r.bill?.id ?? null;
        if (daily) to = ['/bills/daily', r.template.id];
      }
      await saveRef();
      if (billId) {
        to = ['/bills', billId];
        // The bill is saved; a failed upload can be tried again on its page.
        if (this.files().length) await this.fileSvc.attach('bill', billId, this.files()).catch(() => (lost = true));
      }
    });
    if (!ok) return;
    await this.toast.show(lost ? 'Bill saved, but the file could not be uploaded. Add it again below.' : 'Bill saved', lost ? 'error' : 'success');
    await this.nav.navigateForward(to, { replaceUrl: true });
  }
}

function isDate(d: string | undefined): d is IsoDate {
  return !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
}
