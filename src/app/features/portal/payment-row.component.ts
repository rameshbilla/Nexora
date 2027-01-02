import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { RecentPayment } from '../../shared/domain/portal';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';

export const PAY_STATUS: Record<RecentPayment['status'], { label: string; tone: string }> = {
  paid: { label: 'Paid', tone: 'ok' }, checking: { label: 'Being checked', tone: 'warn' }, rejected: { label: 'Not accepted', tone: 'bad' }, reversed: { label: 'Reversed', tone: 'bad' },
};

/** A payment in a list; tapping a counted one opens its receipt. */
@Component({
  selector: 'nx-payment-row',
  imports: [IonIcon, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = payment();
    <button type="button" class="nx-row pt-pay" [disabled]="!p.counts" (click)="receipt.emit(p)" [attr.aria-label]="p.title + (p.counts ? ', open receipt' : '')">
      <span [class]="'nx-tile ' + (p.counts ? 'green' : p.status === 'checking' ? 'amber' : 'red')"><ion-icon [name]="p.kind === 'rent' ? 'home-outline' : p.kind === 'chit' ? 'people-outline' : 'cash-outline'" aria-hidden="true"></ion-icon></span>
      <span class="body">
        <span class="title">{{ p.title }}</span>
        <span class="sub">{{ p.date | shortDate }}@if (ref()) { · Ref {{ ref() }} }</span>
        @if (p.counts) { <span class="sub rc"><ion-icon name="receipt-outline" aria-hidden="true"></ion-icon> Receipt</span> }
      </span>
      <span class="trail">{{ p.amount | inr }}<span [class]="'nx-pill ' + st[p.status].tone">{{ st[p.status].label }}</span></span>
    </button>
  `,
  styles: `
    .rc { display: inline-flex; align-items: center; gap: 4px; color: var(--nx-primary); font-weight: 600; }
    button:disabled { cursor: default; }
  `,
})
export class PaymentRowComponent {
  readonly payment = input.required<RecentPayment>();
  readonly ref = input('');
  readonly receipt = output<RecentPayment>();
  readonly st = PAY_STATUS;
}
