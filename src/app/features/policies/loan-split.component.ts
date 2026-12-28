import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { longDate } from '../../shared/domain/dates';
import { todayIso } from '../../shared/domain/day-math';
import { allocate, PersonShare, splitError, splitTotal, splitView } from '../../shared/domain/loan-split';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { Loan, LoanSplit, LoanSplitMethod, LoanSplitPayment } from '../../shared/models/domain';
import { InrPipe } from '../../shared/ui/pipes';
import { PoliciesService } from './policies.service';

interface FormRow {
  id: string;
  name: string;
  self: boolean;
  value: string;
}

const COLORS = ['var(--nx-primary)', '#f59e0b', '#10b981', '#ec4899', '#0ea5e9', '#8b5cf6', '#ef4444', '#14b8a6'];
/** "33.34" for 3334 (percent in basis points, or rupees in paise). */
const plain = (n: number) => String(n / 100);

/** Loan screen section: share the loan with other people and track what each has paid back. */
@Component({
  selector: 'nx-loan-split',
  imports: [IonIcon, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="nx-card" aria-label="Split loan">
      <header>
        <h2><ion-icon name="people-outline" aria-hidden="true"></ion-icon> Split loan</h2>
        @if (split() && !editing()) { <button type="button" class="lnk" (click)="edit()">Edit</button> }
      </header>

      @if (editing()) {
        <div class="nx-segment" role="radiogroup" aria-label="How to split">
          @for (m of methods; track m.key) { <button type="button" role="radio" [class.active]="method() === m.key" [attr.aria-checked]="method() === m.key" (click)="setMethod(m.key)">{{ m.label }}</button> }
        </div>
        @for (r of rows(); track r.id; let i = $index) {
          <div class="frow">
            <i class="dot" [style.background]="color(i)"></i>
            @if (r.self) { <span class="nm you">You</span> } @else {
              <input class="nm" [value]="r.name" (input)="patch(r.id, { name: $any($event.target).value })" placeholder="Name" maxlength="60" [attr.aria-label]="'Name of person ' + (i + 1)" />
            }
            @if (method() === 'equal') { <span class="val eq">{{ equalShares()[i] | inr }}</span> } @else {
              <span class="val"><input inputmode="decimal" [value]="r.value" (input)="patch(r.id, { value: $any($event.target).value })" [attr.aria-label]="'Share of ' + (r.self ? 'you' : r.name || 'person ' + (i + 1))" />{{ method() === 'percent' ? '%' : '₹' }}</span>
            }
            @if (r.self) { <span class="x"></span> } @else {
              <button type="button" class="x" (click)="drop(r.id)" [attr.aria-label]="'Remove ' + (r.name || 'person ' + (i + 1))"><ion-icon name="close"></ion-icon></button>
            }
          </div>
        }
        <button type="button" class="lnk" (click)="addRow()"><ion-icon name="person-add-outline" aria-hidden="true"></ion-icon> Add person</button>
        <div class="nx-field"><label for="ls-from">Share EMIs due from</label><input id="ls-from" type="date" [value]="from()" (input)="from.set($any($event.target).value)" /></div>
        <p class="hint">You pay the bank; each person owes you their share of every EMI from this date.@if (split()?.payments?.length) { Changing shares applies to all EMIs since then. }</p>
        @if (lostPayments(); as n) { <p class="err" role="alert">Saving also deletes {{ n }} payment{{ n === 1 ? '' : 's' }} recorded for the people you removed.</p> }
        @if (tried() && error(); as e) { <p class="err" role="alert">{{ e }}</p> }
        <div class="nx-grid-2">
          <button class="nx-btn sm" type="button" (click)="save()" [disabled]="busy()">Save split</button>
          <button class="nx-btn sm outline" type="button" (click)="editing.set(false)">Cancel</button>
        </div>
        @if (split()) {
          @if (confirmStop()) {
            <div class="stop" role="alertdialog" aria-label="Stop splitting"><p>Stop splitting this loan? The people and their recorded payments are removed.</p>
              <button class="nx-btn sm danger" type="button" (click)="stop()" [disabled]="busy()">Stop splitting</button></div>
          } @else { <button type="button" class="lnk bad" (click)="confirmStop.set(true)">Stop splitting</button> }
        }
      } @else {
        @if (view(); as v) {
          <div class="bar" aria-hidden="true">@for (s of v.shares; track s.person.id; let i = $index) { <i [style.flex-grow]="s.person.weight" [style.background]="color(i)"></i> }</div>
          <p class="sum">
            @if (v.toCollect > 0) { <b class="nx-due">{{ v.toCollect | inr }}</b> to collect } @else { <b class="ok">All settled</b> }
            <small>{{ v.emis }} EMI{{ v.emis === 1 ? '' : 's' }} shared since {{ date(split()!.from) }}</small>
          </p>
          @for (s of v.shares; track s.person.id; let i = $index) {
            <div class="row">
              <span class="av" [style.background]="color(i)" aria-hidden="true">{{ s.person.name.slice(0, 1).toUpperCase() }}</span>
              <span class="body"><b>{{ s.person.name }}</b><small>EMI {{ s.emi | inr }} · Outstanding {{ s.outstanding | inr }}</small>
                @if (!s.person.self) { <small [class.nx-due]="s.balance > 0" [class.ok]="s.balance <= 0">{{ status(s) }}</small> }</span>
              @if (!s.person.self) { <button type="button" class="nx-btn sm outline" (click)="startPay(s)">Received</button> }
            </div>
            @if (paying() === s.person.id) {
              <div class="pay">
                <div class="nx-field"><label for="ls-amt">Amount (₹)</label><input id="ls-amt" inputmode="decimal" [value]="amount()" (input)="amount.set($any($event.target).value)" /></div>
                <div class="nx-field"><label for="ls-on">Received on</label><input id="ls-on" type="date" [max]="today" [value]="paidOn()" (input)="paidOn.set($any($event.target).value)" /></div>
                <button class="nx-btn sm" type="button" (click)="savePay(s)" [disabled]="busy()">Save</button>
                <button class="nx-btn sm outline" type="button" (click)="paying.set(null)">Cancel</button>
              </div>
            }
          }
          @if (payments().length) {
            <details><summary>Payments received ({{ payments().length }})</summary>
              @for (p of payments(); track p.id) {
                <div class="pr"><span>{{ nameOf(p) }}<small>{{ date(p.paid_on) }}</small></span><b>{{ p.amount | inr }}</b>
                  <button type="button" class="x" (click)="removePay(p)" [disabled]="busy()" [attr.aria-label]="'Delete payment of ' + nameOf(p)"><ion-icon name="trash-outline"></ion-icon></button></div>
              }
            </details>
          }
        } @else {
          <p class="hint">Sharing this loan with family or friends? Split the EMI equally, by percentage or by amount, and see who still has to pay you.</p>
          <button class="nx-btn sm" type="button" (click)="edit()">Split this loan</button>
        }
      }
    </section>
  `,
  styles: `
    section { display: flex; flex-direction: column; gap: 10px; }
    .nx-btn.sm { height: 38px; padding: 0 14px; font-size: 13.5px; }
    header { display: flex; justify-content: space-between; align-items: center; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; display: flex; gap: 6px; align-items: center; }
    p { margin: 0; }
    .hint { font-size: 12.5px; color: var(--nx-muted); }
    .err { font-size: 12.5px; color: var(--nx-danger); }
    .ok { color: var(--nx-success); }
    .lnk { display: inline-flex; gap: 5px; align-items: center; align-self: flex-start; background: none; border: 0; padding: 4px 0; color: var(--nx-primary); font: 600 13px var(--nx-font-body); cursor: pointer; }
    .lnk.bad { color: var(--nx-danger); }
    .frow { display: flex; gap: 8px; align-items: center; }
    .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
    .frow input { border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 9px 10px; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); min-width: 0; }
    .nm { flex: 1; min-width: 0; } .you { font-weight: 600; font-size: 14px; }
    .val { display: inline-flex; gap: 4px; align-items: center; font-size: 13px; color: var(--nx-muted); }
    .val input { width: 88px; text-align: right; } .eq { font-variant-numeric: tabular-nums; }
    .x { width: 30px; height: 30px; flex: none; display: grid; place-items: center; background: none; border: 0; color: var(--nx-muted); font-size: 17px; padding: 0; }
    button.x { cursor: pointer; }
    .stop { display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
    .bar { display: flex; gap: 2px; height: 10px; border-radius: 999px; overflow: hidden; }
    .bar i { flex-basis: 0; }
    .sum { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px; font-size: 13px; } .sum b { font-size: 17px; } .sum small { margin-left: auto; color: var(--nx-muted); }
    .row { display: flex; gap: 10px; align-items: center; }
    .av { width: 36px; height: 36px; border-radius: 50%; color: #fff; display: grid; place-items: center; font-weight: 700; flex: none; }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 14px; } .body b { overflow-wrap: anywhere; }
    .body small, .pr small { font-size: 12px; color: var(--nx-muted); } .body small.ok { color: var(--nx-success); } .body small.nx-due { color: var(--nx-danger); }
    .pay { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 10px; border-radius: 14px; background: var(--nx-surface-2); }
    .pay .nx-field { min-width: 0; }
    details { font-size: 13px; } summary { color: var(--nx-primary); font-weight: 600; cursor: pointer; padding: 4px 0; }
    .pr { display: flex; gap: 8px; align-items: center; padding: 6px 0; border-top: 1px solid var(--nx-line); } .pr span { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  `,
})
export class LoanSplitComponent {
  private readonly svc = inject(PoliciesService);
  private readonly toast = inject(ToastService);
  readonly loan = input.required<Loan>();

  readonly methods: ReadonlyArray<{ key: LoanSplitMethod; label: string }> = [
    { key: 'equal', label: 'Equally' },
    { key: 'percent', label: 'By %' },
    { key: 'amount', label: 'By amount' },
  ];
  readonly today = todayIso();
  readonly busy = signal(false);

  readonly split = computed(() => this.loan().split ?? null);
  readonly view = computed(() => (this.split() ? splitView(this.loan(), this.split()!, todayIso()) : null));
  readonly payments = computed(() => [...(this.split()?.payments ?? [])].sort((a, b) => b.paid_on.localeCompare(a.paid_on)));

  // ---- who shares it, and how
  readonly editing = signal(false);
  readonly confirmStop = signal(false);
  readonly tried = signal(false);
  readonly method = signal<LoanSplitMethod>('equal');
  readonly from = signal(this.today);
  readonly rows = signal<FormRow[]>([]);
  readonly equalShares = computed(() => allocate(this.loan().emi_amount, this.rows().map(() => 1)));
  private readonly parsed = computed(() => this.rows().map((r) => ({ id: r.id, name: r.name.trim(), self: r.self, weight: this.method() === 'equal' ? 1 : parseRupees(r.value) })));
  readonly error = computed(() => (this.from() ? splitError(this.method(), this.parsed(), this.loan().emi_amount) : 'Choose the date to share EMIs from.'));
  readonly lostPayments = computed(() => (this.split()?.payments ?? []).filter((p) => !this.rows().some((r) => r.id === p.person_id)).length);

  edit(): void {
    const s = this.split();
    this.tried.set(false);
    this.confirmStop.set(false);
    this.paying.set(null);
    this.method.set(s?.method ?? 'equal');
    this.from.set(s?.from ?? `${todayIso().slice(0, 7)}-01`);
    if (s) {
      const shares = allocate(splitTotal(s.method, this.loan().emi_amount), s.people.map((p) => p.weight));
      this.rows.set(s.people.map((p, i) => ({ id: p.id, name: p.name, self: p.self, value: plain(shares[i]) })));
    } else {
      this.rows.set([
        { id: crypto.randomUUID(), name: 'You', self: true, value: '' },
        { id: crypto.randomUUID(), name: '', self: false, value: '' },
      ]);
    }
    this.editing.set(true);
  }

  /** Changing the method starts from equal shares, which already add up. */
  setMethod(m: LoanSplitMethod): void {
    if (m === this.method()) return;
    this.method.set(m);
    const shares = allocate(splitTotal(m, this.loan().emi_amount), this.rows().map(() => 1));
    this.rows.update((l) => l.map((r, i) => ({ ...r, value: plain(shares[i]) })));
  }

  patch(id: string, p: Partial<FormRow>): void {
    this.rows.update((l) => l.map((r) => (r.id === id ? { ...r, ...p } : r)));
  }

  addRow(): void {
    this.rows.update((l) => [...l, { id: crypto.randomUUID(), name: '', self: false, value: '' }]);
  }

  drop(id: string): void {
    this.rows.update((l) => l.filter((r) => r.id !== id));
  }

  async save(): Promise<void> {
    this.tried.set(true);
    if (this.error()) return;
    const people = this.parsed().map((p) => ({ ...p, weight: p.weight! }));
    const payments = (this.split()?.payments ?? []).filter((p) => people.some((x) => x.id === p.person_id));
    if (await this.store({ method: this.method(), from: this.from(), people, payments }, 'Split saved')) this.editing.set(false);
  }

  async stop(): Promise<void> {
    if (await this.store(null, 'This loan is not split any more')) this.editing.set(false);
  }

  // ---- money received
  readonly paying = signal<string | null>(null);
  readonly amount = signal('');
  readonly paidOn = signal(this.today);

  startPay(s: PersonShare): void {
    this.amount.set(plain(s.balance > 0 ? s.balance : s.emi));
    this.paidOn.set(todayIso());
    this.paying.set(s.person.id);
  }

  async savePay(s: PersonShare): Promise<void> {
    const split = this.split();
    const amount = parseRupees(this.amount());
    if (!split || !amount || !this.paidOn()) {
      await this.toast.show('Enter the amount and the date.', 'info');
      return;
    }
    const p: LoanSplitPayment = { id: crypto.randomUUID(), person_id: s.person.id, paid_on: this.paidOn(), amount };
    if (await this.store({ ...split, payments: [...split.payments, p] }, `${formatInr(amount)} received from ${s.person.name}`)) this.paying.set(null);
  }

  async removePay(p: LoanSplitPayment): Promise<void> {
    const split = this.split();
    if (split) await this.store({ ...split, payments: split.payments.filter((x) => x.id !== p.id) }, 'Payment deleted');
  }

  private async store(split: LoanSplit | null, done: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await this.svc.saveSplit(this.loan().id, split);
      await this.toast.show(done, 'success');
      return true;
    } catch (e) {
      await this.toast.error(e);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  // ---- display
  status(s: PersonShare): string {
    if (s.balance > 0) return `Owes you ${formatInr(s.balance)}`;
    return s.balance < 0 ? `Paid ${formatInr(-s.balance)} ahead` : s.due ? 'Paid up' : 'Nothing due yet';
  }

  nameOf(p: LoanSplitPayment): string {
    return this.split()?.people.find((x) => x.id === p.person_id)?.name ?? 'Someone';
  }

  color(i: number): string {
    return COLORS[i % COLORS.length];
  }

  date(iso: string): string {
    return longDate(iso);
  }
}
