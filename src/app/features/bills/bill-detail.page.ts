import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { BILL_STATUS_LABEL } from '../../shared/domain/bill-status';
import { BILL_TYPES } from '../../shared/domain/catalog';
import { atNowOn, relativeDue, toIsoDate } from '../../shared/domain/dates';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { MatchCandidate } from '../../shared/domain/payment-matching';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe, ShortDatePipe } from '../../shared/ui/pipes';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { BillsService } from './bills.service';

/** A credit card statement. Household bills are in Bills Manager. */
@Component({
  selector: 'nx-bill-detail',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent, EmptyStateComponent, InrPipe, LongDatePipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Card bill" fallback="/finance/cards" />
      <main class="nx-page">
        @if (view(); as v) {
          <section class="nx-hero head">
            <span class="lbl">{{ meta().label }} · {{ v.bill.provider }}</span>
            <span class="nx-amount big">{{ v.bill.expected_amount | inr }}</span>
            @if (v.bill.min_due) { <span>Minimum due {{ v.bill.min_due | inr }}</span> }
            <span>{{ v.status === 'paid' ? 'Paid' : due(v.bill.due_date) }} · {{ v.bill.due_date | longDate }}</span>
            <span class="status">{{ statusLabel(v.status) }}</span>
          </section>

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
        } @else if (ready()) {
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
    .hist { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--nx-line); font-size: 14px; }
  `,
})
export class BillDetailPage implements OnInit {
  private readonly svc = inject(BillsService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly ready = signal(false);
  readonly view = computed(() => {
    const v = this.svc.view(this.id());
    return v?.bill.bill_type === 'credit_card' ? v : undefined;
  });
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

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    // Household bills open in Bills Manager (older notifications and links point here).
    const v = this.svc.view(this.id());
    if (v && v.bill.bill_type !== 'credit_card') await this.nav.navigateForward(['/bills', this.id()], { replaceUrl: true, animated: false });
    else this.ready.set(true);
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
      await this.svc.recordPayment(v.bill, { amount: parseRupees(f.amount)!, paidAt: atNowOn(f.date), reference: f.reference.trim() || null, transactionId: null });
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
      await this.nav.navigateBack('/finance/cards');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
