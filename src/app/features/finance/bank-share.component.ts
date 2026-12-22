import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { shareText } from '../../core/native/file-export';
import { BankDetailsService, bankShareText, BankShareDetails, IFSC_RE } from '../../core/security/bank-details.service';
import { CardVaultService } from '../../core/security/card-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { BankAccount } from '../../shared/models/domain';

/**
 * Account number, IFSC and branch of one account, with a Share button (WhatsApp, SMS…) so
 * others can send money to it. Saved on this phone only.
 */
@Component({
  selector: 'nx-bank-share',
  imports: [IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (editing()) {
      <form class="form" (submit)="$event.preventDefault(); save()" novalidate>
        <label>Account holder name<input [value]="holder()" (input)="holder.set($any($event.target).value)" autocomplete="name" /></label>
        <label>Account number<input [value]="number()" (input)="number.set($any($event.target).value)" inputmode="numeric" maxlength="20" [placeholder]="last4() ? 'Ends with ' + last4() : ''" />
          @if (numberError(); as m) { <span class="err">{{ m }}</span> }</label>
        <label>IFSC code<input [value]="ifsc()" (input)="ifsc.set($any($event.target).value.toUpperCase())" maxlength="11" placeholder="HDFC0001234" autocapitalize="characters" />
          @if (ifscError(); as m) { <span class="err">{{ m }}</span> }</label>
        <label>Branch<input [value]="branch()" (input)="branch.set($any($event.target).value)" placeholder="Branch name and city" /></label>
        <p class="note"><ion-icon name="lock-closed-outline"></ion-icon> Saved encrypted on this phone only, never on Nexora's servers.</p>
        <div class="btns">
          <button class="nx-btn sm" type="submit" [disabled]="!valid() || busy()">Save</button>
          <button class="nx-btn sm outline" type="button" (click)="editing.set(false)">Cancel</button>
        </div>
      </form>
    } @else if (details(); as d) {
      <dl class="kv">
        @if (d.holder) { <dt>Name</dt><dd>{{ d.holder }}</dd> }
        <dt>A/c no.</dt><dd class="mono">{{ d.accountNumber }}</dd>
        <dt>IFSC</dt><dd class="mono">{{ d.ifsc }}</dd>
        @if (d.branch) { <dt>Branch</dt><dd>{{ d.branch }}</dd> }
      </dl>
      <div class="btns">
        <button class="nx-btn sm" type="button" (click)="share(d)"><ion-icon name="share-social-outline"></ion-icon> Share</button>
        <button class="nx-btn sm outline" type="button" (click)="copy(d)"><ion-icon name="copy-outline"></ion-icon> Copy</button>
        <button class="nx-btn sm outline" type="button" (click)="edit(d)" aria-label="Edit account details"><ion-icon name="create-outline"></ion-icon></button>
      </div>
    } @else {
      <button class="add" type="button" (click)="edit(null)"><ion-icon name="share-social-outline"></ion-icon> Add account number &amp; IFSC to share</button>
    }
  `,
  styles: `
    :host { display: block; }
    .kv { display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; margin: 0 0 8px; font-size: 13px; }
    .kv dt { color: var(--nx-muted); }
    .kv dd { margin: 0; overflow-wrap: anywhere; }
    .mono { font-variant-numeric: tabular-nums; letter-spacing: .03em; font-weight: 600; }
    .btns { display: flex; gap: 8px; flex-wrap: wrap; }
    .btns .nx-btn { display: inline-flex; gap: 6px; align-items: center; }
    .add { display: inline-flex; gap: 6px; align-items: center; padding: 6px 0; border: 0; background: none; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .form { display: flex; flex-direction: column; gap: 8px; }
    .form label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--nx-muted); }
    .form input { border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); min-width: 0; }
    .err { color: var(--nx-danger); font-size: 11.5px; }
    .note { display: flex; gap: 6px; align-items: center; font-size: 11.5px; color: var(--nx-muted); margin: 0; }
  `,
})
export class BankShareComponent {
  private readonly store = inject(BankDetailsService);
  private readonly cards = inject(CardVaultService);
  private readonly toast = inject(ToastService);
  readonly account = input.required<BankAccount>();
  readonly bankName = input('');

  readonly details = signal<BankShareDetails | null>(null);
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly holder = signal('');
  readonly number = signal('');
  readonly ifsc = signal('');
  readonly branch = signal('');

  /** Debit cards spend from an account: its digits are account_last4. */
  readonly last4 = computed(() => {
    const a = this.account();
    return (a.account_type === 'debit_card' ? a.account_last4 : a.last4) ?? '';
  });
  private readonly digits = computed(() => this.number().replace(/\s/g, ''));
  readonly numberError = computed(() => {
    const d = this.digits();
    if (!d) return null;
    if (!/^\d{9,18}$/.test(d)) return 'Account numbers are 9 to 18 digits';
    if (this.last4() && !d.endsWith(this.last4())) return `This account ends with ${this.last4()}`;
    return null;
  });
  readonly ifscError = computed(() => (this.ifsc() && !IFSC_RE.test(this.ifsc().trim()) ? 'IFSC is 11 characters, like HDFC0001234' : null));
  readonly valid = computed(() => !!this.digits() && !!this.ifsc() && !this.numberError() && !this.ifscError());

  constructor() {
    effect(() => {
      const id = this.account().id;
      this.store.version();
      void this.store.get(id).then((d) => this.details.set(d));
    });
  }

  async edit(d: BankShareDetails | null): Promise<void> {
    const a = this.account();
    // A debit card saved with its account number already has most of it.
    const card = !d && a.account_type === 'debit_card' ? await this.cards.getPublic(a.id).catch(() => null) : null;
    this.holder.set(d?.holder ?? card?.holder ?? a.holder_name ?? '');
    this.number.set(d?.accountNumber ?? card?.accountNumber ?? '');
    this.ifsc.set(d?.ifsc ?? '');
    this.branch.set(d?.branch ?? '');
    this.editing.set(true);
  }

  async save(): Promise<void> {
    if (!this.valid()) return;
    this.busy.set(true);
    try {
      await this.store.save(this.account().id, { holder: this.holder().trim(), accountNumber: this.digits(), ifsc: this.ifsc().trim(), branch: this.branch().trim() });
      this.editing.set(false);
      await this.toast.show('Account details saved on this phone', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async share(d: BankShareDetails): Promise<void> {
    try {
      if ((await shareText(`${this.bankName()} account details`, bankShareText(this.bankName(), d))) === 'copied') await this.toast.show('Account details copied', 'success');
    } catch {
      // Share sheet closed.
    }
  }

  async copy(d: BankShareDetails): Promise<void> {
    await navigator.clipboard.writeText(bankShareText(this.bankName(), d));
    await this.toast.show('Account details copied', 'success');
  }
}
