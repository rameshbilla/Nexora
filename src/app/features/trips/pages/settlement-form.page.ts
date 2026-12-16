import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { pairOutstanding } from '../../../shared/domain/trip/balances';
import { convert, currencyDecimals, parseAmount, parseRate } from '../../../shared/domain/trip/money';
import { PAYMENT_METHODS, PaymentMethod } from '../../../shared/models/trips';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { TripStore } from '../state/trip.store';
import { tripErrorMessage } from '../ui/errors';
import { fromLocalInput, stampNow, toInput, toLocalInput } from '../ui/format';
import { CURRENCIES } from './trip-form.page';

@Component({
  selector: 'nx-settlement-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="reverse() ? 'Reverse settlement' : 'Record a payment'" [fallback]="'/trips/' + id() + '/settle'" />
      <main class="nx-page">
        <p class="nx-muted intro">Record money one member paid another to settle up. It is not a trip expense, and Nexora does not move money.</p>
        <form class="nx-card nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="pair">
            <div class="nx-field"><label for="sf-from">Paid by</label>
              <select id="sf-from" (change)="from.set($any($event.target).value)" [disabled]="!!reverse()">
                @for (m of s.members(); track m.id) { <option [value]="m.id" [selected]="m.id === from()" [disabled]="m.status === 'removed' && m.id !== from()">{{ s.name(m.id) }}</option> }
              </select></div>
            <ion-icon name="arrow-forward" class="arrow" aria-hidden="true"></ion-icon>
            <div class="nx-field"><label for="sf-to">Paid to</label>
              <select id="sf-to" (change)="to.set($any($event.target).value)" [disabled]="!!reverse()">
                @for (m of s.members(); track m.id) { <option [value]="m.id" [selected]="m.id === to()" [disabled]="m.status === 'removed' && m.id !== to()">{{ s.name(m.id) }}</option> }
              </select></div>
          </div>
          @if (from() === to()) { <span class="err">Choose two different people.</span> }
          @else if (outstanding() > 0) { <span class="nx-muted small">{{ s.name(from()) }} owes {{ s.name(to()) }} {{ s.money(outstanding()) }} in the current suggestions. Partial payments are fine.</span> }

          <div class="amount">
            <div class="nx-field"><label for="sf-amt">Amount</label><input id="sf-amt" inputmode="decimal" [value]="amountText()" (input)="amountText.set($any($event.target).value)" placeholder="0" /></div>
            <div class="nx-field"><label for="sf-cur">Currency</label>
              <select id="sf-cur" (change)="currency.set($any($event.target).value)">
                @for (c of currencies(); track c) { <option [value]="c" [selected]="c === currency()">{{ c }}</option> }
              </select></div>
          </div>
          @if (tried() && amount() === null) { <span class="err">Enter a valid amount.</span> }
          @if (foreign()) {
            <div class="nx-field"><label for="sf-rate">1 {{ currency() }} = ? {{ s.currency() }}</label><input id="sf-rate" inputmode="decimal" [value]="rateText()" (input)="rateText.set($any($event.target).value)" />
              @if (base() !== null) { <span class="nx-muted small">= {{ s.money(base()!) }}</span> }</div>
          }
          @if (base() !== null && outstanding() > 0 && base()! > outstanding()) { <span class="warn small">This is more than the suggested {{ s.money(outstanding()) }}. The extra will make {{ s.name(to()) }} owe {{ s.name(from()) }}.</span> }

          <div class="nx-grid-2">
            <div class="nx-field"><label for="sf-method">Method</label>
              <select id="sf-method" (change)="method.set($any($event.target).value)">
                @for (pm of methods; track pm.value) { <option [value]="pm.value" [selected]="pm.value === method()">{{ pm.label }}</option> }
              </select></div>
            <div class="nx-field"><label for="sf-when">Paid on</label><input id="sf-when" type="date" [value]="paidAt().slice(0, 10)" (change)="paidAt.set($any($event.target).value ? $any($event.target).value + paidAt().slice(10) : '')" /></div>
          </div>
          <div class="nx-field"><label for="sf-ref">Transaction reference (optional)</label><input id="sf-ref" [value]="reference()" (input)="reference.set($any($event.target).value)" maxlength="100" placeholder="UPI / bank reference" /></div>
          <div class="nx-field"><label for="sf-note">Note (optional)</label><input id="sf-note" [value]="note()" (input)="note.set($any($event.target).value)" maxlength="500" /></div>
          <label class="file" for="sf-proof"><ion-icon name="attach-outline"></ion-icon><span>{{ proof()?.name ?? 'Attach payment proof (screenshot or PDF)' }}</span>
            <input id="sf-proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden (change)="pick($event)" /></label>

          @if (canConfirm()) {
            <label class="chk"><input type="checkbox" [checked]="received()" (change)="received.set($any($event.target).checked)" />
              <span>{{ s.me()?.id === to() ? 'I received this money' : 'Confirm on behalf of ' + s.name(to()) + ' (guest)' }}</span></label>
          } @else {
            <p class="nx-muted small pend"><ion-icon name="time-outline"></ion-icon> {{ s.name(to()) }} will be asked to confirm. It counts in balances only after they confirm.</p>
          }
          <button class="nx-btn" type="submit" [disabled]="busy() || from() === to()">{{ busy() ? 'Saving…' : 'Save payment' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    .intro { margin: 0; font-size: 13px; }
    .pair { display: grid; grid-template-columns: 1fr auto 1fr; gap: 6px; align-items: end; }
    .arrow { margin-bottom: 14px; color: var(--nx-primary); }
    .amount { display: grid; grid-template-columns: 1fr 96px; gap: 8px; }
    .amount input { font: 600 20px var(--nx-font-display); }
    .small { font-size: 12px; }
    .err { color: var(--nx-danger); font-size: 12.5px; }
    .warn { color: var(--nx-warning); }
    .file { display: flex; gap: 10px; align-items: center; color: var(--nx-primary); font-size: 13.5px; cursor: pointer; }
    .chk { display: flex; gap: 10px; align-items: center; font-size: 14px; }
    .chk input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .pend { display: flex; gap: 6px; align-items: flex-start; margin: 0; }
  `,
})
export class SettlementFormPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  // Query parameters (prefill from a suggestion or a member).
  readonly fromQ = input<string | undefined>(undefined, { alias: 'from' });
  readonly toQ = input<string | undefined>(undefined, { alias: 'to' });
  readonly amountQ = input<string | undefined>(undefined, { alias: 'amount' });
  readonly reverse = input<string | undefined>();

  readonly methods = PAYMENT_METHODS;
  readonly from = signal('');
  readonly to = signal('');
  readonly amountText = signal('');
  readonly currency = signal('INR');
  readonly rateText = signal('');
  readonly method = signal<PaymentMethod>('upi');
  readonly paidAt = signal(toLocalInput());
  readonly reference = signal('');
  readonly note = signal('');
  readonly proof = signal<File | null>(null);
  readonly received = signal(true);
  readonly tried = signal(false);
  readonly busy = signal(false);

  readonly currencies = computed(() => [...new Set([this.s.currency(), ...CURRENCIES])]);
  readonly foreign = computed(() => this.currency() !== this.s.currency());
  readonly amount = computed(() => parseAmount(this.amountText(), this.currency()));
  readonly base = computed(() => {
    const a = this.amount();
    if (a === null) return null;
    if (!this.foreign()) return a;
    try {
      parseRate(this.rateText());
      return convert(a, this.rateText().trim(), this.currency(), this.s.currency());
    } catch {
      return null;
    }
  });
  readonly outstanding = computed(() => pairOutstanding(this.s.suggestions(), this.from(), this.to()));
  readonly canConfirm = computed(() => {
    const to = this.s.member(this.to());
    return to?.id === this.s.me()?.id || (this.s.isAdmin() && !!to && !to.user_id);
  });

  async ngOnInit(): Promise<void> {
    await this.s.open(this.id());
    this.currency.set(this.s.currency());
    const active = this.s.activeMembers();
    const rev = this.reverse() ? this.s.settlements().find((x) => x.id === this.reverse()) : undefined;
    if (rev) {
      this.from.set(rev.to_member_id);
      this.to.set(rev.from_member_id);
      this.currency.set(rev.currency);
      this.amountText.set(toInput(rev.amount, currencyDecimals(rev.currency)));
      this.rateText.set(rev.fx_rate === '1' ? '' : String(Number(rev.fx_rate)));
      this.note.set('Reversal of an earlier settlement');
      return;
    }
    const me = this.s.me()?.id ?? active[0]?.id ?? '';
    this.from.set(this.fromQ() ?? (this.toQ() === me ? (active.find((m) => m.id !== me)?.id ?? '') : me));
    this.to.set(this.toQ() ?? this.s.suggestions().find((t) => t.from === this.from())?.to ?? active.find((m) => m.id !== this.from())?.id ?? '');
    const amt = Number(this.amountQ());
    const preset = Number.isSafeInteger(amt) && amt > 0 ? amt : this.outstanding();
    if (preset > 0) this.amountText.set(toInput(preset, currencyDecimals(this.s.currency())));
  }

  pick(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    if (f && f.size > 10 * 1024 * 1024) {
      void this.toast.show('Files must be 10 MB or smaller.', 'error');
      return;
    }
    this.proof.set(f);
  }

  async save() {
    this.tried.set(true);
    const amount = this.amount();
    if (amount === null || amount <= 0 || this.from() === this.to()) return;
    if (this.foreign() && this.base() === null) {
      await this.toast.show('Enter a valid exchange rate.', 'error');
      return;
    }
    const paidAt = fromLocalInput(stampNow(this.paidAt()));
    if (!paidAt) {
      await this.toast.show('Enter when the money was paid.', 'error');
      return;
    }
    this.busy.set(true);
    try {
      let proofPath: string | null = null;
      if (this.proof()) proofPath = (await this.s.uploadProof(this.proof()!)).path;
      const r = await this.s.recordSettlement({
        fromMemberId: this.from(),
        toMemberId: this.to(),
        amount,
        currency: this.currency(),
        fxRate: this.foreign() ? this.rateText().trim() : '1',
        method: this.method(),
        paidAt,
        reference: this.reference() || null,
        note: this.note(),
        proofPath,
        markReceived: this.canConfirm() && this.received(),
        reversesId: this.reverse() ?? null,
      });
      await this.toast.show(
        r.kind === 'queued' ? 'Saved offline. It will sync when you are back online.' : r.status === 'completed' ? 'Payment recorded. Balances updated.' : `Saved. Waiting for ${this.s.name(this.to())} to confirm.`,
        'success',
      );
      await this.router.navigate(['/trips', this.id(), 'settle'], { replaceUrl: true });
    } catch (e) {
      await this.toast.show(tripErrorMessage(e, 'Could not save the payment.'), 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
