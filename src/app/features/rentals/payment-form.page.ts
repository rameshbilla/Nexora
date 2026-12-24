import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { allocatePayment } from '../../shared/domain/rentals';
import { RentPaymentMode } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { InrPipe } from '../../shared/ui/pipes';
import { PAYMENT_MODES, rupeesInput } from './rental-labels';
import { RentalsService } from './rentals.service';

const UPI_APPS = ['Google Pay', 'PhonePe', 'Paytm', 'BHIM', 'Amazon Pay', 'Bank app', 'Other'];

/**
 * Record rent received. "Received" entries (cash, or money already seen in the account) count at once.
 * "UPI / bank reference" entries keep the transaction details and wait for the owner to verify them.
 * No bank password, UPI PIN or OTP is ever asked for.
 */
@Component({
  selector: 'nx-rent-payment-form',
  imports: [IonContent, IonIcon, BackHeaderComponent, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Record rent" [fallback]="agreement() ? '/rentals/agreement/' + agreement() : '/rentals'" />
      <main class="nx-page">
        @if (a(); as ag) {
          <section class="nx-card who">
            <b>{{ svc.unitLabel(ag.unit_id) }}</b>
            <span class="nx-muted small">{{ svc.tenantNames(ag.id) }} · outstanding <b class="nx-due">{{ bal().outstanding | inr }}</b>@if (bal().unallocated) { · advance {{ bal().unallocated | inr }} }</span>
          </section>

          <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
            <div class="nx-segment" role="tablist" aria-label="How it was paid">
              <button type="button" role="tab" [class.active]="entry() === 'manual'" [attr.aria-selected]="entry() === 'manual'" (click)="setEntry('manual')">Received</button>
              <button type="button" role="tab" [class.active]="entry() === 'reference'" [attr.aria-selected]="entry() === 'reference'" (click)="setEntry('reference')">UPI / bank reference</button>
            </div>
            <p class="rn-note"><ion-icon name="shield-checkmark-outline"></ion-icon>
              <span>{{ entry() === 'manual'
                ? 'Use this for money you have in hand or already see in your account. It counts straight away.'
                : 'Save the transaction ID the tenant shares. It counts only after you check your bank or UPI app and mark it verified. Nexora never asks for bank passwords, UPI PINs or OTPs.' }}</span></p>

            <div class="nx-grid-2">
              <div class="nx-field"><label for="pm-amt">Amount (₹)</label><input id="pm-amt" inputmode="decimal" [value]="amount()" (input)="amount.set($any($event.target).value)" /></div>
              <div class="nx-field"><label for="pm-date">Paid on</label><input id="pm-date" type="date" [value]="date()" (change)="date.set($any($event.target).value)" /></div>
            </div>
            <div class="rn-chips">
              @if (bal().outstanding) { <button type="button" (click)="amount.set(rupees(bal().outstanding))">All due {{ bal().outstanding | inr }}</button> }
              <button type="button" (click)="amount.set(rupees(ag.monthly_rent))">One period {{ ag.monthly_rent | inr }}</button>
            </div>

            @if (tenants().length) {
              <div class="nx-field"><label for="pm-ten">Paid by</label>
                <select id="pm-ten" [value]="tenantId()" (change)="pickTenant($any($event.target).value)">
                  <option value="">Not one tenant / someone else</option>
                  @for (t of tenants(); track t.link.id) { <option [value]="t.link.tenant_id" [selected]="t.link.tenant_id === tenantId()">{{ t.tenant?.full_name }}</option> }
                </select></div>
            }

            <fieldset class="rn-group"><legend>Mode</legend>
              <div class="rn-chips wrap" role="radiogroup" aria-label="Payment mode">
                @for (m of modes(); track m.key) {
                  <button type="button" role="radio" [class.on]="mode() === m.key" [attr.aria-checked]="mode() === m.key" (click)="mode.set(m.key)">{{ m.label }}</button>
                }
              </div>
            </fieldset>

            @if (entry() === 'reference') {
              <div class="nx-field"><label for="pm-ref">UPI / bank reference ID (UTR)</label><input id="pm-ref" maxlength="60" autocomplete="off" [value]="ref()" (input)="ref.set($any($event.target).value)" placeholder="e.g. 4321 9876 5432" /></div>
              <div class="nx-grid-2">
                @if (mode() === 'upi') {
                  <div class="nx-field"><label for="pm-app">UPI app</label>
                    <select id="pm-app" [value]="upiApp()" (change)="upiApp.set($any($event.target).value)">
                      <option value="">—</option>@for (u of upiApps; track u) { <option [value]="u">{{ u }}</option> }
                    </select></div>
                }
                <div class="nx-field"><label for="pm-bank">Bank (optional)</label><input id="pm-bank" maxlength="60" [value]="bank()" (input)="bank.set($any($event.target).value)" /></div>
              </div>
              <div class="nx-grid-2">
                <div class="nx-field"><label for="pm-payer">Payer name</label><input id="pm-payer" maxlength="120" [value]="payer()" (input)="payer.set($any($event.target).value)" /></div>
                <div class="nx-field"><label for="pm-txd">Transaction date</label><input id="pm-txd" type="date" [value]="txnDate()" (change)="txnDate.set($any($event.target).value)" /></div>
              </div>
            } @else {
              <div class="nx-field"><label for="pm-by">Received by (optional)</label><input id="pm-by" maxlength="80" [value]="receivedBy()" (input)="receivedBy.set($any($event.target).value)" placeholder="e.g. Me, caretaker" /></div>
              @if (mode() !== 'cash') {
                <div class="nx-field"><label for="pm-ref2">Reference (optional)</label><input id="pm-ref2" maxlength="60" [value]="ref()" (input)="ref.set($any($event.target).value)" /></div>
              }
            }

            <div class="nx-field"><label for="pm-notes">Notes (optional)</label><textarea id="pm-notes" rows="2" maxlength="1000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>

            @if (plan(); as p) {
              <section class="nx-card pv" aria-label="Where this goes">
                <b>{{ entry() === 'manual' ? 'This payment will pay' : 'Once verified, this will pay' }}</b>
                @for (x of p.rows; track x.label) { <div class="pr"><span>{{ x.label }}</span><b>{{ x.amount | inr }}</b></div> }
                @if (p.left) { <div class="pr"><span>Kept as advance</span><b class="nx-in">{{ p.left | inr }}</b></div> }
              </section>
            }

            @if (error(); as e) { <p class="err" role="alert">{{ e }}</p> }
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : entry() === 'manual' ? 'Save payment' : 'Save for verification' }}</button>
          </form>
        } @else if (!svc.loading()) {
          <p class="nx-muted">Open an agreement to record rent.</p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .who { display: flex; flex-direction: column; gap: 4px; }
    .small { font-size: 12.5px; }
    .pv { display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
    .pr { display: flex; justify-content: space-between; gap: 8px; }
  `,
})
export class RentPaymentFormPage {
  protected readonly svc = inject(RentalsService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);

  /** ?agreement= */
  readonly agreement = input<string>();
  protected readonly upiApps = UPI_APPS;

  protected readonly a = computed(() => (this.agreement() ? this.svc.agreement(this.agreement()!) : undefined));
  protected readonly bal = computed(() => this.svc.balance(this.agreement() ?? ''));
  protected readonly tenants = computed(() => (this.agreement() ? this.svc.tenantLinks(this.agreement()!).filter(t => t.current) : []));

  protected readonly entry = signal<'manual' | 'reference'>('manual');
  protected readonly amount = signal('');
  protected readonly date = signal(todayIso());
  protected readonly tenantId = signal('');
  protected readonly mode = signal<RentPaymentMode>('cash');
  protected readonly ref = signal('');
  protected readonly bank = signal('');
  protected readonly upiApp = signal('');
  protected readonly payer = signal('');
  protected readonly txnDate = signal(todayIso());
  protected readonly receivedBy = signal('');
  protected readonly notes = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private filled = false;

  protected readonly modes = computed(() => (this.entry() === 'reference' ? PAYMENT_MODES.filter(m => m.key !== 'cash' && m.key !== 'cheque') : PAYMENT_MODES));

  /** Preview of the allocation, oldest rent first. */
  protected readonly plan = computed(() => {
    const amt = parseRupees(this.amount());
    const id = this.agreement();
    if (!amt || !id) return null;
    const open = this.svc.dueViews(id).filter(v => v.due.status === 'open' && v.outstanding > 0);
    const r = allocatePayment(amt, open.map(v => ({ id: v.due.id, due_date: v.due.due_date, outstanding: v.outstanding })));
    const label = (dueId: string) => {
      const d = open.find(v => v.due.id === dueId)!.due;
      return new Date(d.period_start + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) + ' rent';
    };
    return { rows: r.allocations.map(x => ({ label: label(x.due_id), amount: x.amount })), left: r.unallocated };
  });

  constructor() {
    void this.svc.load();
    effect(() => {
      const a = this.a();
      if (!a || this.filled) return;
      this.filled = true;
      const out = this.svc.balance(a.id).outstanding;
      this.amount.set(rupeesInput(out || a.monthly_rent));
      const t = this.tenants();
      const primary = t.find(x => x.link.is_primary) ?? t[0];
      if (primary) this.pickTenant(primary.link.tenant_id);
    });
  }

  protected rupees(p: number): string { return rupeesInput(p); }

  protected setEntry(e: 'manual' | 'reference'): void {
    this.entry.set(e);
    if (e === 'reference' && (this.mode() === 'cash' || this.mode() === 'cheque')) this.mode.set('upi');
  }

  protected pickTenant(id: string): void {
    this.tenantId.set(id);
    const name = this.svc.tenant(id)?.full_name;
    if (name && !this.payer()) this.payer.set(name);
  }

  protected async save(): Promise<void> {
    const id = this.agreement();
    if (!id) return;
    this.error.set(null);
    this.busy.set(true);
    try {
      const reference = this.entry() === 'reference';
      await this.svc.recordPayment({
        agreement_id: id, tenant_id: this.tenantId() || null, payment_date: this.date(), amount: parseRupees(this.amount()) ?? 0,
        payment_mode: this.mode(), entry_type: this.entry(), received_by: reference ? '' : this.receivedBy().trim(),
        txn_reference: this.ref().trim(), bank_name: reference ? this.bank().trim() : '', upi_app: reference && this.mode() === 'upi' ? this.upiApp() : '',
        txn_date: reference ? this.txnDate() || null : null, payer_name: this.payer().trim(), notes: this.notes().trim(),
      });
      void this.toast.show(reference ? `Saved. Verify ${formatInr(parseRupees(this.amount()) ?? 0)} once you see it in your bank.` : 'Payment recorded', 'success');
      void this.nav.navigateBack(['/rentals/agreement', id]);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not save the payment.');
    } finally {
      this.busy.set(false);
    }
  }
}
