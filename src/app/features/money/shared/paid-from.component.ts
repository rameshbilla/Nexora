import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { PAY_CASH, PAY_NONE, PaymentLinkService, PaySource } from './payment-link.service';

/** "Paid from" picker: the user's own bank accounts, cards and wallets (with balances), cash, or not in Finance. */
@Component({
  selector: 'nx-paid-from',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="nx-field">
      <label [for]="fieldId()">{{ label() }}</label>
      <select [id]="fieldId()" [value]="value()" (change)="valueChange.emit($any($event.target).value)">
        @if (banks().length) { <optgroup label="Bank accounts">@for (o of banks(); track o.id) { <option [value]="o.id" [selected]="o.id === value()">{{ o.label }}{{ o.money ? ' · ' + o.money : '' }}</option> }</optgroup> }
        @if (cards().length) { <optgroup label="Cards">@for (o of cards(); track o.id) { <option [value]="o.id" [selected]="o.id === value()">{{ o.label }}{{ o.money ? ' · ' + o.money : '' }}</option> }</optgroup> }
        @if (wallets().length) { <optgroup label="Wallets">@for (o of wallets(); track o.id) { <option [value]="o.id" [selected]="o.id === value()">{{ o.label }}{{ o.money ? ' · ' + o.money : '' }}</option> }</optgroup> }
        <optgroup label="Other">
          <option [value]="cash" [selected]="value() === cash">Cash</option>
          <option [value]="none" [selected]="value() === none">Don’t add to Finance</option>
        </optgroup>
      </select>
      <span class="hint">
        @if (selected(); as o) { <ion-icon [name]="o.kind === 'card' ? 'card-outline' : o.kind === 'wallet' ? 'wallet-outline' : 'business-outline'"></ion-icon> {{ o.detail }} · }
        {{ value() === none ? 'Only kept here; Finance is not changed.' : note() }}
        @if (!options().length) { <a routerLink="/finance/accounts">Add a bank account or card</a> }
      </span>
    </div>
  `,
  styles: `
    .hint { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; font-size: 12px; color: var(--nx-muted); margin-top: 4px; }
    .hint a { color: var(--nx-primary); }
  `,
})
export class PaidFromComponent {
  private readonly links = inject(PaymentLinkService);
  readonly value = input.required<PaySource>();
  readonly label = input('Paid from');
  /** What happens in Finance ("Added to Finance as an expense"). */
  readonly note = input('Recorded in Finance.');
  readonly fieldId = input('paid-from');
  readonly valueChange = output<PaySource>();

  readonly cash = PAY_CASH;
  readonly none = PAY_NONE;
  readonly options = this.links.options;
  readonly banks = computed(() => this.options().filter((o) => o.kind === 'bank'));
  readonly cards = computed(() => this.options().filter((o) => o.kind === 'card'));
  readonly wallets = computed(() => this.options().filter((o) => o.kind === 'wallet'));
  readonly selected = computed(() => this.options().find((o) => o.id === this.value()));
}
