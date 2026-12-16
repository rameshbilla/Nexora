import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { buildExpense, ExpenseDraft } from '../../../shared/domain/trip/expense-builder';
import { convert, currencyDecimals, parseAmount, parseRate } from '../../../shared/domain/trip/money';
import { findDuplicates } from '../../../shared/domain/trip/reports';
import { PERCENT_TOTAL, percentToBps, sharesToUnits, validatePayers } from '../../../shared/domain/trip/split';
import { PAYMENT_METHODS, PaymentMethod, SplitMethod, TRIP_CATEGORIES, TripCategory, TripExpense } from '../../../shared/models/trips';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { TripStore } from '../state/trip.store';
import { tripErrorMessage } from '../ui/errors';
import { fromLocalInput, stampNow, toInput, toLocalInput } from '../ui/format';
import { CURRENCIES } from './trip-form.page';

const SPLIT_LABEL: Record<SplitMethod, string> = { equal: 'Equally', exact: 'Amounts', percent: 'Percent', shares: 'Shares' };

@Component({
  selector: 'nx-expense-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="eid() ? 'Edit expense' : 'Add expense'" [fallback]="'/trips/' + id() + '/expenses'" />
      <main class="nx-page">
        <ol class="steps" aria-label="Steps">
          <li [class.on]="step() === 1"><button type="button" (click)="step.set(1)">1. Details &amp; payment</button></li>
          <li [class.on]="step() === 2"><button type="button" (click)="next()">2. Split</button></li>
        </ol>

        @if (step() === 1) {
          <section class="nx-card nx-form" aria-label="Expense details">
            <div class="nx-field"><label for="ef-title">What was it for?</label>
              <input id="ef-title" [value]="title()" (input)="title.set($any($event.target).value)" placeholder="Hotel, dinner, cab…" maxlength="100" />
              @if (tried() && !title().trim()) { <span class="err">Enter a title.</span> }</div>

            <fieldset class="cats"><legend>Category</legend>
              @for (c of categories; track c.value) {
                <button type="button" [class.on]="cat() === c.value" [attr.aria-pressed]="cat() === c.value" (click)="cat.set(c.value)"><span [class]="'nx-tile ' + c.color"><ion-icon [name]="c.icon"></ion-icon></span>{{ c.label }}</button>
              }
            </fieldset>

            <div class="amount">
              <div class="nx-field grow"><label for="ef-amt">Amount</label>
                <input id="ef-amt" inputmode="decimal" [value]="amountText()" (input)="amountText.set($any($event.target).value)" placeholder="0" />
              </div>
              <div class="nx-field cur"><label for="ef-cur">Currency</label>
                <select id="ef-cur" (change)="currency.set($any($event.target).value)">
                  @for (c of currencies(); track c) { <option [value]="c" [selected]="c === currency()">{{ c }}</option> }
                </select></div>
            </div>
            @if (tried() && amount() === null) { <span class="err">Enter a valid amount ({{ decimals() }} decimal places at most).</span> }
            @if (foreign()) {
              <div class="nx-field"><label for="ef-rate">Exchange rate: 1 {{ currency() }} = ? {{ s.currency() }}</label>
                <input id="ef-rate" inputmode="decimal" [value]="rateText()" (input)="rateText.set($any($event.target).value)" placeholder="83.25" />
                @if (converted() !== null) { <span class="nx-muted small">= {{ s.money(converted()!) }}. This rate is saved with the expense and never changes later.</span> }
                @else if (rateText()) { <span class="err">Enter a valid rate.</span> }
              </div>
            }

            <div class="nx-field"><label for="ef-when">Date of expense</label><input id="ef-when" type="date" [value]="spentAt().slice(0, 10)" (change)="spentAt.set($any($event.target).value ? $any($event.target).value + spentAt().slice(10) : '')" /></div>
          </section>

          <section class="nx-card nx-form" aria-label="Who paid">
            <div class="head"><h2>Who paid?</h2>
              <div class="nx-segment mini" role="radiogroup" aria-label="Payers">
                <button type="button" role="radio" [attr.aria-checked]="!multi()" [class.active]="!multi()" (click)="multi.set(false)">One person</button>
                <button type="button" role="radio" [attr.aria-checked]="multi()" [class.active]="multi()" (click)="multi.set(true)">Several</button>
              </div>
            </div>
            @if (!multi()) {
              <div class="nx-field"><label for="ef-payer">Paid by</label>
                <select id="ef-payer" (change)="payer.set($any($event.target).value)">
                  @for (m of s.activeMembers(); track m.id) { <option [value]="m.id" [selected]="m.id === payer()">{{ s.name(m.id) }}</option> }
                </select></div>
            } @else {
              @for (m of s.activeMembers(); track m.id) {
                <div class="payrow">
                  <label class="chk"><input type="checkbox" [checked]="payerOn().has(m.id)" (change)="togglePayer(m.id)" /> {{ s.name(m.id) }}</label>
                  <input inputmode="decimal" [attr.aria-label]="'Amount paid by ' + m.display_name" [disabled]="!payerOn().has(m.id)" [value]="payerAmt()[m.id] ?? ''" (input)="setPayerAmt(m.id, $any($event.target).value)" placeholder="0" />
                </div>
              }
              <span class="small" [class.err]="!!payerError()" [class.nx-muted]="!payerError()">{{ payerError() ?? 'Payments add up to the total.' }}</span>
            }

            <div class="nx-segment mini" role="radiogroup" aria-label="Payment status">
              <button type="button" role="radio" [attr.aria-checked]="paid()" [class.active]="paid()" (click)="paid.set(true)">Already paid</button>
              <button type="button" role="radio" [attr.aria-checked]="!paid()" [class.active]="!paid()" (click)="paid.set(false)">Not paid yet</button>
            </div>
            @if (paid()) {
              <div class="nx-grid-2">
                <div class="nx-field"><label for="ef-paidat">Paid on</label><input id="ef-paidat" type="date" [value]="paidAt().slice(0, 10)" (change)="paidAt.set($any($event.target).value ? $any($event.target).value + paidAt().slice(10) : '')" /></div>
                <div class="nx-field"><label for="ef-method">Method</label>
                  <select id="ef-method" (change)="method.set($any($event.target).value)">
                    @for (pm of methods; track pm.value) { <option [value]="pm.value" [selected]="pm.value === method()">{{ pm.label }}</option> }
                  </select></div>
              </div>
            } @else {
              <p class="nx-muted small">Not counted in balances until it's marked paid (for example, a hotel you'll pay at checkout).</p>
            }
            <div class="nx-field"><label for="ef-ref">Payment reference (optional)</label><input id="ef-ref" [value]="reference()" (input)="reference.set($any($event.target).value)" maxlength="100" placeholder="UPI ref / bill no." /></div>
          </section>

          <section class="nx-card nx-form" aria-label="More details">
            <div class="nx-field"><label for="ef-loc">Location (optional)</label><input id="ef-loc" [value]="location()" (input)="location.set($any($event.target).value)" maxlength="120" /></div>
            <div class="nx-field"><label for="ef-notes">Notes (optional)</label><textarea id="ef-notes" rows="2" maxlength="1000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>
            <label class="file" for="ef-receipt">
              <ion-icon name="camera-outline"></ion-icon>
              <span><b>{{ receipt()?.name ?? 'Attach receipt or bill' }}</b><span class="nx-muted">Photo or PDF, up to 10 MB</span></span>
              <input id="ef-receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" hidden (change)="pickReceipt($event)" />
            </label>
          </section>

          <button class="nx-btn" type="button" (click)="next()">Next: split <ion-icon name="arrow-forward"></ion-icon></button>
        } @else {
          <section class="nx-card summary">
            <span>{{ title() || 'Expense' }}</span><b class="nx-amount">{{ s.money(amountBase() ?? 0) }}</b>
          </section>

          <div class="nx-segment" role="radiogroup" aria-label="Split method">
            @for (m of splitMethods; track m) {
              <button type="button" role="radio" [attr.aria-checked]="split() === m" [class.active]="split() === m" (click)="setSplit(m)">{{ label(m) }}</button>
            }
          </div>
          <p class="nx-muted small hint">{{ hint() }}</p>

          <section class="nx-card parts" aria-label="Participants">
            <div class="parts-head">
              <span>{{ included().size }} of {{ s.activeMembers().length }} sharing</span>
              <button type="button" class="link" (click)="toggleAll()">{{ included().size === s.activeMembers().length ? 'Clear' : 'Everyone' }}</button>
            </div>
            @for (m of s.activeMembers(); track m.id) {
              <div class="part" [class.off]="!included().has(m.id)">
                <label class="chk"><input type="checkbox" [checked]="included().has(m.id)" (change)="toggleIncluded(m.id)" /> <span>{{ s.name(m.id) }}</span></label>
                @if (split() !== 'equal' && included().has(m.id)) {
                  <span class="inp">
                    <input inputmode="decimal" [attr.aria-label]="label(split()) + ' for ' + m.display_name" [value]="inputs()[m.id] ?? ''" (input)="setInput(m.id, $any($event.target).value)" [placeholder]="split() === 'shares' ? '1' : '0'" />
                    <small>{{ split() === 'percent' ? '%' : split() === 'shares' ? 'sh' : currency() }}</small>
                  </span>
                }
                <b class="share nx-amount">{{ included().has(m.id) ? (preview()[m.id] !== undefined ? s.money(preview()[m.id]) : '—') : 'excluded' }}</b>
              </div>
            }
            @if (split() === 'percent') { <span class="small" [class.err]="pctTotal() !== 10000" [class.nx-muted]="pctTotal() === 10000">Total {{ (pctTotal() / 100).toFixed(2) }}% of 100%</span> }
            @if (split() === 'exact') { <span class="small nx-muted">Assigned {{ s.money(exactTotal(), currency()) }} of {{ s.money(amount() ?? 0, currency()) }}</span> }
          </section>

          @if (error(); as e) { <p class="err block" role="alert">{{ e }}</p> }

          @if (dups().length && !dupOk()) {
            <section class="nx-card dup" role="alert">
              <p><b>This looks like a duplicate</b> of “{{ dups()[0].title }}” ({{ s.money(dups()[0].amount_base) }}, same day, same payer).</p>
              <div class="nx-grid-2">
                <button class="nx-btn sm" type="button" (click)="dupOk.set(true); save()">Save anyway</button>
                <button class="nx-btn sm outline" type="button" (click)="step.set(1)">Go back</button>
              </div>
            </section>
          }

          <button class="nx-btn" type="button" (click)="save()" [disabled]="busy() || !!error()">{{ busy() ? 'Saving…' : eid() ? 'Save changes' : 'Save expense' }}</button>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .steps { list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 0; padding: 0; }
    .steps button { width: 100%; border: 0; background: var(--nx-surface-2); color: var(--nx-muted); border-radius: 10px; padding: 8px; font: 500 13px var(--nx-font-body); cursor: pointer; }
    .steps li.on button { background: var(--nx-primary-soft); color: var(--nx-primary); }
    .small { font-size: 12px; }
    .cats { border: 0; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; }
    .cats legend { font-size: 13px; font-weight: 500; margin-bottom: 6px; padding: 0; }
    .cats button { display: flex; flex-direction: column; align-items: center; gap: 4px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); border-radius: 12px; padding: 8px 4px; font: 11.5px var(--nx-font-body); color: var(--nx-ink); cursor: pointer; text-align: center; line-height: 1.2; }
    .cats button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); }
    .cats .nx-tile { width: 32px; height: 32px; font-size: 17px; }
    .amount { display: grid; grid-template-columns: 1fr 96px; gap: 8px; }
    .amount input { font: 600 20px var(--nx-font-display); }
    .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .head h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .mini button { padding: 6px 12px; font-size: 13px; }
    .payrow, .part { display: grid; grid-template-columns: 1fr 110px; gap: 8px; align-items: center; }
    .payrow input, .inp input { width: 100%; box-sizing: border-box; border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); text-align: right; }
    .chk { display: flex; gap: 8px; align-items: center; font-size: 14px; min-width: 0; }
    .chk input { width: 18px; height: 18px; accent-color: var(--nx-primary); flex: none; }
    .chk span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .file { display: flex; gap: 12px; align-items: center; padding: 12px; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 40%, transparent); border-radius: 14px; cursor: pointer; }
    .file ion-icon { font-size: 24px; color: var(--nx-primary); }
    .file span { display: flex; flex-direction: column; font-size: 13.5px; min-width: 0; }
    .file .nx-muted { font-size: 12px; }
    textarea { resize: vertical; }
    .summary { display: flex; justify-content: space-between; align-items: center; }
    .summary b { font-size: 20px; }
    .hint { margin: 0; }
    .parts { display: flex; flex-direction: column; gap: 10px; }
    .parts-head { display: flex; justify-content: space-between; font-size: 13px; color: var(--nx-muted); }
    .part { grid-template-columns: 1fr auto auto; }
    .part.off { opacity: .55; }
    .inp { display: flex; align-items: center; gap: 4px; width: 104px; }
    .inp small { font-size: 11px; color: var(--nx-muted); width: 24px; }
    .share { min-width: 76px; text-align: right; font-size: 14px; }
    .part.off .share { font: 400 12px var(--nx-font-body); color: var(--nx-muted); }
    .link { background: none; border: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .err { color: var(--nx-danger); font-size: 12.5px; }
    .block { margin: 0; }
    .dup { border: 1.5px solid color-mix(in srgb, var(--nx-warning) 50%, transparent); }
    .dup p { margin: 0 0 10px; font-size: 13.5px; }
  `,
})
export class ExpenseFormPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  /** Present when editing. */
  readonly eid = input<string>();

  readonly categories = TRIP_CATEGORIES;
  readonly methods = PAYMENT_METHODS;
  readonly splitMethods: SplitMethod[] = ['equal', 'exact', 'percent', 'shares'];

  readonly step = signal<1 | 2>(1);
  readonly tried = signal(false);
  readonly busy = signal(false);
  readonly title = signal('');
  readonly cat = signal<TripCategory>('food');
  readonly amountText = signal('');
  readonly currency = signal('INR');
  readonly rateText = signal('');
  readonly spentAt = signal(toLocalInput());
  readonly multi = signal(false);
  readonly payer = signal('');
  readonly payerOn = signal<Set<string>>(new Set());
  readonly payerAmt = signal<Record<string, string>>({});
  readonly paid = signal(true);
  readonly paidAt = signal(toLocalInput());
  readonly method = signal<PaymentMethod>('upi');
  readonly reference = signal('');
  readonly location = signal('');
  readonly notes = signal('');
  readonly receipt = signal<File | null>(null);
  readonly split = signal<SplitMethod>('equal');
  readonly included = signal<Set<string>>(new Set());
  readonly inputs = signal<Record<string, string>>({});
  readonly dupOk = signal(false);
  private baseVersion: number | undefined;

  readonly currencies = computed(() => [...new Set([this.s.currency(), ...CURRENCIES])]);
  readonly decimals = computed(() => currencyDecimals(this.currency()));
  readonly foreign = computed(() => this.currency() !== this.s.currency());
  readonly amount = computed(() => parseAmount(this.amountText(), this.currency()));
  readonly rate = computed(() => {
    if (!this.foreign()) return '1';
    try {
      parseRate(this.rateText());
      return this.rateText().trim();
    } catch {
      return null;
    }
  });
  readonly converted = computed(() => {
    const a = this.amount();
    const r = this.rate();
    if (a === null || r === null || !this.foreign()) return null;
    try {
      return convert(a, r, this.currency(), this.s.currency());
    } catch {
      return null;
    }
  });
  readonly amountBase = computed(() => (this.foreign() ? this.converted() : this.amount()));

  readonly payerLines = computed(() => {
    const total = this.amount() ?? 0;
    if (!this.multi()) return this.payer() ? [{ memberId: this.payer(), amount: total }] : [];
    return this.s
      .activeMembers()
      .filter((m) => this.payerOn().has(m.id))
      .map((m) => ({ memberId: m.id, amount: parseAmount(this.payerAmt()[m.id] ?? '', this.currency()) ?? 0 }));
  });
  readonly payerError = computed(() => (this.amount() ? validatePayers(this.amount()!, this.payerLines(), this.currency()) : 'Enter the amount first.'));

  readonly pctTotal = computed(() => [...this.included()].reduce((s, id) => s + (percentToBps(this.inputs()[id] ?? '') ?? 0), 0));
  readonly exactTotal = computed(() => [...this.included()].reduce((s, id) => s + (parseAmount(this.inputs()[id] ?? '', this.currency()) ?? 0), 0));

  readonly draft = computed<Omit<ExpenseDraft, 'baseCurrency'> | null>(() => {
    const amount = this.amount();
    if (amount === null) return null;
    const paidAt = this.paid() ? fromLocalInput(this.eid() ? this.paidAt() : stampNow(this.paidAt())) : null;
    const participants = this.s
      .activeMembers()
      .filter((m) => this.included().has(m.id))
      .map((m) => {
        const raw = this.inputs()[m.id] ?? '';
        const value = this.split() === 'exact' ? parseAmount(raw, this.currency()) : this.split() === 'percent' ? percentToBps(raw) : this.split() === 'shares' ? sharesToUnits(raw || '1') : null;
        return { memberId: m.id, value };
      });
    return {
      amount,
      currency: this.currency(),
      fxRate: this.rate() ?? '0',
      payers: this.payerLines().map((p) => ({ ...p, status: this.paid() ? ('paid' as const) : ('pending' as const), paidAt, method: this.method(), reference: this.reference() || null })),
      splitMethod: this.split(),
      participants,
    };
  });

  readonly built = computed(() => {
    const d = this.draft();
    if (!d) return { ok: false as const, error: 'Enter the amount first.' };
    if (this.foreign() && this.rate() === null) return { ok: false as const, error: 'Enter a valid exchange rate.' };
    return buildExpense({ ...d, baseCurrency: this.s.currency() });
  });
  readonly error = computed(() => (this.built().ok ? null : (this.built() as { error: string }).error));
  readonly preview = computed<Record<string, number>>(() => {
    const b = this.built();
    return b.ok ? Object.fromEntries(b.expense.splits.map((x) => [x.member_id, x.share_base])) : {};
  });

  readonly dups = computed(() => {
    const base = this.amountBase();
    if (!base || !this.title().trim()) return [];
    return findDuplicates({ title: this.title(), amount_base: base, spent_at: fromLocalInput(this.spentAt()) ?? new Date().toISOString(), payerIds: this.payerLines().map((p) => p.memberId) }, this.s.liveExpenses(), this.eid());
  });

  async ngOnInit(): Promise<void> {
    await this.s.open(this.id());
    this.currency.set(this.s.currency());
    const me = this.s.me()?.id ?? this.s.activeMembers()[0]?.id ?? '';
    this.payer.set(me);
    this.included.set(new Set(this.s.activeMembers().map((m) => m.id)));
    const eid = this.eid();
    if (eid) {
      const e = this.s.expense(eid);
      if (!e) {
        await this.toast.show('This expense no longer exists.', 'error');
        await this.router.navigate(['/trips', this.id(), 'expenses'], { replaceUrl: true });
        return;
      }
      this.prefill(e);
    }
  }

  private prefill(e: TripExpense) {
    const dec = currencyDecimals(e.currency);
    this.baseVersion = e.version;
    this.title.set(e.title);
    this.cat.set(e.category);
    this.currency.set(e.currency);
    this.amountText.set(toInput(e.amount, dec));
    this.rateText.set(e.fx_rate === '1' || Number(e.fx_rate) === 1 ? '' : String(Number(e.fx_rate)));
    this.spentAt.set(toLocalInput(e.spent_at));
    this.notes.set(e.notes);
    this.location.set(e.location ?? '');
    this.reference.set(e.reference ?? '');
    this.multi.set(e.payers.length > 1);
    this.payer.set(e.payers[0]?.member_id ?? this.payer());
    this.payerOn.set(new Set(e.payers.map((p) => p.member_id)));
    this.payerAmt.set(Object.fromEntries(e.payers.map((p) => [p.member_id, toInput(p.amount, dec)])));
    const first = e.payers[0];
    this.paid.set(e.payers.every((p) => p.status === 'paid'));
    if (first?.paid_at) this.paidAt.set(toLocalInput(first.paid_at));
    if (first) this.method.set(first.method);
    this.split.set(e.split_method);
    this.included.set(new Set(e.splits.map((x) => x.member_id)));
    this.inputs.set(
      Object.fromEntries(
        e.splits.map((x) => [
          x.member_id,
          x.input === null ? '' : e.split_method === 'exact' ? toInput(x.input, dec) : String(x.input / 100),
        ]),
      ),
    );
  }

  label(m: SplitMethod) {
    return SPLIT_LABEL[m];
  }

  hint() {
    return {
      equal: 'Everyone ticked pays the same. Any leftover paisa goes to the first people listed.',
      exact: 'Enter what each person owes. It must add up to the total.',
      percent: 'Enter each person’s percentage (up to 2 decimals). It must total 100%.',
      shares: 'Give each person a number of shares, e.g. 2 for a couple and 1 for others.',
    }[this.split()];
  }

  setSplit(m: SplitMethod) {
    this.split.set(m);
    this.inputs.set({});
    if (m === 'percent') {
      const ids = [...this.included()];
      const each = Math.floor(PERCENT_TOTAL / Math.max(1, ids.length));
      const extra = PERCENT_TOTAL - each * ids.length;
      this.inputs.set(Object.fromEntries(ids.map((id, i) => [id, String((each + (i < extra ? 1 : 0)) / 100)])));
    }
    if (m === 'shares') this.inputs.set(Object.fromEntries([...this.included()].map((id) => [id, '1'])));
  }

  togglePayer(id: string) {
    this.payerOn.update((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }

  setPayerAmt(id: string, v: string) {
    this.payerAmt.update((m) => ({ ...m, [id]: v }));
  }

  toggleIncluded(id: string) {
    this.included.update((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }

  toggleAll() {
    this.included.set(this.included().size === this.s.activeMembers().length ? new Set() : new Set(this.s.activeMembers().map((m) => m.id)));
  }

  setInput(id: string, v: string) {
    this.inputs.update((m) => ({ ...m, [id]: v }));
  }

  pickReceipt(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    if (f && f.size > 10 * 1024 * 1024) {
      void this.toast.show('Receipts must be 10 MB or smaller.', 'error');
      return;
    }
    this.receipt.set(f);
  }

  next() {
    this.tried.set(true);
    const problem = !this.title().trim()
      ? 'Enter a title.'
      : this.amount() === null || this.amount()! <= 0
        ? 'Enter a valid amount.'
        : this.foreign() && this.converted() === null
          ? 'Enter a valid exchange rate.'
          : this.payerError()
            ? this.payerError()
            : this.paid() && !fromLocalInput(this.paidAt())
              ? 'Enter when it was paid.'
              : !fromLocalInput(this.spentAt())
                ? 'Enter the date of the expense.'
                : null;
    if (problem) {
      void this.toast.show(problem, 'error');
      return;
    }
    this.step.set(2);
  }

  async save(): Promise<void> {
    if (this.error()) return;
    if (this.dups().length && !this.dupOk()) return;
    this.busy.set(true);
    try {
      const r = await this.s.saveExpense({
        id: this.eid(),
        baseVersion: this.baseVersion,
        title: this.title(),
        category: this.cat(),
        notes: this.notes(),
        spentAt: fromLocalInput(this.eid() ? this.spentAt() : stampNow(this.spentAt()))!,
        location: this.location() || null,
        reference: this.reference() || null,
        draft: this.draft()!,
      });
      if (this.receipt()) {
        if (r.kind === 'saved') await this.s.addReceipt(this.receipt()!, { expense_id: r.id }).catch(() => this.toast.show('Expense saved, but the receipt could not be uploaded. Try again from the expense.', 'error'));
        else await this.toast.show('Receipts need a connection. Attach it from the expense once you are online.', 'info');
      }
      await this.toast.show(r.kind === 'queued' ? 'Saved offline. It will sync when you are back online.' : this.eid() ? 'Expense updated' : 'Expense added', 'success');
      await this.router.navigate(['/trips', this.id(), 'expenses', r.id], { replaceUrl: true });
    } catch (e) {
      await this.toast.show(tripErrorMessage(e, 'Could not save the expense.'), 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
