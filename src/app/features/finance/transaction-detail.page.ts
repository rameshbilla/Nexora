import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRouterOutlet, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { parseBankAlert } from '../../shared/domain/bank-alert-parser';
import { longDate, toIsoDate } from '../../shared/domain/dates';
import { Message, Transaction } from '../../shared/models/domain';
import { TxnIconComponent } from '../../shared/ui/txn-icon.component';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe } from '../../shared/ui/pipes';
import { goBack } from '../../shared/ui/go-back';
import { PaymentLinkService } from '../money/shared/payment-link.service';
import { PoliciesService } from '../policies/policies.service';
import { FinanceService } from './finance.service';
import { isCardPaymentCredit } from '../../shared/domain/card-emi';

interface Party {
  name: string;
  detail: string | null;
  icon: string;
}

const UPI_ID = /\b([a-z0-9._-]{2,}@[a-z][a-z0-9]{1,})\b/i;
const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

import { TranslateComponent } from '../../shared/ui/translate.component';

@Component({
  selector: 'nx-transaction-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, TxnIconComponent, TranslateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Transaction" fallback="/tabs/finance" />
      <main class="nx-page swipe" [class.settling]="!dragging()" [class.in-left]="slide() === 'left'" [class.in-right]="slide() === 'right'"
        [style.transform]="pageTransform()" [style.opacity]="pageOpacity()"
        data-no-tab-swipe (touchstart)="touchStart($event)" (touchmove)="touchMove($event)" (touchend)="touchEnd($event)" (touchcancel)="touchEnd($event)">
        @if (txn(); as t) {
          @if (siblings().length > 1) {
            <nav class="pager" aria-label="Next and previous transactions">
              <button class="nx-icon-btn" type="button" (click)="go(-1)" [disabled]="!prevId()" aria-label="Previous transaction"><ion-icon name="chevron-back"></ion-icon></button>
              <span class="nx-muted">{{ svc.navLabel() ? svc.navLabel() + ' · ' : '' }}{{ position() + 1 }} of {{ siblings().length }} · swipe to move</span>
              <button class="nx-icon-btn" type="button" (click)="go(1)" [disabled]="!nextId()" aria-label="Next transaction"><ion-icon name="chevron-forward"></ion-icon></button>
            </nav>
          }
          <section class="nx-card head">
            <span class="nx-amount big" [class.nx-in]="t.direction === 'credit'" [class.nx-out]="t.direction === 'debit'">{{ t.direction === 'credit' ? '+' : '−' }}{{ t.amount | inr }}</span>
            @if (svc.describe(t).bank; as b) { <span class="bankline"><nx-txn-icon [bank]="b" [direction]="t.direction" /> <span class="nx-muted">{{ b.name }}</span></span> }
            <b>{{ svc.describe(t).label }}</b>
            <span class="nx-muted">{{ when(t.txn_at) }}</span>
            <span class="nx-pill" [class.ok]="t.direction === 'credit'" [class.bad]="t.direction === 'debit'">{{ t.is_self_transfer ? 'Self transfer' : t.direction === 'credit' ? 'Money received' : 'Money sent' }}</span>
            @if (t.status === 'suggested') { <span class="nx-pill warn">Found automatically: please check</span> }
          </section>

          <section class="nx-card note">
            <label for="td-note"><ion-icon name="chatbox-ellipses-outline"></ion-icon> Comment</label>
            <textarea id="td-note" rows="2" maxlength="1000" placeholder="Add a note, e.g. &quot;Rent for December&quot; or &quot;Paid back to Susmitha&quot;" [value]="noteDraft()" (input)="noteDraft.set($any($event.target).value)"></textarea>
            @if (noteDraft().trim() !== svc.noteFor(t)) {
              <div class="noteacts">
                <button class="nx-btn sm" type="button" (click)="saveNote()" [disabled]="noteBusy()">{{ noteBusy() ? 'Saving…' : 'Save comment' }}</button>
                <button class="nx-btn sm outline" type="button" (click)="noteDraft.set(svc.noteFor(t))">Cancel</button>
              </div>
            }
          </section>

          @if (t.status === 'suggested') {
            <div class="nx-grid-2">
              <button class="nx-btn" type="button" (click)="confirm()" [disabled]="busy()">Looks right</button>
              <button class="nx-btn outline" type="button" (click)="reject()" [disabled]="busy()">Not mine</button>
            </div>
          }

          <!-- From → To -->
          @if (parties(); as p) {
            <section class="nx-card flow" aria-label="From and to">
              <div class="party">
                <span class="nx-tile blue"><ion-icon [name]="p.from.icon"></ion-icon></span>
                <span class="body"><span class="k">From</span><b>{{ p.from.name }}</b>@if (p.from.detail) { <span class="nx-muted">{{ p.from.detail }}</span> }</span>
              </div>
              <div class="arrow" aria-hidden="true"><ion-icon name="arrow-down"></ion-icon><span class="nx-muted">{{ t.amount | inr }} via {{ channel(t) }}</span></div>
              <div class="party">
                <span class="nx-tile green"><ion-icon [name]="p.to.icon"></ion-icon></span>
                <span class="body"><span class="k">To</span><b>{{ p.to.name }}</b>@if (p.to.detail) { <span class="nx-muted">{{ p.to.detail }}</span> }</span>
              </div>
            </section>
          }

          <dl class="nx-card nx-kv">
            <dt>Date &amp; time</dt><dd>{{ when(t.txn_at) }}, {{ clock(t.txn_at) }}</dd>
            <dt>Paid via</dt><dd>{{ channel(t) }}</dd>
            <dt>Reference / UTR</dt><dd class="ref">{{ t.reference ?? '—' }}</dd>
            <dt>Category</dt><dd>{{ svc.categoryName(t.category_id) }}</dd>
            <dt>Source</dt><dd>{{ sourceLabel(t.source) }}</dd>
            <dt>Note</dt><dd>{{ t.description }}</dd>
          </dl>

          <!-- Original message -->
          @if (message(); as m) {
            <section class="nx-card msg" aria-label="Original message">
              <div class="msg-head">
                <span class="nx-tile violet"><ion-icon [name]="m.channel === 'email' ? 'mail-outline' : 'chatbubble-ellipses-outline'"></ion-icon></span>
                <span class="body">
                  <b>{{ m.sender }}</b>
                  <span class="nx-muted">{{ m.channel === 'email' ? 'Email' : m.channel === 'sms' ? 'SMS' : 'Shared' }} · {{ when(m.received_at) }}, {{ clock(m.received_at) }}</span>
                </span>
                <button class="nx-icon-btn" type="button" (click)="copy(m)" aria-label="Copy message"><ion-icon name="copy-outline"></ion-icon></button>
              </div>
              @if (m.subject && m.channel === 'email') { <p class="subject">{{ m.subject }}</p> }
              <p class="body-text" [class.clamped]="!expanded()">{{ m.snippet }}</p>
              <nx-translate [text]="m.snippet" />
              <div class="msg-actions">
                @if (m.snippet.length > 180) {
                  <button class="nx-btn sm ghost" type="button" (click)="expanded.set(!expanded())">{{ expanded() ? 'Show less' : 'Show full message' }}</button>
                }
                <a class="nx-btn sm ghost" [routerLink]="['/messages', m.id]">Open in Messages <ion-icon name="arrow-forward"></ion-icon></a>
              </div>
            </section>
          } @else if (t.source_message_id) {
            <p class="nx-muted small">The original message is no longer stored (messages are kept for the period set in Privacy settings).</p>
          }

          @if (onCreditCard()) {
            <section class="nx-card cc" aria-label="Credit card">
              @if (t.direction === 'debit') {
                @if (emi(); as e) {
                  <span><ion-icon name="calendar-number-outline"></ion-icon> On EMI: {{ e.emi_amount | inr }} a month for {{ e.tenure_months }} months. Only the EMIs count in the card's payable.</span>
                  <a class="nx-btn sm outline" [routerLink]="['/finance/emis', e.id]">View EMI</a>
                } @else {
                  <span class="nx-muted">Bought on EMI? Convert it so only the monthly EMI counts in the card's payable.</span>
                  <a class="nx-btn sm outline" routerLink="/finance/emis/new" [queryParams]="{ txn: t.id }"><ion-icon name="calendar-number-outline"></ion-icon> Convert to EMI</a>
                }
              } @else if (paymentCredit()) {
                <span>Counted as a card bill payment: it reduces the card's payable.</span>
              } @else {
                <span>Counted as a refund: it does not reduce the card's payable (banks adjust refunds in a later statement).</span>
                <span class="nx-muted">Was this a bill payment? Tick "Transfer between my own accounts" below.</span>
              }
            </section>
          }

          <section class="nx-card">
            @if (loan(); as l) {
              <p class="loan">This is a payment in the loan {{ l.rec.kind === 'lent' ? 'to' : 'from' }} <b>{{ l.rec.person_name }}</b>. Change its amount, date or account in the loan, and it is updated here too.</p>
            } @else if (bill(); as b) {
              <p class="loan">This is the payment of your bill <b>{{ b.bill.name || b.bill.provider }}</b>. {{ t.source === 'manual' ? 'Change its amount, date or account in the bill, and it is updated here too.' : '' }} <a [routerLink]="[billLink(b.bill), b.bill.id]">Open bill</a></p>
            } @else if (t.source === 'manual') {
              <div class="nx-field when"><label for="td-date">Date</label><input id="td-date" type="date" [value]="dateOf(t.txn_at)" [max]="today" (change)="setDate($any($event.target).value, timeOf(t.txn_at))" [disabled]="busy()" /></div>
            }
            <div class="nx-field">
              <span class="catlbl"><label for="td-cat">Category</label><a routerLink="/finance/categories" [queryParams]="{ txn: t.id }">+ New category</a></span>
              <select id="td-cat" [value]="t.category_id ?? ''" (change)="setCategory($any($event.target).value)">
                <option value="">Uncategorized</option>
                @for (c of svc.categories(); track c.id) { <option [value]="c.id" [selected]="c.id === t.category_id">{{ c.name }}</option> }
              </select>
            </div>
            <div class="nx-field acc">
              <label for="td-acc">Account or card</label>
              <select id="td-acc" [disabled]="!!loan() || (!!bill() && t.source === 'manual')" (change)="setAccount($any($event.target).value)">
                <option value="" [selected]="!t.bank_account_id">Cash / not linked</option>
                @for (a of svc.accounts(); track a.id) { <option [value]="a.id" [selected]="a.id === t.bank_account_id">{{ a.bank_name }} ••{{ a.last4 }}</option> }
              </select>
            </div>
            @if (t.direction === 'debit' && (pol.policies().length || pol.loans().length)) {
              <div class="nx-field acc">
                <label for="td-for">Paid for (policy or loan)</label>
                <select id="td-for" (change)="setPaidFor($any($event.target).value)">
                  <option value="" [selected]="!t.linked_policy_id && !t.linked_loan_id">Nothing specific</option>
                  @for (p of pol.policies(); track p.id) { <option [value]="'p:' + p.id" [selected]="p.id === t.linked_policy_id">Premium: {{ p.plan_name }}{{ p.policy_no_last4 ? ' ••' + p.policy_no_last4 : '' }}</option> }
                  @for (l of pol.loans(); track l.id) { <option [value]="'l:' + l.id" [selected]="l.id === t.linked_loan_id">EMI: {{ l.lender }}{{ l.account_last4 ? ' ••' + l.account_last4 : '' }}</option> }
                </select>
              </div>
            }
            <label class="check">
              <input type="checkbox" [checked]="t.is_self_transfer" (change)="setTransfer($any($event.target).checked)" />
              Transfer between my own accounts
            </label>
          </section>

          @if (confirmDelete()) {
            <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm delete">
              <p>Delete this transaction? It will no longer count in your totals.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger" type="button" (click)="remove()">Delete</button>
                <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            @if (loan(); as l) {
              <a class="nx-btn outline edit" [routerLink]="['/lending', l.rec.id]" (click)="links.toEdit.set(l.payment.id)"><ion-icon name="create-outline"></ion-icon> Edit in the loan</a>
            } @else if (bill(); as b) {
              <a class="nx-btn outline edit" [routerLink]="[billLink(b.bill), b.bill.id]"><ion-icon name="receipt-outline"></ion-icon> Open the bill</a>
            } @else if (t.source === 'manual') {
              <a class="nx-btn outline edit" [routerLink]="['/money', t.id]"><ion-icon name="create-outline"></ion-icon> Edit details</a>
            }
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete transaction</button>
          }
        } @else {
          <nx-empty-state icon="receipt-outline" title="Transaction not found" text="It may have been deleted." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .edit { margin-bottom: 10px; }
    .loan { margin: 0 0 14px; font-size: 13.5px; }
    .loan a { color: var(--nx-primary); }
    .catlbl { display: flex; justify-content: space-between; align-items: baseline; }
    .catlbl a { color: var(--nx-primary); font: 500 12.5px var(--nx-font-body); text-decoration: none; }
    .head { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; }
    .big { font-size: 30px; }
    .bankline { display: inline-flex; align-items: center; gap: 10px; font-size: 13px; }
    .flow { display: flex; flex-direction: column; gap: 4px; }
    .party { display: flex; gap: 12px; align-items: center; }
    .party .body, .msg-head .body { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; font-size: 14.5px; overflow-wrap: anywhere; }
    .party .k { font-size: 11.5px; text-transform: uppercase; letter-spacing: .04em; color: var(--nx-muted); }
    .party .nx-muted, .msg-head .nx-muted { font-size: 12.5px; }
    .arrow { display: flex; align-items: center; gap: 10px; padding: 2px 0 2px 12px; color: var(--nx-muted); font-size: 12.5px; }
    .arrow ion-icon { font-size: 18px; color: var(--nx-primary); }
    .ref { overflow-wrap: anywhere; }
    .msg { display: flex; flex-direction: column; gap: 10px; }
    .msg-head { display: flex; gap: 12px; align-items: center; }
    .subject { margin: 0; font-weight: 600; font-size: 14px; }
    .body-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.5; background: var(--nx-surface-2); border-radius: 12px; padding: 12px; }
    .body-text.clamped { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
    .msg-actions { display: flex; flex-wrap: wrap; gap: 4px; justify-content: space-between; }
    .msg-actions .nx-btn { padding: 0 8px; }
    .acc { margin-top: 14px; }
    .small { font-size: 12.5px; margin: 0; }
    .check { display: flex; gap: 10px; align-items: center; font-size: 14px; margin-top: 14px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .warnbox p { margin: 0 0 12px; }
    .pager { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; margin-bottom: 8px; }
    .pager .nx-icon-btn:disabled { opacity: .3; }
    .swipe { will-change: transform; touch-action: pan-y; }
    .swipe.settling { transition: transform .2s ease-out, opacity .2s ease-out; }
    .swipe.in-right { animation: txInRight .28s cubic-bezier(.2,.8,.2,1); }
    .swipe.in-left { animation: txInLeft .28s cubic-bezier(.2,.8,.2,1); }
    @keyframes txInRight { from { transform: translateX(85%) rotate(3deg); opacity: .2; } to { transform: none; opacity: 1; } }
    @keyframes txInLeft { from { transform: translateX(-85%) rotate(-3deg); opacity: .2; } to { transform: none; opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .swipe.in-right, .swipe.in-left { animation: none; } .swipe.settling { transition: none; } }
    .note label { display: flex; gap: 6px; align-items: center; font: 600 13.5px var(--nx-font-display); margin-bottom: 6px; }
    .note textarea { width: 100%; box-sizing: border-box; border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 11px; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); resize: vertical; }
    .note textarea:focus { outline: none; border-color: var(--nx-primary); }
    .noteacts { display: flex; gap: 8px; margin-top: 8px; }
    .cc { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; font-size: 13.5px; }
    .cc span { display: flex; gap: 6px; align-items: flex-start; }
    .cc ion-icon { flex: none; margin-top: 2px; }
  `,
})
export class TransactionDetailPage implements OnInit {
  readonly svc = inject(FinanceService);
  readonly pol = inject(PoliciesService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly outlet = inject(IonRouterOutlet, { optional: true });
  readonly links = inject(PaymentLinkService);
  readonly id = input.required<string>();
  readonly txn = computed(() => this.svc.transactions().find((t) => t.id === this.id()));
  readonly message = computed(() => {
    const t = this.txn();
    return t ? this.svc.sourceMessage(t) : null;
  });
  /** The lending payment this entry was made for (not for the bank's own records). */
  readonly loan = computed(() => (this.txn()?.source === 'manual' ? this.links.loanPaymentOf(this.id()) : null));
  /** The bill this entry paid. */
  readonly bill = computed(() => this.links.billPaymentOf(this.id()));
  billLink(b: { bill_type: string }): string {
    return b.bill_type === 'credit_card' ? '/finance/bills' : '/bills';
  }
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);

  // ---- credit card: EMI for a spend, payment vs refund for a credit
  readonly onCreditCard = computed(() => {
    const t = this.txn();
    return !!t?.bank_account_id && this.svc.accounts().find((a) => a.id === t.bank_account_id)?.account_type === 'credit_card';
  });
  readonly emi = computed(() => (this.txn() ? this.svc.emiForTransaction(this.txn()!.id) : undefined));
  readonly paymentCredit = computed(() => {
    const t = this.txn();
    const m = this.message();
    return !!t && isCardPaymentCredit(t, m ? `${m.subject ?? ''}\n${m.snippet}` : '');
  });

  // ---- comment
  readonly noteDraft = signal('');
  readonly noteBusy = signal(false);
  private readonly noteSync = effect(() => {
    const t = this.txn();
    this.svc.loadNotes();
    this.noteDraft.set(t ? this.svc.noteFor(t) : '');
  });

  async saveNote(): Promise<void> {
    const t = this.txn();
    if (!t || this.noteBusy()) return;
    this.noteBusy.set(true);
    try {
      const where = await this.svc.setNote(t.id, this.noteDraft());
      this.noteDraft.set(this.svc.noteFor(this.txn() ?? t));
      await this.toast.show(where === 'server' ? 'Comment saved' : 'Comment saved on this phone', 'success');
    } finally {
      this.noteBusy.set(false);
    }
  }

  // ---- next / previous (swipe), like the message screen
  readonly siblings = computed(() => {
    const id = this.id();
    const nav = this.svc.navIds();
    const live = new Set(this.svc.transactions().map((t) => t.id));
    return nav.includes(id) ? nav.filter((x) => x === id || live.has(x)) : [];
  });
  readonly position = computed(() => this.siblings().indexOf(this.id()));
  readonly prevId = computed(() => (this.position() > 0 ? this.siblings()[this.position() - 1] : null));
  readonly nextId = computed(() => {
    const p = this.position();
    return p >= 0 && p < this.siblings().length - 1 ? this.siblings()[p + 1] : null;
  });
  readonly slide = signal<'left' | 'right' | null>(null);
  readonly dragX = signal(0);
  readonly dragging = signal(false);
  readonly pageTransform = computed(() => {
    const x = this.dragX();
    return x ? `translateX(${x}px) rotate(${x / 30}deg)` : null;
  });
  readonly pageOpacity = computed(() => {
    const x = Math.abs(this.dragX());
    return x ? String(Math.max(0.35, 1 - x / 600)) : null;
  });
  private touchX = 0;
  private touchY = 0;
  private axis: 'x' | 'y' | null = null;
  private moving = false;

  touchStart(e: TouchEvent) {
    const tag = (e.target as HTMLElement | null)?.tagName;
    this.axis = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || this.moving || this.siblings().length < 2 ? 'y' : null;
    this.touchX = e.changedTouches[0].clientX;
    this.touchY = e.changedTouches[0].clientY;
  }

  touchMove(e: TouchEvent) {
    if (this.axis === 'y') return;
    const dx = e.changedTouches[0].clientX - this.touchX;
    const dy = e.changedTouches[0].clientY - this.touchY;
    if (!this.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      this.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (this.axis === 'y') return;
      this.dragging.set(true);
    }
    const hasTarget = dx < 0 ? !!this.nextId() : !!this.prevId();
    this.dragX.set(hasTarget ? dx : dx / 4);
  }

  touchEnd(e: TouchEvent) {
    const wasDrag = this.axis === 'x';
    this.axis = null;
    if (!wasDrag) return;
    this.dragging.set(false);
    const dx = e.changedTouches[0].clientX - this.touchX;
    const step = dx < 0 ? 1 : -1;
    if (Math.abs(dx) < 80 || !(step > 0 ? this.nextId() : this.prevId())) {
      this.dragX.set(0);
      return;
    }
    this.go(step);
  }

  /** Slides this transaction off-screen and opens the next (+1) or previous (-1) one. */
  go(step: 1 | -1) {
    const target = step > 0 ? this.nextId() : this.prevId();
    if (!target || this.moving) return;
    this.moving = true;
    this.dragging.set(false);
    this.dragX.set(step > 0 ? -window.innerWidth : window.innerWidth);
    setTimeout(() => {
      this.confirmDelete.set(false);
      this.expanded.set(false);
      this.svc.enterFrom.set(step > 0 ? 'right' : 'left');
      void this.nav.navigateForward(['/finance/transactions', target], { replaceUrl: true, animated: false }).finally(() => {
        this.moving = false;
        this.dragX.set(0);
        this.playEnter();
      });
    }, 170);
  }

  private playEnter() {
    const from = this.svc.enterFrom();
    if (!from) return;
    this.svc.enterFrom.set(null);
    this.slide.set(from);
    setTimeout(() => this.slide.set(null), 300);
  }

  constructor() {
    this.playEnter();
  }
  readonly expanded = signal(false);

  /** Who paid whom. My side is the linked account; the other side is the payee/payer from the alert. */
  readonly parties = computed<{ from: Party; to: Party } | null>(() => {
    const t = this.txn();
    if (!t) return null;
    const m = this.message();
    const parsed = m ? parseBankAlert(m.snippet) : null;
    const upi = m?.snippet.match(UPI_ID)?.[1] ?? null;

    const mine: Party = {
      name: this.svc.accountFull(t.bank_account_id) ?? (parsed?.accountLast4 ? `${parsed.bank ?? 'Account'} ••${parsed.accountLast4}` : t.channel === 'cash' ? 'Cash' : 'Your account'),
      detail: t.bank_account_id ? 'Your account' : parsed?.accountLast4 ? 'Not added in Nexora yet: add it in Banks or Cards' : null,
      icon: this.isCard(t) ? 'card-outline' : 'business-outline',
    };
    const other: Party = {
      name: t.counterparty || parsed?.counterparty || (t.direction === 'credit' ? 'Sender' : 'Payee'),
      detail: [upi && !t.counterparty.toLowerCase().includes(upi.toLowerCase()) ? `UPI ${upi}` : null, t.is_self_transfer ? 'Your own account' : null].filter(Boolean).join(' · ') || null,
      icon: t.is_self_transfer ? 'wallet-outline' : t.direction === 'credit' ? 'person-outline' : 'storefront-outline',
    };
    return t.direction === 'debit' ? { from: mine, to: other } : { from: other, to: mine };
  });

  ngOnInit(): void {
    void this.svc.load();
    void this.svc.loadMessages();
    void this.links.loadLoanPayments();
    void this.links.loadBillPayments();
    void this.pol.load();
  }

  when(iso: string) {
    return longDate(iso);
  }

  clock(iso: string) {
    return time.format(new Date(iso));
  }

  channel(t: Transaction) {
    return { upi: 'UPI', neft: 'NEFT', imps: 'IMPS', rtgs: 'RTGS', atm: 'ATM', card: 'Card', netbanking: 'Net banking', cheque: 'Cheque', cash: 'Cash', other: 'Other' }[t.channel] ?? t.channel;
  }

  private isCard(t: Transaction) {
    return t.channel === 'card' || this.svc.accounts().find((a) => a.id === t.bank_account_id)?.account_type === 'credit_card';
  }

  sourceLabel(s: string) {
    return { email: 'Email alert', sms: 'SMS alert', shared: 'Shared to Nexora', manual: 'Added by you', import: 'Statement import' }[s] ?? s;
  }

  async copy(m: Message): Promise<void> {
    try {
      await navigator.clipboard.writeText(m.snippet);
      await this.toast.show('Message copied', 'success');
    } catch {
      await this.toast.show('Could not copy on this device.', 'info');
    }
  }

  private async run(fn: () => Promise<unknown>, done: string) {
    this.busy.set(true);
    try {
      await fn();
      await this.toast.show(done, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  confirm() {
    return this.run(() => this.svc.confirm(this.id()), 'Confirmed');
  }
  async reject() {
    await this.run(() => this.svc.reject(this.id()), 'Removed from your totals');
    await goBack(this.outlet, this.nav, '/tabs/finance');
  }
  async setCategory(v: string) {
    this.busy.set(true);
    try {
      const r = await this.svc.setCategory(this.id(), v || null);
      const name = this.svc.categoryName(v || null);
      await this.toast.show(
        v && r.payee ? `Category updated. Future ${r.payee} payments will be ${name}${r.others ? `; ${r.others} earlier one${r.others === 1 ? '' : 's'} updated too` : ''}.` : 'Category updated',
        'success',
      );
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
  setPaidFor(v: string) {
    const [kind, id] = v.split(':');
    return this.run(
      () => (v ? this.pol.linkPayment(this.id(), kind === 'p' ? { policyId: id } : { loanId: id }) : this.pol.unlinkPayment(this.id())),
      v ? 'Linked' : 'Link removed',
    );
  }

  readonly today = toIsoDate(new Date());

  /** Local date "YYYY-MM-DD" and time "HH:MM" of a stored timestamp, for the date and time inputs. */
  dateOf(iso: string): string {
    return toIsoDate(new Date(iso));
  }
  timeOf(iso: string): string {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  setDate(date: string, time: string) {
    if (!date || !time) return;
    return this.run(() => this.svc.setDate(this.id(), date, time), 'Date updated');
  }

  setAccount(v: string) {
    return this.run(() => this.svc.setAccount(this.id(), v || null), 'Account updated');
  }
  setTransfer(v: boolean) {
    return this.run(() => this.svc.setSelfTransfer(this.id(), v), v ? 'Marked as transfer' : 'Counted in totals');
  }
  async remove() {
    await this.run(() => this.svc.remove(this.id()), 'Deleted');
    await goBack(this.outlet, this.nav, '/tabs/finance');
  }
}
