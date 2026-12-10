import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { cleanPhone, suggestedNumber } from '../../shared/domain/balance-enquiry';
import { formatInr } from '../../shared/domain/money';
import { BankAccount } from '../../shared/models/domain';
import { SmsImportService } from '../messages/sms-import.service';
import { FinanceService } from './finance.service';

const NUMBERS_KEY = 'nx.balanceCall';
/** Stop waiting for the bank's reply after this long. */
const WAIT_MS = 5 * 60_000;

function savedNumbers(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(NUMBERS_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * Free balance check: a missed call to the bank's balance-enquiry number from the registered
 * mobile; the bank replies by SMS and Nexora reads the balance from it. The dialler opens with the
 * number filled in: the user places the call. The number is kept on this phone only.
 */
@Component({
  selector: 'nx-balance-check',
  imports: [IonIcon, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!open()) {
      <button type="button" class="chip" (click)="open.set(true)"><ion-icon name="call-outline"></ion-icon> Check balance</button>
    } @else {
      <div class="panel">
        <label class="lbl" [for]="'bc-' + account().id">{{ account().bank_name }} missed-call balance number</label>
        <div class="row">
          <input [id]="'bc-' + account().id" type="tel" inputmode="tel" maxlength="16" [(ngModel)]="number" placeholder="Bank's balance enquiry number" />
          <a class="nx-btn sm" [class.off]="!valid()" [attr.href]="valid() ? 'tel:' + valid() : null" (click)="called($event)"><ion-icon name="call-outline"></ion-icon> Call</a>
        </div>
        <p class="note">
          @if (!suggested()) { We don't have a number for this bank. Find "missed call balance" on your bank's website or app. }
          @else { Number from public lists; check it with your bank if unsure. }
          Call from the mobile number registered with this account. The call ends by itself and is free; the bank sends your balance by SMS.
        </p>
        @if (!smsOn()) {
          <p class="note warn"><ion-icon name="alert-circle-outline"></ion-icon> Turn on SMS reading in Nexora so the reply updates your balance automatically.</p>
        }
        @if (waiting()) {
          <p class="status"><ion-icon name="hourglass-outline"></ion-icon> Waiting for your bank's SMS… usually within a minute.
            <button type="button" class="link" (click)="readNow()" [disabled]="sms.running()">I got it</button></p>
        } @else if (updated(); as u) {
          <p class="status ok"><ion-icon name="checkmark-circle-outline"></ion-icon> Bank says {{ u }}</p>
        }
        <button type="button" class="link close" (click)="open.set(false)">Close</button>
      </div>
    }
  `,
  styles: `
    :host { display: block; }
    .chip { display: inline-flex; gap: 5px; align-items: center; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-primary); border-radius: 999px; padding: 5px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .panel { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--nx-line); border-radius: 14px; background: var(--nx-surface); }
    .lbl { font-size: 12.5px; font-weight: 600; color: var(--nx-muted); }
    .row { display: flex; gap: 8px; align-items: center; }
    .row input { flex: 1; min-width: 0; font: 400 15px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 12px; outline: none; }
    .row input:focus { border-color: var(--nx-primary); }
    .row .nx-btn { width: auto; flex: none; height: 42px; padding: 0 16px; text-decoration: none; gap: 6px; }
    .row .nx-btn.off { opacity: .45; pointer-events: none; }
    .note { margin: 0; font-size: 12px; color: var(--nx-muted); }
    .note.warn { color: var(--nx-warning); display: flex; gap: 6px; align-items: center; }
    .status { margin: 0; font-size: 13px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .status.ok { color: var(--nx-success); }
    .link { background: none; border: 0; padding: 0; color: var(--nx-primary); font: 600 12.5px var(--nx-font-body); cursor: pointer; }
    .close { align-self: flex-end; color: var(--nx-muted); }
  `,
})
export class BalanceCheckComponent {
  readonly account = input.required<BankAccount>();
  private readonly finance = inject(FinanceService);
  readonly sms = inject(SmsImportService);
  private readonly toast = inject(ToastService);

  readonly open = signal(false);
  readonly suggested = computed(() => suggestedNumber(this.account()));
  number = '';
  private readonly requestedAt = signal<string | null>(null);
  private readonly smsPermission = signal<string>('unavailable');
  readonly smsOn = computed(() => this.smsPermission() === 'granted');
  private readonly reply = computed(() => this.finance.balanceReplies().get(this.account().id) ?? null);
  /** A reply that arrived after the call. */
  private readonly fresh = computed(() => {
    const r = this.reply();
    const at = this.requestedAt();
    return r && at && r.at >= at ? r : null;
  });
  readonly waiting = computed(() => this.requestedAt() !== null && !this.fresh());
  readonly updated = computed(() => {
    const r = this.fresh();
    return r ? formatInr(r.balance) : null;
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const a = this.account();
      this.number = savedNumbers()[a.id] ?? this.suggested() ?? '';
      void this.sms.permission().then((p) => this.smsPermission.set(p), () => undefined);
    });
    effect(() => {
      const r = this.fresh();
      if (r) void this.toast.show(`${this.account().bank_name} balance updated: ${formatInr(r.balance)}`, 'success');
    });
  }

  valid(): string | null {
    return cleanPhone(this.number);
  }

  called(ev: Event): void {
    const n = this.valid();
    if (!n) {
      ev.preventDefault();
      return;
    }
    const all = savedNumbers();
    all[this.account().id] = n;
    localStorage.setItem(NUMBERS_KEY, JSON.stringify(all));
    // Android SMS times can be a little early; allow a minute of slack.
    this.requestedAt.set(new Date(Date.now() - 60_000).toISOString());
    setTimeout(() => {
      if (this.waiting()) this.requestedAt.set(null);
    }, WAIT_MS);
  }

  async readNow(): Promise<void> {
    await this.sms.importNew().catch(() => undefined);
    if (this.waiting()) await this.toast.show("No balance SMS found yet. Wait a little and try again.", 'info');
  }
}
