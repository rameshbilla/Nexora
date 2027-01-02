import { ChangeDetectionStrategy, Component, computed, Directive, inject, input, OnInit, output, signal } from '@angular/core';
import { IonRouterOutlet, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { CHIT_PAY_LABEL, ChitDueRow, ChitPayMode, monthName } from '../../shared/domain/chit-group';
import { todayIso } from '../../shared/domain/day-math';
import { parseRupees } from '../../shared/domain/money';
import { goBack } from '../../shared/ui/go-back';
import { InrPipe } from '../../shared/ui/pipes';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { ChitGroupsService } from './chit-groups.service';

/** What every owner screen of chit groups needs: the data, and one action at a time with its message. */
@Directive()
export abstract class ChitScreen {
  readonly svc = inject(ChitGroupsService);
  protected readonly toast = inject(ToastService);
  protected readonly nav = inject(NavController);
  private readonly outlet = inject(IonRouterOutlet, { optional: true });
  readonly today = todayIso();
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly month = monthName;

  constructor() {
    void this.svc.load();
  }
  async refresh(ev: Event): Promise<void> {
    await this.svc.load();
    await (ev.target as unknown as { complete(): Promise<void> }).complete();
  }
  /** Runs one change; the server's message is shown on the screen when it is refused. */
  protected async act(fn: () => Promise<unknown>, done?: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
      if (done) void this.toast.show(done, 'success');
      return true;
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not save. Please try again.');
      return false;
    } finally {
      this.busy.set(false);
    }
  }
  protected back(fallback: string): Promise<void> {
    return goBack(this.outlet, this.nav, fallback);
  }
  val(ev: Event): string {
    return (ev.target as HTMLInputElement).value;
  }
  on(ev: Event): boolean {
    return (ev.target as HTMLInputElement).checked;
  }
}

/** Records money received from a member for one month. */
@Component({
  selector: 'nx-chit-pay',
  imports: [FinSheetComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nx-fin-sheet title="Record payment" (closed)="closed.emit()">
      <p class="t" data-no-count>{{ row().member.full_name }} · {{ name(row().cycle.month) }} · <b>{{ row().left | inr }}</b> left to pay@if (row().dividend) { (after {{ row().dividend | inr }} dividend) }</p>
      <div class="nx-grid-2">
        <div class="nx-field"><label for="cp-amt">Amount (₹)</label><input id="cp-amt" inputmode="decimal" [value]="amount()" (input)="amount.set($any($event.target).value)" /></div>
        <div class="nx-field"><label for="cp-date">Received on</label><input id="cp-date" type="date" [max]="today" [value]="date()" (input)="date.set($any($event.target).value)" /></div>
        <div class="nx-field"><label for="cp-how">Method</label><select id="cp-how" (change)="method.set($any($event.target).value)">@for (m of methods; track m.key) { <option [value]="m.key" [selected]="m.key === method()">{{ m.label }}</option> }</select></div>
        <div class="nx-field"><label for="cp-ref">Reference</label><input id="cp-ref" maxlength="60" [value]="ref()" (input)="ref.set($any($event.target).value)" /></div>
      </div>
      <div class="nx-field"><label for="cp-note">Notes for yourself (optional)</label><input id="cp-note" maxlength="500" [value]="notes()" (input)="notes.set($any($event.target).value)" /></div>
      @if (problem(); as e) { <p class="bad" role="alert">{{ e }}</p> }
      <button class="nx-btn" type="button" (click)="save()" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save payment' }}</button>
      <p class="t small">The member can download a receipt if they have a login. A wrong payment can be reversed, not edited.</p>
    </nx-fin-sheet>
  `,
  styles: `.t { margin: 0; font-size: 14px; } .small { font-size: 12.5px; color: var(--nx-muted); } .bad { margin: 0; color: var(--nx-danger); font-size: 13.5px; }`,
})
export class ChitPayComponent implements OnInit {
  private readonly svc = inject(ChitGroupsService);
  private readonly toast = inject(ToastService);
  readonly row = input.required<ChitDueRow>();
  readonly closed = output<void>();
  readonly today = todayIso();
  readonly name = monthName;
  readonly methods = (Object.keys(CHIT_PAY_LABEL) as ChitPayMode[]).map((key) => ({ key, label: CHIT_PAY_LABEL[key] }));
  readonly amount = signal('');
  readonly date = signal(this.today);
  readonly method = signal<ChitPayMode>('upi');
  readonly ref = signal('');
  readonly notes = signal('');
  readonly busy = signal(false);
  readonly problem = signal<string | null>(null);
  /** Made once, so pressing Save again after a lost answer does not record it twice. */
  private id = '';

  ngOnInit(): void {
    this.amount.set(String(this.row().left / 100));
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    const amount = parseRupees(this.amount());
    if (!amount || amount <= 0) return this.problem.set('Enter the amount received.');
    if (amount > this.row().left) return this.problem.set('That is more than is left for this month. Record the rest against another month.');
    this.busy.set(true);
    this.problem.set(null);
    this.id ||= crypto.randomUUID();
    try {
      await this.svc.savePayment({ id: this.id, member_id: this.row().member.id, cycle_id: this.row().cycle.id, amount, paid_on: this.date(), method: this.method(), reference: this.ref().trim(), notes: this.notes().trim() });
      void this.toast.show('Payment recorded', 'success');
      this.closed.emit();
    } catch (e) {
      this.problem.set(e instanceof Error && e.message ? e.message : 'Could not save. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}

/** A sheet that asks for a reason before something that cannot be undone. */
@Component({
  selector: 'nx-chit-reason',
  imports: [FinSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nx-fin-sheet [title]="title()" (closed)="closed.emit()">
      <p class="t">{{ text() }}</p>
      <div class="nx-field"><label for="cr-why">Reason</label><input id="cr-why" maxlength="300" [value]="why()" (input)="why.set($any($event.target).value)" /></div>
      @if (error(); as e) { <p class="bad" role="alert">{{ e }}</p> }
      <div class="nx-grid-2"><button class="nx-btn outline" type="button" (click)="closed.emit()">Cancel</button>
        <button class="nx-btn danger" type="button" [disabled]="busy() || !ready()" (click)="confirmed.emit(why().trim())">{{ busy() ? 'Please wait…' : action() }}</button></div>
    </nx-fin-sheet>
  `,
  styles: `.t { margin: 0; font-size: 14px; line-height: 1.5; } .bad { margin: 0; color: var(--nx-danger); font-size: 13.5px; } .danger { height: 44px; font-size: 15px; }`,
})
export class ChitReasonComponent {
  readonly title = input.required<string>();
  readonly text = input.required<string>();
  readonly action = input.required<string>();
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly confirmed = output<string>();
  readonly closed = output<void>();
  readonly why = signal('');
  readonly ready = computed(() => this.why().trim().length >= 5);
}
