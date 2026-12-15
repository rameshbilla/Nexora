import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BILL_STATUS_LABEL } from '../../shared/domain/bill-status';
import { BILL_TYPES } from '../../shared/domain/catalog';
import { relativeDue, toIsoDate } from '../../shared/domain/dates';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { MatchCandidate } from '../../shared/domain/payment-matching';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe, ShortDatePipe } from '../../shared/ui/pipes';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { refLast4 } from '../../shared/domain/utility-bill';
import { BillsService } from './bills.service';
import { ConsumerNumbersService, seriesKey } from './consumer-numbers.service';
import { UtilityBillsService } from './utility-bills.service';

@Component({
  selector: 'nx-bill-detail',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, EmptyStateComponent, InrPipe, LongDatePipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Bill" fallback="/finance/bills" />
      <main class="nx-page">
        @if (view(); as v) {
          <section class="nx-hero head">
            <span class="lbl">{{ meta().label }} · {{ v.bill.provider }}</span>
            <span class="nx-amount big">{{ v.bill.expected_amount | inr }}</span>
            @if (v.bill.min_due) { <span>Minimum due {{ v.bill.min_due | inr }}</span> }
            <span>{{ v.status === 'paid' ? 'Paid' : due(v.bill.due_date) }} · {{ v.bill.due_date | longDate }}</span>
            <span class="status">{{ statusLabel(v.status) }}</span>
          </section>

          @if (v.bill.bill_type !== 'credit_card') {
            <section class="nx-card biller">
              <div class="brow">
                <span class="bl">
                  <small class="nx-muted">Consumer / account number</small>
                  @if (editingRef()) {
                    <input class="refin" [value]="refDraft()" (input)="refDraft.set($any($event.target).value)" maxlength="30" autocapitalize="characters" placeholder="As printed on your bill" aria-label="Consumer number" />
                  } @else {
                    <b>{{ fullRef() || (v.bill.consumer_ref_last4 ? '••••' + v.bill.consumer_ref_last4 : 'Not added') }}</b>
                  }
                </span>
                @if (editingRef()) {
                  <button class="nx-btn sm" type="button" (click)="saveRef()" [disabled]="busy()">Save</button>
                  <button class="nx-btn sm ghost" type="button" (click)="editingRef.set(false)">Cancel</button>
                } @else {
                  <button class="nx-btn sm ghost" type="button" (click)="startRef()"><ion-icon name="create-outline"></ion-icon> {{ fullRef() || v.bill.consumer_ref_last4 ? 'Edit' : 'Add' }}</button>
                }
              </div>
              <button class="nx-btn outline fetch" type="button" (click)="fetch()" [disabled]="utility.fetching() === v.bill.id">
                <ion-icon name="refresh-outline"></ion-icon> {{ utility.fetching() === v.bill.id ? 'Checking your messages…' : 'Fetch latest bill' }}
              </button>
              <p class="nx-muted small">Reads your biller's SMS and emails for this number. New bills update the amount and due date here and in the calendar; payments from your bank, card or the biller's receipt mark it paid.</p>
            </section>
          }

          @if (v.status !== 'paid') {
            <section class="nx-card">
              <h2>Pay this bill</h2>
              <p class="nx-muted small">Pay in your bank or UPI app as usual. Nexora never handles payments or asks for your PIN. Once paid, confirm it here.</p>

              @if (candidates().length) {
                <h3>Is one of these the payment?</h3>
                <div class="nx-list">
                  @for (c of candidates(); track c.transaction.id) {
                    <div class="nx-row cand">
                      <span class="body"><span class="title">{{ c.transaction.counterparty }}</span><span class="sub">{{ c.transaction.txn_at | shortDate }} · {{ c.reasons.join(', ') }}</span></span>
                      <span class="trail">{{ c.transaction.amount | inr }}</span>
                      <button class="nx-btn sm" type="button" (click)="link(c)" [disabled]="busy()">Yes</button>
                    </div>
                  }
                </div>
              }

              @if (recording()) {
                <form class="nx-form rec" [formGroup]="form" (ngSubmit)="record()" novalidate>
                  <div class="nx-grid-2">
                    <div class="nx-field"><label for="bp-amt">Amount paid (₹)</label><input id="bp-amt" formControlName="amount" inputmode="decimal" />
                      @if (err(); as m) { <span class="err">{{ m }}</span> }</div>
                    <div class="nx-field"><label for="bp-date">Paid on</label><input id="bp-date" type="date" formControlName="date" [max]="today" /></div>
                  </div>
                  <div class="nx-field"><label for="bp-ref">Reference (optional)</label><input id="bp-ref" formControlName="reference" maxlength="40" /></div>
                  <button class="nx-btn" type="submit" [disabled]="busy()">Confirm payment</button>
                </form>
              } @else {
                <button class="nx-btn outline" type="button" (click)="startRecording()">I paid it another way</button>
              }
            </section>
          }

          <section class="nx-card">
            <h2>Payment history</h2>
            @for (p of history(); track p.id) {
              <div class="hist"><span>{{ p.paid_at | shortDate }}{{ p.reference ? ' · ' + p.reference : '' }}</span><b>{{ p.paid_amount | inr }}</b></div>
            } @empty {
              <p class="nx-muted small">No payments recorded yet.</p>
            }
          </section>

          @if (confirmDelete()) {
            <div class="nx-card" role="alertdialog" aria-label="Confirm delete">
              <p>Delete this bill and stop its reminders?</p>
              <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()">Delete</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div>
            </div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete bill</button>
          }
        } @else {
          <nx-empty-state icon="receipt-outline" title="Bill not found" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; gap: 4px; }
    .lbl { opacity: .9; font-size: 14px; }
    .big { font-size: 32px; }
    .status { align-self: flex-start; margin-top: 6px; background: rgba(255,255,255,.18); border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 600; }
    h2 { font-family: var(--nx-font-display); font-size: 16px; margin: 0 0 6px; }
    h3 { font-size: 14px; margin: 14px 0 8px; }
    .small { font-size: 12.5px; margin: 0 0 12px; }
    .cand { box-shadow: none; border: 1px solid var(--nx-line); }
    .rec { margin-top: 12px; }
    .biller .brow { display: flex; align-items: center; gap: 8px; }
    .biller .bl { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .biller .bl b { font-size: 16px; letter-spacing: .02em; overflow-wrap: anywhere; }
    .refin { font: inherit; font-size: 15px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: inherit; }
    .fetch { width: 100%; margin: 12px 0 8px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
    .biller .small { margin: 0; }
    .hist { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--nx-line); font-size: 14px; }
  `,
})
export class BillDetailPage implements OnInit {
  private readonly svc = inject(BillsService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly utility = inject(UtilityBillsService);
  private readonly numbers = inject(ConsumerNumbersService);
  readonly editingRef = signal(false);
  readonly refDraft = signal('');
  /** Full consumer number saved on this phone. */
  readonly fullRef = computed(() => {
    const v = this.view();
    return v ? this.numbers.get(v.bill) : null;
  });
  readonly id = input.required<string>();
  readonly view = computed(() => this.svc.view(this.id()));
  readonly meta = computed(() => BILL_TYPES[this.view()?.bill.bill_type ?? 'other']);
  readonly candidates = computed(() => {
    const v = this.view();
    return v ? this.svc.candidates(v.bill).slice(0, 3) : [];
  });
  readonly history = computed(() => this.svc.history(this.id()));
  readonly busy = signal(false);
  readonly recording = signal(false);
  readonly confirmDelete = signal(false);
  readonly today = toIsoDate(new Date());
  readonly form = inject(NonNullableFormBuilder).group({
    amount: ['', [Validators.required, rupeeAmount]],
    date: [this.today, Validators.required],
    reference: [''],
  });

  ngOnInit(): void {
    void this.svc.load();
    void this.numbers.load();
  }

  startRef(): void {
    const v = this.view();
    this.refDraft.set(this.fullRef() ?? '');
    if (v) this.editingRef.set(true);
  }

  /** Saves the number on the phone; its last 4 digits go on every bill of this biller. */
  async saveRef(): Promise<void> {
    const v = this.view();
    if (!v) return;
    const ref = this.refDraft().trim();
    if (ref && !/^[A-Za-z0-9][A-Za-z0-9 /-]{2,29}$/.test(ref)) {
      await this.toast.show('Enter the number as printed on your bill (letters and digits).', 'error');
      return;
    }
    this.busy.set(true);
    try {
      const last4 = refLast4(ref);
      const oldKey = seriesKey(v.bill);
      if (last4 !== v.bill.consumer_ref_last4) {
        const rows = this.svc.views().filter((x) => seriesKey(x.bill) === oldKey);
        for (const r of rows) await this.svc.update(r.bill.id, { consumer_ref_last4: last4 });
        await this.numbers.set(v.bill, null);
      }
      await this.numbers.set({ ...v.bill, consumer_ref_last4: last4 }, ref || null);
      this.editingRef.set(false);
      await this.toast.show(ref ? 'Consumer number saved' : 'Consumer number removed', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  /** Looks through saved messages for this biller's latest bill and payments. */
  async fetch(): Promise<void> {
    const v = this.view();
    if (!v) return;
    try {
      const r = await this.utility.fetchFor(v.bill);
      if (r.kind === 'updated' || r.kind === 'added') {
        await this.toast.show(`Latest bill: ${formatInr(r.bill.expected_amount)} due ${relativeDue(r.bill.due_date)}`, 'success');
        if (r.bill.id !== v.bill.id) await this.nav.navigateForward(['/finance/bills', r.bill.id]);
      } else if (r.kind === 'paid') {
        await this.toast.show('Payment found: bill marked paid', 'success');
      } else {
        await this.toast.show(this.fullRef() || v.bill.consumer_ref_last4 ? 'No new bill in your messages yet. It updates automatically when the SMS arrives.' : 'Add your consumer number so Nexora can find this biller\'s messages.', 'info');
      }
    } catch (e) {
      await this.toast.error(e);
    }
  }

  due(iso: string) {
    return relativeDue(iso);
  }
  statusLabel(s: keyof typeof BILL_STATUS_LABEL) {
    return BILL_STATUS_LABEL[s];
  }
  err() {
    return errorText(this.form.controls.amount, 'Amount');
  }

  startRecording(): void {
    const v = this.view();
    if (v) this.form.controls.amount.setValue(String((v.bill.expected_amount - v.paidAmount) / 100));
    this.recording.set(true);
  }

  async link(c: MatchCandidate): Promise<void> {
    const v = this.view();
    if (!v) return;
    this.busy.set(true);
    try {
      await this.svc.recordPayment(v.bill, { amount: c.transaction.amount, paidAt: c.transaction.txn_at, reference: c.transaction.reference, transactionId: c.transaction.id });
      await this.toast.show(`Marked ${formatInr(c.transaction.amount)} as paid`, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async record(): Promise<void> {
    this.form.markAllAsTouched();
    const v = this.view();
    if (this.form.invalid || !v) return;
    const f = this.form.getRawValue();
    this.busy.set(true);
    try {
      await this.svc.recordPayment(v.bill, { amount: parseRupees(f.amount)!, paidAt: new Date(`${f.date}T12:00:00`).toISOString(), reference: f.reference.trim() || null, transactionId: null });
      this.recording.set(false);
      await this.toast.show('Payment recorded', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    try {
      await this.svc.remove(this.id());
      await this.toast.show('Bill deleted', 'success');
      await this.nav.navigateBack('/finance/bills');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
