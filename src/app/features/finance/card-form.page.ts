import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { CardSecrets, CardVaultService, cardDigits, detectNetwork, expiryValid, formatCardNumber, luhnValid } from '../../core/security/card-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { parseRupees } from '../../shared/domain/money';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { CARD_NETWORKS } from './cards.page';
import { FinanceService } from './finance.service';

@Component({
  selector: 'nx-card-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit card' : kind() === 'debit_card' ? 'Add debit card' : 'Add credit card'" [fallback]="id() ? '/finance/cards/' + id() : '/finance/cards'" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="nx-segment" role="radiogroup" aria-label="Card type">
            <button type="button" role="radio" [attr.aria-checked]="kind() === 'credit_card'" [class.active]="kind() === 'credit_card'" (click)="kind.set('credit_card')">Credit card</button>
            <button type="button" role="radio" [attr.aria-checked]="kind() === 'debit_card'" [class.active]="kind() === 'debit_card'" (click)="kind.set('debit_card')">Debit card</button>
          </div>
          <section class="nx-card nx-form">
            <h2>Card</h2>
            <div class="nx-field"><label for="cf-bank">Bank / issuer</label><input id="cf-bank" [value]="bank()" (input)="bank.set($any($event.target).value)" placeholder="HDFC Bank" maxlength="60" />
              @if (tried() && !bank().trim()) { <span class="err">Enter the bank name.</span> }</div>
            <div class="nx-field"><label for="cf-name">Card name (optional)</label><input id="cf-name" [value]="name()" (input)="name.set($any($event.target).value)" placeholder="Millennia, Amazon Pay, SimplyCLICK…" maxlength="40" /></div>
            <div class="nx-field"><label for="cf-holder">Name on card</label><input id="cf-holder" [value]="holder()" (input)="holder.set($any($event.target).value)" autocomplete="cc-name" maxlength="40" autocapitalize="characters" /></div>
            <div class="nx-field">
              <label for="cf-num">Card number</label>
              <input id="cf-num" [value]="numberView()" (input)="setNumber($any($event.target).value)" inputmode="numeric" autocomplete="cc-number" maxlength="23" [placeholder]="unlockedEdit() || !id() ? '1234 5678 9012 3456' : 'Saved · ends ' + last4Saved() + ' (unlock to change)'" [disabled]="!!id() && !unlockedEdit()" />
              @if (numberError(); as m) { <span class="err">{{ m }}</span> }
            </div>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="cf-exp">Expiry (MM/YY)</label><input id="cf-exp" [value]="expiry()" (input)="setExpiry($any($event.target).value)" inputmode="numeric" autocomplete="cc-exp" maxlength="5" placeholder="08/29" />
                @if (expiry() && !expiryValid(expiry())) { <span class="err">Use MM/YY, not in the past.</span> }</div>
              <div class="nx-field"><label for="cf-net">Network</label>
                <select id="cf-net" (change)="network.set($any($event.target).value)">
                  <option value="">Not sure</option>
                  @for (n of networks; track n) { <option [value]="n" [selected]="n === network()">{{ n }}</option> }
                </select></div>
            </div>
          </section>

          @if (kind() === 'debit_card') {
          <section class="nx-card nx-form">
            <h2><ion-icon name="business-outline"></ion-icon> Linked bank account</h2>
            <p class="nx-muted small">Bank SMS for UPI, NEFT and IMPS usually quote the account number, not the card. With it, those alerts are added to this card automatically.</p>
            <div class="nx-field"><label for="cf-acc">Account number</label>
              <input id="cf-acc" [value]="accountNo()" (input)="accountNo.set(acctChars($any($event.target).value))" inputmode="numeric" maxlength="20" autocomplete="off" placeholder="e.g. 50100123454521" />
              @if (accountNo() && !accountOk()) { <span class="err">Account numbers have 6–20 letters or digits.</span> }
              @else if (accountNo()) { <span class="nx-muted small">Alerts for A/c ••{{ accountNo().slice(-4) }} will be matched to this card.</span> }</div>
          </section>
          }

          <section class="nx-card nx-form secure">
            <div class="sh"><h2><ion-icon name="lock-closed-outline"></ion-icon> Secure details</h2>
              <button type="button" class="link" (click)="showSecrets.set(!showSecrets())">{{ showSecrets() ? 'Hide' : 'Show' }}</button></div>
            <p class="nx-muted small">Saved only on this phone, encrypted, and shown only after your fingerprint or screen lock. Never uploaded to Nexora's servers or shared. Not backed up: re-enter them on a new phone.</p>
            @if (id() && !unlockedEdit()) {
              <button class="nx-btn sm outline" type="button" (click)="unlockForEdit()"><ion-icon name="finger-print"></ion-icon> Unlock to edit number, CVV and PINs</button>
            } @else {
              <div class="nx-grid-3">
                <div class="nx-field"><label for="cf-cvv">CVV</label><input id="cf-cvv" [type]="showSecrets() ? 'text' : 'password'" [value]="cvv()" (input)="cvv.set(digits($any($event.target).value, 4))" inputmode="numeric" maxlength="4" autocomplete="off" />
                  @if (cvv() && !okDigits(cvv(), 3, 4)) { <span class="err">3 or 4 digits</span> }</div>
                <div class="nx-field"><label for="cf-pin">{{ kind() === 'debit_card' ? 'ATM PIN' : 'Card PIN' }}</label><input id="cf-pin" [type]="showSecrets() ? 'text' : 'password'" [value]="pin()" (input)="pin.set(digits($any($event.target).value, 6))" inputmode="numeric" maxlength="6" autocomplete="off" />
                  @if (pin() && !okDigits(pin(), 4, 6)) { <span class="err">4–6 digits</span> }</div>
                <div class="nx-field"><label for="cf-mpin">Mobile PIN</label><input id="cf-mpin" [type]="showSecrets() ? 'text' : 'password'" [value]="mpin()" (input)="mpin.set(digits($any($event.target).value, 6))" inputmode="numeric" maxlength="6" autocomplete="off" />
                  @if (mpin() && !okDigits(mpin(), 4, 6)) { <span class="err">4–6 digits</span> }</div>
              </div>
            }
          </section>

          @if (kind() === 'credit_card') {
          <section class="nx-card nx-form">
            <h2>Limit</h2>
            <div class="nx-grid-2">
              <div class="nx-field"><label for="cf-limit">Credit limit (₹)</label><input id="cf-limit" [value]="limit()" (input)="limit.set($any($event.target).value)" inputmode="decimal" placeholder="2,00,000" /></div>
              <div class="nx-field"><label for="cf-due">Amount due {{ id() ? 'when added' : 'now' }} (₹)</label><input id="cf-due" [value]="due()" (input)="due.set($any($event.target).value)" inputmode="decimal" placeholder="0" /></div>
            </div>
          </section>
          }

          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save card' }}</button>
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font: 600 15px var(--nx-font-display); margin: 0; display: flex; gap: 6px; align-items: center; }
    .small { font-size: 12px; margin: 0; }
    .err { color: var(--nx-danger); font-size: 12px; }
    .sh { display: flex; justify-content: space-between; align-items: center; }
    .link { background: none; border: 0; color: var(--nx-primary); font: 500 13px var(--nx-font-body); cursor: pointer; }
    .secure { border: 1.5px solid color-mix(in srgb, var(--nx-primary) 30%, transparent); }
    .nx-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .nx-grid-3 input { letter-spacing: .2em; }
  `,
})
export class CardFormPage implements OnInit {
  private readonly finance = inject(FinanceService);
  private readonly vault = inject(CardVaultService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  /** Present when editing (`/finance/cards/:id/edit`). */
  readonly id = input<string>();
  /** `?type=debit` opens the form for a debit card. */
  readonly typeQ = input<string | undefined>(undefined, { alias: 'type' });
  readonly kind = signal<'credit_card' | 'debit_card'>('credit_card');
  readonly networks = CARD_NETWORKS;
  readonly expiryValid = expiryValid;

  readonly bank = signal('');
  readonly name = signal('');
  readonly holder = signal('');
  readonly number = signal('');
  readonly expiry = signal('');
  readonly network = signal('');
  readonly cvv = signal('');
  readonly pin = signal('');
  readonly mpin = signal('');
  readonly accountNo = signal('');
  readonly accountOk = computed(() => /^[0-9A-Za-z]{6,20}$/.test(this.accountNo()));
  readonly limit = signal('');
  readonly due = signal('');
  readonly showSecrets = signal(false);
  readonly unlockedEdit = signal(false);
  readonly last4Saved = signal('');
  readonly tried = signal(false);
  readonly busy = signal(false);
  private hadSecrets: CardSecrets | null = null;

  readonly numberView = computed(() => formatCardNumber(this.number()));
  readonly numberError = computed(() => {
    const d = cardDigits(this.number());
    if (!d) return this.tried() && !this.id() ? 'Enter the card number.' : null;
    if (d.length < 12 || d.length > 19) return 'Card numbers have 12–19 digits.';
    return luhnValid(d) ? null : 'This card number looks mistyped. Check the digits.';
  });

  async ngOnInit(): Promise<void> {
    if (this.typeQ() === 'debit') this.kind.set('debit_card');
    const id = this.id();
    if (!id) return;
    await this.finance.load();
    const c = this.finance.allCards().find((x) => x.id === id);
    if (!c) {
      await this.toast.show('Card not found.', 'error');
      await this.nav.navigateBack('/finance/cards');
      return;
    }
    const [name, net] = (c.nickname ?? '').split(' · ');
    this.bank.set(c.bank_name);
    this.name.set(name ?? '');
    this.last4Saved.set(c.last4);
    this.kind.set(c.account_type === 'debit_card' ? 'debit_card' : 'credit_card');
    this.limit.set(c.credit_limit ? String(c.credit_limit / 100) : '');
    this.due.set(String(c.opening_balance / 100));
    const pub = await this.vault.getPublic(id);
    this.holder.set(pub?.holder ?? '');
    this.expiry.set(pub?.expiry ?? '');
    this.network.set(pub?.network || net || '');
    this.accountNo.set(pub?.accountNumber ?? '');
  }

  okDigits(v: string, min: number, max: number) {
    return v.length >= min && v.length <= max && /^\d+$/.test(v);
  }

  digits(v: string, max: number) {
    return v.replace(/\D/g, '').slice(0, max);
  }

  setNumber(v: string) {
    const d = cardDigits(v).slice(0, 19);
    this.number.set(d);
    const n = detectNetwork(d);
    if (n && (CARD_NETWORKS as readonly string[]).includes(n)) this.network.set(n);
  }

  acctChars(v: string) {
    return v.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 20);
  }

  setExpiry(v: string) {
    const d = v.replace(/\D/g, '').slice(0, 4);
    this.expiry.set(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
  }

  async unlockForEdit() {
    const s = await this.vault.getSecrets(this.id()!, 'Edit card details');
    if (!(await this.vault.isUnlocked())) {
      if (!(await this.vault.deviceSecure())) await this.toast.show('Set a screen lock or fingerprint on your phone first.', 'error');
      return;
    }
    this.hadSecrets = s;
    this.number.set(s?.number ?? '');
    this.cvv.set(s?.cvv ?? '');
    this.pin.set(s?.pin ?? '');
    this.mpin.set(s?.mobilePin ?? '');
    this.unlockedEdit.set(true);
  }

  private invalid(): string | null {
    if (!this.bank().trim()) return 'Enter the bank name.';
    if (this.numberError()) return this.numberError();
    if (this.expiry() && !expiryValid(this.expiry())) return 'Check the expiry date (MM/YY).';
    if (this.cvv() && !/^\d{3,4}$/.test(this.cvv())) return 'CVV must be 3 or 4 digits.';
    if (this.pin() && !/^\d{4,6}$/.test(this.pin())) return 'Card PIN must be 4–6 digits.';
    if (this.mpin() && !/^\d{4,6}$/.test(this.mpin())) return 'Mobile PIN must be 4–6 digits.';
    if (this.kind() === 'debit_card' && this.accountNo() && !this.accountOk()) return 'Check the account number (6–20 letters or digits).';
    if (this.limit() && parseRupees(this.limit()) === null) return 'Enter a valid credit limit.';
    if (this.due() && parseRupees(this.due()) === null) return 'Enter a valid amount due.';
    return null;
  }

  async save(): Promise<void> {
    this.tried.set(true);
    const problem = this.invalid();
    if (problem) {
      await this.toast.show(problem, 'error');
      return;
    }
    const digits = cardDigits(this.number());
    const last4 = digits ? digits.slice(-4) : this.last4Saved();
    const debit = this.kind() === 'debit_card';
    const accountNumber = debit && this.accountNo() ? this.accountNo() : undefined;
    const pub = { holder: this.holder().trim().toUpperCase(), expiry: this.expiry(), network: this.network(), accountNumber };
    const editingSecrets = !this.id() || this.unlockedEdit();
    const secrets: CardSecrets | null = editingSecrets && (digits || this.cvv() || this.pin() || this.mpin())
      ? { number: digits || this.hadSecrets?.number || '', cvv: this.cvv(), pin: this.pin(), mobilePin: this.mpin() }
      : null;
    const row = {
      bank_name: this.bank().trim(),
      nickname: this.name().trim() || null,
      last4,
      account_type: this.kind(),
      // Debit cards spend from the bank account: no limit or amount due of their own.
      credit_limit: this.kind() === 'credit_card' ? parseRupees(this.limit()) : null,
      opening_balance: this.kind() === 'credit_card' ? (parseRupees(this.due()) ?? 0) : 0,
      // Only the last 4 of the account and the name are stored on the server, for matching alerts.
      account_last4: accountNumber ? accountNumber.slice(-4) : null,
      holder_name: this.holder().trim().toUpperCase() || null,
    };
    if (!this.id() && this.finance.allCards().some((c) => c.last4 === last4 && c.bank_name.toLowerCase() === row.bank_name.toLowerCase())) {
      await this.toast.show('This card is already added.', 'info');
      return;
    }
    this.busy.set(true);
    try {
      let id = this.id();
      let linked = 0;
      if (id) {
        linked = (await this.finance.updateBankAccount(id, row)).linked;
      } else {
        const r = await this.finance.addBankAccount({ ...row, is_own: true });
        id = r.account.id;
        linked = r.linked;
      }
      try {
        await this.vault.save(id!, pub, secrets);
      } catch (e) {
        await this.toast.show(e instanceof Error ? e.message : 'Secure details were not saved.', 'error');
        await this.nav.navigateBack(['/finance/cards', id]);
        return;
      }
      const more = linked ? ` ${linked} earlier transaction${linked === 1 ? '' : 's'} linked to it.` : '';
      await this.toast.show((this.id() ? 'Card updated.' : 'Card added.') + more, 'success');
      await this.nav.navigateBack(this.id() ? ['/finance/cards', id] : ['/finance/cards']);
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
