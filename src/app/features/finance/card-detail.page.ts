import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { CardVaultService } from '../../core/security/card-vault.service';
import { ToastService } from '../../core/ui/toast.service';
import { monthLabel, shortDate } from '../../shared/domain/dates';
import { Transaction } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { FinanceService } from './finance.service';
import { FlipCardComponent } from './flip-card.component';

type CardTab = 'spends' | 'payments' | 'all';

@Component({
  selector: 'nx-card-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, FlipCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Card" fallback="/finance/cards">
        @if (card()) { <a class="nx-icon-btn" [routerLink]="['/finance/cards', id(), 'edit']" aria-label="Edit card"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (summary(); as s) {
          <nx-flip-card [card]="s.card" [index]="index()" />

          @if (s.usedPct !== null) {
            <section class="nx-card limit">
              <div class="lh"><span>Limit used</span><b>{{ s.usedPct }}% of {{ s.card.credit_limit! | inr }}</b></div>
              <div class="bar" role="progressbar" [attr.aria-valuenow]="s.usedPct" aria-valuemin="0" aria-valuemax="100" [attr.aria-label]="s.usedPct + '% of limit used'"><i [style.width.%]="s.usedPct" [class.hi]="s.usedPct >= 80"></i></div>
              <div class="lh"><span class="nx-muted">Due (estimated) {{ s.outstanding | inr }}</span><span class="nx-in">Available {{ s.available! | inr }}</span></div>
            </section>
          } @else {
            <section class="nx-card limit"><div class="lh"><span>Due (estimated)</span><b>{{ s.outstanding | inr }}</b></div>
              <a class="nx-muted small" [routerLink]="['/finance/cards', id(), 'edit']">Add the credit limit to see what's available</a></section>
          }

          <div class="nx-section-head">
            <h2>{{ month() }}</h2>
            <div class="month">
              <button class="nx-icon-btn" type="button" (click)="shift(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
              <button class="nx-icon-btn" type="button" (click)="shift(1)" [disabled]="offset() === 0" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
            </div>
          </div>

          <!-- These tiles count exactly the transactions listed below for this month. -->
          <div class="stats" aria-label="Month summary">
            <button type="button" class="nx-card" [class.on]="tab() === 'spends'" (click)="tab.set('spends')"><span class="nx-muted">Spends ({{ ms().spendCount }})</span><b class="nx-amount nx-out">{{ ms().spend | inr }}</b></button>
            <button type="button" class="nx-card" [class.on]="tab() === 'payments'" (click)="tab.set('payments')"><span class="nx-muted">Payments &amp; refunds ({{ ms().creditCount }})</span><b class="nx-amount nx-in">{{ ms().credit | inr }}</b></button>
            <button type="button" class="nx-card" [class.on]="tab() === 'all'" (click)="tab.set('all')"><span class="nx-muted">Transactions</span><b class="nx-amount">{{ ms().count }}</b></button>
          </div>

          <div class="nx-list">
            @for (t of list(); track t.id) {
              <a class="nx-row" [routerLink]="['/finance/transactions', t.id]">
                <span class="nx-tile" [class]="'nx-tile ' + (t.direction === 'credit' ? 'green' : 'violet')"><ion-icon [name]="t.direction === 'credit' ? 'return-down-back-outline' : 'cart-outline'"></ion-icon></span>
                <span class="body"><span class="title">{{ t.counterparty }}</span><span class="sub">{{ svc.categoryName(t.category_id) }} • {{ date(t.txn_at) }}@if (t.status === 'suggested') { • to review }</span></span>
                <span class="trail" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">{{ t.direction === 'credit' ? '+' : '−' }}{{ t.amount | inr }}</span>
              </a>
            } @empty {
              <nx-empty-state icon="card-outline" [title]="'No ' + (tab() === 'spends' ? 'spends' : tab() === 'payments' ? 'payments or refunds' : 'card transactions') + ' in ' + month()" [text]="'Alerts that mention card ••' + s.card.last4 + ' show up here.'" />
            }
          </div>
          <p class="nx-muted small">Due and available are estimated from the amount due you entered plus card alerts since then. Check your statement for the exact figure.</p>

          @if (confirmDelete()) {
            <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm remove">
              <p>Remove this card? Its transactions stay in your Finance list, without a card. The card number, CVV and PINs saved on this phone are deleted.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger" type="button" (click)="remove()">Remove</button>
                <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Remove card</button>
          }
        } @else {
          <nx-empty-state icon="card-outline" title="Card not found" text="It may have been removed." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .limit { display: flex; flex-direction: column; gap: 8px; }
    .lh { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
    .bar { height: 8px; border-radius: 4px; background: var(--nx-surface-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--nx-primary); border-radius: 4px; }
    .bar i.hi { background: var(--nx-danger); }
    .small { font-size: 11.5px; margin: 0; }
    .month { display: flex; gap: 2px; }
    .month .nx-icon-btn:disabled { opacity: .35; }
    .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .stats .nx-card { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; min-width: 0; border: 1.5px solid transparent; text-align: left; font: inherit; color: inherit; cursor: pointer; }
    .stats .nx-card.on { border-color: var(--nx-primary); }
    .stats .nx-muted { font-size: 11px; }
    .stats b { font-size: 15px; overflow-wrap: anywhere; }
    .warnbox p { margin: 0 0 12px; }
  `,
})
export class CardDetailPage implements OnInit {
  readonly svc = inject(FinanceService);
  private readonly vault = inject(CardVaultService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly tab = signal<CardTab>('all');
  readonly offset = signal(0);
  readonly confirmDelete = signal(false);

  readonly card = computed(() => this.svc.creditCards().find((c) => c.id === this.id()));
  readonly index = computed(() => Math.max(0, this.svc.creditCards().findIndex((c) => c.id === this.id())));
  private readonly monthStart = computed(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth() + this.offset(), 1);
  });
  readonly summary = computed(() => (this.card() ? this.svc.cardSummary(this.card()!, this.monthStart()) : null));
  readonly month = computed(() => (this.offset() === 0 ? 'This month' : monthLabel(this.monthStart())));

  /** One source for both the tiles and the list: the card's transactions in the selected month. */
  private readonly inMonth = computed<Transaction[]>(() =>
    this.svc.cardMonthTransactions(this.id(), this.monthStart()).sort((a, b) => b.txn_at.localeCompare(a.txn_at)),
  );
  readonly ms = computed(() => {
    const l = this.inMonth();
    const spends = l.filter((t) => t.direction === 'debit');
    const credits = l.filter((t) => t.direction === 'credit');
    return {
      spend: spends.reduce((s, t) => s + t.amount, 0),
      spendCount: spends.length,
      credit: credits.reduce((s, t) => s + t.amount, 0),
      creditCount: credits.length,
      count: l.length,
    };
  });
  readonly list = computed(() => this.inMonth().filter((t) => this.tab() === 'all' || (this.tab() === 'spends' ? t.direction === 'debit' : t.direction === 'credit')));

  ngOnInit(): void {
    void this.svc.load();
  }

  shift(d: number) {
    this.offset.update((o) => Math.min(0, o + d));
  }

  date(iso: string) {
    return shortDate(iso);
  }

  async remove(): Promise<void> {
    try {
      for (const t of this.svc.cardTransactions(this.id())) await this.svc.setAccount(t.id, null);
      await this.svc.removeBankAccount(this.id());
      await this.vault.remove(this.id()).catch(() => undefined);
      await this.toast.show('Card removed', 'success');
      await this.nav.navigateBack('/finance/cards');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
