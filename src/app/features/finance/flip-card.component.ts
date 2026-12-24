import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { CardPublic, CardSecrets, CardVaultService, copySensitive, formatCardNumber } from '../../core/security/card-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { BankAccount, Paise } from '../../shared/models/domain';
import { InrPipe } from '../../shared/ui/pipes';
import { BankLogoComponent } from '../../shared/ui/bank-logo.component';
import { detectBank } from '../../shared/domain/txn-label';

const HIDE_AFTER_MS = 30_000;

/**
 * A credit card that flips. Front: bank / card name, network, number, holder, expiry.
 * Back: CVV, card PIN, mobile PIN. Sensitive values come from the on-device vault only after
 * fingerprint / screen-lock verification and hide again after 30 seconds.
 */
@Component({
  selector: 'nx-flip-card',
  imports: [IonIcon, RouterLink, InrPipe, BankLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scene" [class.flipped]="flipped()">
      <div class="card" [class]="'card tone-' + tone()" role="button" tabindex="0" [attr.aria-pressed]="flipped()" [attr.aria-label]="(flipped() ? 'Card back. ' : 'Card front. ') + 'Tap to flip.'" (click)="flip()" (keydown.enter)="flip()" (keydown.space)="$event.preventDefault(); flip()">
        <!-- FRONT -->
        <div class="face front" [attr.aria-hidden]="flipped()">
          <div class="row top">
            <span class="bank"><nx-bank-logo [brand]="brand()" [name]="card().bank_name" [size]="34" /><span class="bt"><b>{{ card().bank_name }}</b><small>{{ cardName() }}</small></span></span>
            <span class="net">{{ network() || 'CARD' }}</span>
          </div>
          <div class="row mid">
            <div class="chip" aria-hidden="true"></div>
            @if (balance() !== null) {
              <span class="kv bal" [attr.aria-label]="'Available balance from bank SMS ' + (balance()! | inr)"><small>AVL BALANCE</small><b>{{ balance()! | inr }}</b></span>
            }
          </div>
          <div class="number" [attr.aria-label]="revealed() ? 'Card number ' + number() : 'Card number ending ' + card().last4">{{ number() }}</div>
          <div class="row bottom">
            <span class="kv"><small>CARD HOLDER</small><b>{{ pub()?.holder || '—' }}</b></span>
            <span class="kv"><small>VALID THRU</small><b>{{ pub()?.expiry || '••/••' }}</b></span>
          </div>
          @if (actions()) {
            <div class="acts">
              <button type="button" (click)="$event.stopPropagation(); toggleNumber()" [attr.aria-label]="revealed() ? 'Hide card number' : 'Show full card number'"><ion-icon [name]="revealed() ? 'eye-off-outline' : 'eye-outline'"></ion-icon></button>
              <button type="button" (click)="$event.stopPropagation(); copyNumber()" aria-label="Copy card number"><ion-icon name="copy-outline"></ion-icon></button>
              <a [routerLink]="['/finance/cards', card().id, 'edit']" (click)="$event.stopPropagation()" aria-label="Edit card"><ion-icon name="create-outline"></ion-icon></a>
            </div>
          }
        </div>

        <!-- BACK -->
        <div class="face back" [attr.aria-hidden]="!flipped()">
          <div class="stripe" aria-hidden="true"></div>
          <div class="sig"><span class="pad" aria-hidden="true"></span><span class="cvv"><small>CVV</small><b>{{ show(secrets()?.cvv, 3) }}</b></span></div>
          <div class="pins">
            <span class="kv"><small>{{ card().account_type === 'debit_card' ? 'ATM PIN' : 'CARD PIN' }}</small><b>{{ show(secrets()?.pin, 4) }}</b></span>
            <span class="kv"><small>MOBILE / APP PIN</small><b>{{ show(secrets()?.mobilePin, 4) }}</b></span>
          </div>
          <div class="row foot">
            <small>{{ secrets() ? 'Hides in 30 seconds' : 'Saved only on this phone' }}</small>
            <button type="button" (click)="$event.stopPropagation(); toggleBack()" [attr.aria-label]="secrets() ? 'Hide CVV and PINs' : 'Show CVV and PINs'"><ion-icon [name]="secrets() ? 'eye-off-outline' : 'eye-outline'"></ion-icon> {{ secrets() ? 'Hide' : 'Show' }}</button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: `
    :host { display: block; }
    .scene { perspective: 1200px; }
    .card { position: relative; width: 100%; aspect-ratio: 1.586; border-radius: 18px; transform-style: preserve-3d; transition: transform .6s cubic-bezier(.2,.7,.2,1); cursor: pointer; outline: none; }
    .card:focus-visible { box-shadow: 0 0 0 3px var(--nx-primary-soft), 0 0 0 5px var(--nx-primary); }
    .scene.flipped .card { transform: rotateY(180deg); }
    @media (prefers-reduced-motion: reduce) { .card { transition: none; } }
    .face { position: absolute; inset: 0; border-radius: 18px; padding: 16px 18px; color: #fff; backface-visibility: hidden; -webkit-backface-visibility: hidden; display: flex; flex-direction: column; box-shadow: 0 14px 28px rgba(23, 21, 58, .28); overflow: hidden; }
    .back { transform: rotateY(180deg); padding: 0 0 14px; }
    .tone-0 .face { background: linear-gradient(135deg, #4b2bd6, #7a5cf5); }
    .tone-1 .face { background: linear-gradient(135deg, #0f766e, #14b8a6); }
    .tone-2 .face { background: linear-gradient(135deg, #1f2937, #4b5563); }
    .tone-3 .face { background: linear-gradient(135deg, #9a3412, #f97316); }
    .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
    .bank { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .bt { display: flex; flex-direction: column; min-width: 0; }
    .bank b { font: 600 15px var(--nx-font-display); }
    .bank small { font-size: 11.5px; opacity: .85; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .net { font: 700 italic 15px var(--nx-font-display); letter-spacing: .04em; opacity: .95; }
    .chip { width: 40px; height: 30px; border-radius: 6px; margin-top: 12px; background: linear-gradient(135deg, #f6d365, #d4a017); opacity: .9; }
    .mid { align-items: flex-end; }
    .bal { text-align: right; align-items: flex-end; }
    .bal b { font: 600 16px var(--nx-font-display); text-transform: none; font-variant-numeric: tabular-nums; }
    .number { font: 600 clamp(16px, 5vw, 20px) var(--nx-font-display); letter-spacing: .12em; margin: auto 0 10px; font-variant-numeric: tabular-nums; }
    .kv { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .kv small { font-size: 9px; letter-spacing: .08em; opacity: .75; }
    .kv b { font-size: 13px; letter-spacing: .04em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-transform: uppercase; }
    .bottom { padding-right: 104px; }
    .acts { position: absolute; right: 10px; bottom: 10px; display: flex; gap: 4px; }
    .acts button, .acts a, .foot button { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; border: 0; background: rgba(255,255,255,.18); color: #fff; font-size: 18px; cursor: pointer; text-decoration: none; }
    .stripe { height: 40px; background: #111; margin-top: 18px; }
    .sig { display: flex; align-items: center; gap: 10px; margin: 14px 18px 0; }
    .pad { flex: 1; height: 32px; border-radius: 4px; background: repeating-linear-gradient(135deg, #f3f4f6 0 6px, #e5e7eb 6px 12px); }
    .cvv { display: flex; flex-direction: column; align-items: center; background: #fff; color: #111; border-radius: 6px; padding: 3px 10px; min-width: 52px; }
    .cvv small { font-size: 9px; letter-spacing: .08em; color: #555; }
    .cvv b { font: 600 15px var(--nx-font-display); letter-spacing: .12em; }
    .pins { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 14px 18px 0; }
    .pins b { font: 600 16px var(--nx-font-display); letter-spacing: .2em; }
    .foot { margin: auto 18px 0; align-items: center; font-size: 11px; opacity: .9; }
    .foot button { width: auto; padding: 0 10px; gap: 6px; display: inline-flex; font: 500 12.5px var(--nx-font-body); height: 30px; }
  `,
})
export class FlipCardComponent {
  readonly card = input.required<BankAccount>();
  readonly index = input(0);
  /** Show eye / copy / edit buttons on the front. */
  readonly actions = input(true);
  /** Debit cards: available balance last quoted in a bank SMS (null hides it). */
  readonly balance = input<Paise | null>(null);

  private readonly vault = inject(CardVaultService);
  private readonly toast = inject(ToastService);
  readonly flipped = signal(false);
  readonly pub = signal<CardPublic | null>(null);
  readonly secrets = signal<CardSecrets | null>(null);
  readonly revealed = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly tone = computed(() => this.index() % 4);
  /** Card name without the network suffix older cards stored in `nickname` ("Millennia · Visa"). */
  readonly brand = computed(() => detectBank(this.card().bank_name, this.card().nickname));
  readonly cardName = computed(() => (this.card().nickname ?? 'Credit card').split(' · ')[0] || 'Credit card');
  readonly network = computed(() => this.pub()?.network || (this.card().nickname ?? '').split(' · ')[1] || '');
  readonly number = computed(() => {
    const s = this.secrets();
    return this.revealed() && s?.number ? formatCardNumber(s.number) : `•••• •••• •••• ${this.card().last4}`;
  });

  constructor() {
    effect(() => {
      const id = this.card().id;
      this.vault.version();
      void this.vault.getPublic(id).then((p) => this.pub.set(p));
    });
    inject(DestroyRef).onDestroy(() => this.hide());
  }

  show(v: string | undefined, len: number) {
    return v ? v : '•'.repeat(len);
  }

  flip() {
    this.flipped.update((f) => !f);
  }

  private hide() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.secrets.set(null);
    this.revealed.set(false);
  }

  /** Loads secrets after verification and schedules auto-hide. */
  private async load(reason: string): Promise<CardSecrets | null> {
    if (this.secrets()) return this.secrets();
    try {
      const s = await this.vault.getSecrets(this.card().id, reason);
      if (!s) {
        if (!(await this.vault.hasSecrets(this.card().id))) await this.toast.show('No secure details saved for this card yet. Tap edit to add them.', 'info');
        else if (!(await this.vault.deviceSecure())) await this.toast.show('Set a screen lock or fingerprint on your phone to view card details.', 'error');
        return null;
      }
      this.secrets.set(s);
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.hide(), HIDE_AFTER_MS);
      return s;
    } catch {
      await this.toast.show('Could not unlock the card details.', 'error');
      return null;
    }
  }

  async toggleNumber() {
    if (this.revealed()) {
      this.hide();
      return;
    }
    const s = await this.load('Show card number');
    if (s?.number) this.revealed.set(true);
  }

  async toggleBack() {
    if (this.secrets()) {
      this.hide();
      return;
    }
    await this.load('Show CVV and PINs');
  }

  async copyNumber() {
    const s = await this.load('Copy card number');
    if (!s?.number) return;
    try {
      await copySensitive(s.number);
      await this.toast.show('Card number copied. Clipboard clears in 30 seconds.', 'success');
    } catch {
      await this.toast.show('Could not copy on this device.', 'error');
    }
  }
}
