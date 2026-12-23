import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { canCheckBalance } from '../../shared/domain/balance-enquiry';
import { monthLabel, shortDate } from '../../shared/domain/dates';
import { BankAccount, Transaction } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { FinanceFilesService } from '../money/shared/finance-files.service';
import { shareText } from '../../core/native/file-export';
import { BankDetailsService, bankShareText } from '../../core/security/bank-details.service';
import { ToastService } from '../../core/ui/toast.service';
import { BalanceCheckComponent } from './balance-check.component';
import { BankShareComponent } from './bank-share.component';
import { BankBadgeComponent } from './bank-badge.component';
import { ACCOUNT_TYPE_LABEL, FinanceService } from './finance.service';
import { FlipCardComponent } from './flip-card.component';

type TxnTab = 'all' | 'in' | 'out';

/** One bank: its balance, accounts, cards and the transactions on any of them. */
@Component({
  selector: 'nx-bank-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, TxnIconComponent, BalanceCheckComponent, BankBadgeComponent, FlipCardComponent, BankShareComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="bank()?.name ?? 'Bank'" fallback="/finance/accounts">
        @if (bank()) { <button class="nx-icon-btn" type="button" (click)="shareAll()" aria-label="Share account number and IFSC"><ion-icon name="share-social-outline"></ion-icon></button> }
        @if (bank()) { <a class="nx-icon-btn" routerLink="/finance/transactions/new" [queryParams]="{ account: primaryId() }" aria-label="Add transaction"><ion-icon name="add"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (bank(); as b) {
          <section class="nx-card hero">
            <nx-bank-badge [brand]="b.brand" [name]="b.name" [size]="56" />
            <div class="hb">
              @if (b.balance !== null) {
                <small class="nx-muted">Available balance</small>
                <b class="nx-amount" [class.nx-out]="b.balance < 0">{{ b.balance | inr }}</b>
                <small class="nx-muted">{{ b.estimated ? 'Estimated from your opening balance and alerts' : 'Per bank SMS of ' + date(b.at!) + ', plus alerts since' }}</small>
              } @else if (b.cardAvailable !== null) {
                <small class="nx-muted">Available credit limit</small>
                <b class="nx-amount">{{ b.cardAvailable | inr }}</b>
              } @else {
                <small class="nx-muted">Card dues (estimated)</small>
                <b class="nx-amount nx-due">{{ b.dues | inr }}</b>
              }
              @if ((b.balance !== null || b.cardAvailable !== null) && b.dues) { <small class="nx-due">Card dues (est.) {{ b.dues | inr }}</small> }
            </div>
          </section>

          @if (accounts().length) {
            <div class="nx-section-head"><h2>Accounts</h2></div>
            <div class="nx-list">
              @for (a of accounts(); track a.id) {
                <div class="acct">
                  <div class="nx-row">
                    <span class="nx-tile green"><ion-icon name="wallet-outline"></ion-icon></span>
                    <span class="body"><span class="title">A/c ••{{ a.last4 }}</span><span class="sub">{{ typeLabel[a.account_type] }}{{ a.nickname ? ' · ' + a.nickname : '' }}</span></span>
                    @if (rowFor(a.id); as r) {
                      <span class="trail bal"><b [class.nx-out]="r.balance < 0">{{ r.balance | inr }}</b><small>{{ r.source === 'alert' ? date(r.at!) : 'estimate' }}</small></span>
                    }
                  </div>
                  <nx-bank-share class="check" [account]="a" [bankName]="b.name" />
                  @if (canCheck(a)) { <nx-balance-check class="check" [account]="a" /> }
                </div>
              }
            </div>
          } @else if (shareable().length) {
            <div class="nx-section-head"><h2>Account details</h2></div>
            <div class="nx-list">
              @for (a of shareable(); track a.id) {
                <div class="acct">
                  <div class="nx-row">
                    <span class="nx-tile green"><ion-icon name="wallet-outline"></ion-icon></span>
                    <span class="body"><span class="title">A/c ••{{ a.account_last4 }}</span><span class="sub">Linked to debit card ••{{ a.last4 }}</span></span>
                  </div>
                  <nx-bank-share class="check" [account]="a" [bankName]="b.name" />
                </div>
              }
            </div>
          }

          @if (cards().length) {
            <div class="nx-section-head"><h2>Cards</h2><a routerLink="/finance/cards">All cards</a></div>
            @for (c of cards(); track c.id; let i = $index) {
              <section class="card-item">
                <nx-flip-card [card]="c" [index]="i" [balance]="c.account_type === 'debit_card' ? (svc.reportedBalance(c.id)?.balance ?? null) : null" />
                <a class="stats nx-card" [routerLink]="['/finance/cards', c.id]">
                  @if (svc.cardSummary(c); as s) {
                    <span><small>{{ c.account_type === 'credit_card' ? 'Credit card' : 'Debit card' }} ••{{ c.last4 }}</small><b>Spent {{ s.monthSpend | inr }}</b></span>
                    @if (c.account_type === 'credit_card') {
                      <span><small>{{ s.available !== null ? 'Available' : 'Due (est.)' }}</small><b class="nx-amount">{{ (s.available ?? s.outstanding) | inr }}</b></span>
                    } @else {
                      <span><small>This month</small><b>{{ s.monthCount }} txns</b></span>
                    }
                  }
                  <ion-icon name="chevron-forward" class="nx-muted"></ion-icon>
                </a>
              </section>
            }
            <p class="nx-muted small"><ion-icon name="lock-closed-outline"></ion-icon> Tap a card to flip it. Card number, CVV and PINs stay encrypted on this phone.</p>
          }

          <div class="nx-section-head">
            <h2>{{ month() }}</h2>
            <div class="month">
              <button class="nx-icon-btn" type="button" (click)="shift(-1)" aria-label="Previous month"><ion-icon name="chevron-back"></ion-icon></button>
              <button class="nx-icon-btn" type="button" (click)="shift(1)" [disabled]="offset() === 0" aria-label="Next month"><ion-icon name="chevron-forward"></ion-icon></button>
            </div>
          </div>
          <div class="tiles" aria-label="Month summary">
            <button type="button" class="nx-card" [class.on]="tab() === 'all'" (click)="tab.set('all')"><span class="nx-muted">Transactions</span><b class="nx-amount">{{ ms().count }}</b></button>
            <button type="button" class="nx-card" [class.on]="tab() === 'in'" (click)="tab.set('in')"><span class="nx-muted">In ({{ ms().inCount }})</span><b class="nx-amount nx-in">{{ ms().in | inr }}</b></button>
            <button type="button" class="nx-card" [class.on]="tab() === 'out'" (click)="tab.set('out')"><span class="nx-muted">Out ({{ ms().outCount }})</span><b class="nx-amount nx-out">{{ ms().out | inr }}</b></button>
          </div>
          <div class="nx-list">
            @for (t of list(); track t.id) {
              <a class="nx-row" [routerLink]="['/finance/transactions', t.id]">
                <nx-txn-icon [photo]="photos.photoOf('transaction', t.id)" [bank]="svc.describe(t).bank" [icon]="t.direction === 'credit' ? 'arrow-down-outline' : 'cart-outline'" [color]="t.direction === 'credit' ? 'green' : 'violet'" [direction]="t.direction" />
                <span class="body"><span class="title">{{ svc.describe(t).label }}</span><span class="sub">{{ svc.categoryName(t.category_id) }} • {{ via(t) }} • {{ date(t.txn_at) }}@if (t.status === 'suggested') { • to review }</span></span>
                <span class="trail" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">{{ t.direction === 'credit' ? '+' : '−' }}{{ t.amount | inr }}</span>
              </a>
            } @empty {
              <nx-empty-state icon="receipt-outline" [title]="'No transactions in ' + month()" [text]="'Alerts from ' + b.name + ' for your accounts and cards show up here.'" />
            }
          </div>
        } @else {
          <nx-empty-state icon="business-outline" title="Bank not found" text="Its accounts may have been removed." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .hero { display: flex; gap: 14px; align-items: center; }
    .hb { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .hb b { font-size: 24px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .hb small { font-size: 11.5px; }
    .acct { display: flex; flex-direction: column; }
    .check { padding: 0 14px 10px 66px; }
    .bal { display: flex; flex-direction: column; align-items: flex-end; }
    .bal small { font-size: 11px; color: var(--nx-muted); }
    .card-item { display: flex; flex-direction: column; gap: 8px; margin-bottom: 6px; }
    .stats { display: grid; grid-template-columns: 1fr 1fr auto; gap: 10px; align-items: center; padding: 10px 14px; text-decoration: none; color: inherit; }
    .stats span { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .stats small { font-size: 11px; color: var(--nx-muted); }
    .stats b { font-size: 14.5px; font-variant-numeric: tabular-nums; }
    .small { font-size: 12px; display: flex; gap: 6px; align-items: center; margin: 0; }
    .month { display: flex; gap: 2px; }
    .month .nx-icon-btn:disabled { opacity: .35; }
    .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .tiles .nx-card { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; min-width: 0; border: 1.5px solid transparent; text-align: left; font: inherit; color: inherit; cursor: pointer; }
    .tiles .nx-card.on { border-color: var(--nx-primary); }
    .tiles .nx-muted { font-size: 11px; }
    .tiles b { font-size: 15px; overflow-wrap: anywhere; }
  `,
})
export class BankDetailPage implements OnInit {
  readonly svc = inject(FinanceService);
  readonly photos = inject(FinanceFilesService);
  private readonly details = inject(BankDetailsService);
  private readonly toast = inject(ToastService);
  /** Bank key from the route (/finance/accounts/:key). */
  readonly key = input.required<string>();
  readonly tab = signal<TxnTab>('all');
  readonly offset = signal(0);
  readonly typeLabel = ACCOUNT_TYPE_LABEL;
  readonly canCheck = canCheckBalance;

  readonly bank = computed(() => this.svc.bank(this.key()));
  readonly accounts = computed(() => (this.bank()?.accounts ?? []).filter((a) => a.account_type !== 'credit_card' && a.account_type !== 'debit_card'));
  readonly cards = computed(() => (this.bank()?.accounts ?? []).filter((a) => a.account_type === 'credit_card' || a.account_type === 'debit_card'));
  /** Without a savings / current account, debit cards stand in for the account they spend from. */
  readonly shareable = computed(() => this.cards().filter((c) => c.account_type === 'debit_card' && c.account_last4));
  readonly primaryId = computed(() => this.accounts()[0]?.id ?? this.cards()[0]?.id ?? null);
  private readonly rows = computed(() => new Map(this.svc.sheet().rows.map((r) => [r.account.id, r])));

  private readonly monthStart = computed(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth() + this.offset(), 1);
  });
  readonly month = computed(() => (this.offset() === 0 ? 'This month' : monthLabel(this.monthStart())));

  private readonly inMonth = computed<Transaction[]>(() => {
    const m = this.monthStart();
    return (this.bank()?.accounts ?? [])
      .flatMap((a) => this.svc.cardMonthTransactions(a.id, m))
      .sort((a, b) => b.txn_at.localeCompare(a.txn_at));
  });
  readonly ms = computed(() => {
    const l = this.inMonth();
    const ins = l.filter((t) => t.direction === 'credit');
    const outs = l.filter((t) => t.direction === 'debit');
    return {
      count: l.length,
      in: ins.reduce((s, t) => s + t.amount, 0),
      inCount: ins.length,
      out: outs.reduce((s, t) => s + t.amount, 0),
      outCount: outs.length,
    };
  });
  readonly list = computed(() => this.inMonth().filter((t) => this.tab() === 'all' || (this.tab() === 'in' ? t.direction === 'credit' : t.direction === 'debit')));

  ngOnInit(): void {
    void this.svc.load();
  }

  /** Shares every account of this bank that has its number and IFSC saved. */
  async shareAll(): Promise<void> {
    const b = this.bank();
    if (!b) return;
    const list = this.accounts().length ? this.accounts() : this.shareable();
    const saved = (await Promise.all(list.map((a) => this.details.get(a.id)))).filter((d) => !!d);
    if (!saved.length) {
      await this.toast.show('Add the account number and IFSC below to share them');
      return;
    }
    try {
      const text = saved.map((d) => bankShareText(b.name, d)).join('\n\n');
      if ((await shareText(`${b.name} account details`, text)) === 'copied') await this.toast.show('Account details copied', 'success');
    } catch {
      // Share sheet closed.
    }
  }

  rowFor(id: string) {
    return this.rows().get(id) ?? null;
  }

  /** Which account or card of this bank the transaction was on. */
  via(t: Transaction): string {
    const a: BankAccount | undefined = this.bank()?.accounts.find((x) => x.id === t.bank_account_id);
    if (!a) return '';
    return a.account_type === 'credit_card' || a.account_type === 'debit_card' ? `Card ••${a.last4}` : `A/c ••${a.last4}`;
  }

  shift(d: number) {
    this.offset.update((o) => Math.min(0, o + d));
  }

  date(iso: string) {
    return shortDate(iso);
  }
}
