import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from './finance.service';
import { FlipCardComponent } from './flip-card.component';

export const CARD_NETWORKS = ['Visa', 'Mastercard', 'RuPay', 'Amex', 'Diners'] as const;

/**
 * Credit cards. A card is a bank_accounts row with account_type = credit_card, so card
 * alerts ("spent on card XX1234") are matched to it by last 4 digits like any account.
 * Card number, CVV and PINs live only in the on-device vault (CardVaultService).
 */
@Component({
  selector: 'nx-cards',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, FlipCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Credit cards" fallback="/tabs/finance">
        <a class="nx-icon-btn" routerLink="/finance/cards/new" aria-label="Add card"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        @for (s of svc.cardSummaries(); track s.card.id; let i = $index) {
          <section class="item">
            <nx-flip-card [card]="s.card" [index]="i" />
            <a class="stats nx-card" [routerLink]="['/finance/cards', s.card.id]">
              <span><small>Spent this month</small><b class="nx-amount">{{ s.monthSpend | inr }}</b></span>
              <span><small>Transactions</small><b>{{ s.monthCount }}</b></span>
              <span><small>{{ s.available !== null ? 'Available' : 'Due (est.)' }}</small><b class="nx-amount">{{ (s.available ?? s.outstanding) | inr }}</b></span>
              <ion-icon name="chevron-forward" class="nx-muted"></ion-icon>
            </a>
          </section>
        } @empty {
          <nx-empty-state icon="card-outline" title="No cards yet" text="Add a card to see its spends, dues and available limit, and keep its details safely on this phone.">
            <a class="nx-btn sm" routerLink="/finance/cards/new">Add credit card</a>
          </nx-empty-state>
        }
        @if (svc.cardSummaries().length) {
          <p class="nx-muted note"><ion-icon name="lock-closed-outline"></ion-icon> Tap a card to flip it. Card number, CVV and PINs are encrypted on this phone only and need your fingerprint or screen lock to view.</p>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .item { display: flex; flex-direction: column; gap: 8px; }
    .stats { display: grid; grid-template-columns: 1fr auto 1fr auto; gap: 10px; align-items: center; padding: 10px 14px; text-decoration: none; color: inherit; }
    .stats span { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .stats small { font-size: 11px; color: var(--nx-muted); }
    .stats b { font-size: 14.5px; font-variant-numeric: tabular-nums; }
    .note { font-size: 12px; display: flex; gap: 6px; align-items: flex-start; margin: 0; }
  `,
})
export class CardsPage implements OnInit {
  readonly svc = inject(FinanceService);

  ngOnInit(): void {
    void this.svc.load();
  }
}
