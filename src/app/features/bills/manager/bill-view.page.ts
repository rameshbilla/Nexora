import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { billTitle, frequencyLabel, maskedRef, payMethodLabel, pendingOf, REMINDER_CHOICES } from '../../../shared/domain/bills-manager';
import { relativeDue } from '../../../shared/domain/dates';
import { formatInr } from '../../../shared/domain/money';
import { refLast4 } from '../../../shared/domain/utility-bill';
import { BillPayment, FinanceAuditEntry } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../../shared/ui/pipes';
import { FinSheetComponent } from '../../money/shared/fin-ui';
import { FinanceFilesComponent } from '../../money/shared/finance-files.component';
import { FinanceFilesService } from '../../money/shared/finance-files.service';
import { PaymentLinkService } from '../../money/shared/payment-link.service';
import { BillsService } from '../bills.service';
import { ConsumerNumbersService, seriesKey } from '../consumer-numbers.service';
import { UtilityBillsService } from '../utility-bills.service';
import { BillConfirmComponent, billPill, BillRowComponent, BillsScreen } from './bills-ui';

const FIELD: Record<string, string> = {
  expected_amount: 'Amount', due_date: 'Due date', billing_date: 'Billing date', paid_amount: 'Paid', paid_at: 'Payment date', method: 'Method', name: 'Name', provider: 'Provider', notes: 'Notes',
  cancelled_at: 'Cancelled', reference: 'Reference', payment_method: 'Payment method',
};

@Component({
  selector: 'nx-bill-view',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, FinanceFilesComponent, FinSheetComponent, BillConfirmComponent, BillRowComponent, InrPipe, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Bill details" fallback="/bills">
        @if (view()) { <a class="nx-icon-btn" [routerLink]="['/bills', id(), 'edit']" aria-label="Edit bill"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (view(); as v) {
          <section class="nx-hero head">
            <span class="rowx"><ion-icon [name]="cat()?.icon ?? 'receipt-outline'"></ion-icon> {{ cat()?.name }}</span>
            <span class="t">{{ title() }}</span>
            <span class="nx-amount big">{{ v.bill.amount_estimated ? '~' : '' }}{{ v.bill.expected_amount | inr }}</span>
            <span class="rowx"><span class="st">{{ pill().label }}</span> {{ v.status === 'paid' ? 'Due ' : due() + ' · ' }}{{ v.bill.due_date | longDate }}</span>
            @if (v.status !== 'cancelled') {
              <div class="bar" role="img" [attr.aria-label]="pct() + '% paid'"><i [style.width.%]="pct()"></i></div>
              <span class="split"><span>Paid {{ v.paidAmount | inr }}</span><span>Pending {{ pending() | inr }}</span></span>
            }
          </section>
          @if (v.bill.amount_estimated) {
            <div class="nx-banner warn"><ion-icon name="alert-circle-outline"></ion-icon><span>This amount is an estimate from your last bill. <a class="link" [routerLink]="['/bills', id(), 'edit']">Enter the real amount</a></span></div>
          }
          @if (v.status === 'cancelled') {
            <button class="nx-btn outline" type="button" (click)="cancel(false)" [disabled]="busy()">Restore this bill</button>
          } @else if (pending()) {
            <a class="nx-btn" [routerLink]="['/bills', id(), 'pay']"><ion-icon name="add"></ion-icon> Add payment</a>
            @if (suggested(); as n) { <p class="nx-muted small center">{{ n === 1 ? 'A bank payment looks' : n + ' bank payments look' }} like this bill. Open Add payment to link it.</p> }
          }

          <section class="nx-card">
            <dl class="nx-kv">
              <dt>Provider</dt><dd>{{ v.bill.provider || '–' }}</dd>
              <dt>Billing period</dt><dd>{{ svc.period(v.bill) }}</dd>
              @if (v.bill.billing_date) { <dt>Billing date</dt><dd>{{ v.bill.billing_date | longDate }}</dd> }
              <dt>Due date</dt><dd>{{ v.bill.due_date | longDate }}</dd>
              @if (v.bill.payment_method) { <dt>Payment method</dt><dd>{{ method(v.bill.payment_method) }}</dd> }
              @if (v.bill.autopay) { <dt>Autopay</dt><dd>Yes</dd> }
              <dt>Reminders</dt><dd>{{ reminders() }}</dd>
            </dl>
            @if (tpl(); as t) {
              <a class="link rec" [routerLink]="t.frequency === 'daily' ? ['/bills/daily', t.id] : ['/bills/recurring']"><ion-icon name="repeat-outline"></ion-icon> {{ t.frequency === 'daily' ? 'See the daily entries' : freq() + ' bill' }}</a>
            } @else if (v.bill.recurrence !== 'none') {
              <button class="link rec" type="button" (click)="convert()" [disabled]="busy()"><ion-icon name="repeat-outline"></ion-icon> Repeats when paid. Manage it as a recurring bill</button>
            }
            @if (v.bill.notes) { <p class="notes">{{ v.bill.notes }}</p> }
          </section>

          @if (!isDaily()) {
            <section class="nx-card stack">
              <div class="rowx">
                <span class="grow"><small class="nx-muted">Consumer / account number</small><br /><b class="ref">{{ shown() ? fullRef() : masked() || 'Not added' }}</b></span>
                @if (fullRef()) { <button class="nx-icon-btn" type="button" (click)="shown.set(!shown())" [attr.aria-label]="shown() ? 'Hide number' : 'Show number'"><ion-icon [name]="shown() ? 'eye-off-outline' : 'eye-outline'"></ion-icon></button> }
                <button class="nx-btn sm ghost" type="button" (click)="startRef()">{{ masked() ? 'Edit' : 'Add' }}</button>
              </div>
              <button class="nx-btn outline" type="button" (click)="fetch()" [disabled]="utility.fetching() === id()"><ion-icon name="refresh-outline"></ion-icon> {{ utility.fetching() === id() ? 'Checking your messages…' : 'Fetch latest bill from messages' }}</button>
            </section>
          }

          <section class="nx-card stack">
            <div class="nx-section-head"><h2>Payments</h2>@if (payments().length) { <span class="nx-muted small">{{ v.paidAmount | inr }}</span> }</div>
            @for (p of payments(); track p.id) {
              <div class="pay">
                <a class="grow plain" [routerLink]="['/bills', id(), 'pay']" [queryParams]="{ payment: p.id }">
                  <b>{{ p.paid_amount | inr }}</b>
                  <span class="nx-muted small">{{ p.paid_at | longDate }}{{ p.method ? ' · ' + method(p.method) : '' }}{{ from(p) }}</span>
                  @if (p.reference || p.notes) { <span class="nx-muted small">{{ p.reference ? 'Ref ' + p.reference : '' }}{{ p.reference && p.notes ? ' · ' : '' }}{{ p.notes }}</span> }
                  @if (files.countOf('bill_payment', p.id); as n) { <span class="small"><ion-icon name="attach-outline"></ion-icon> {{ n }} {{ n === 1 ? 'receipt' : 'receipts' }}</span> }
                </a>
                <button class="nx-icon-btn" type="button" (click)="deleting.set(p)" aria-label="Delete payment"><ion-icon name="trash-outline"></ion-icon></button>
              </div>
            } @empty { <p class="nx-muted small">No payments yet.</p> }
          </section>

          <section class="nx-card"><nx-finance-files type="bill" [entityId]="id()" label="Bill documents" [replaceable]="true" /></section>

          @if (others().length) {
            <div class="nx-section-head"><h2>Other bills in this series</h2><a routerLink="/bills/all" [queryParams]="{ series: tpl()!.id }">See all</a></div>
            <div class="nx-list">@for (o of others(); track o.bill.id) { <nx-bill-row [view]="o" /> }</div>
          }

          <section class="nx-card stack">
            <button class="link left" type="button" (click)="toggleAudit()"><ion-icon name="time-outline"></ion-icon> {{ audit() ? 'Hide change history' : 'Change history' }}</button>
            @if (audit(); as list) {
              @for (a of list; track a.id) { <div class="small"><b>{{ a.at | longDate }}</b> · {{ describe(a) }}</div> } @empty { <p class="nx-muted small">No changes recorded.</p> }
            }
          </section>

          @if (v.status !== 'cancelled' && !isDaily() && v.status !== 'paid') { <button class="nx-btn outline" type="button" (click)="asking.set('cancel')"><ion-icon name="ban-outline"></ion-icon> Cancel this bill</button> }
          <button class="nx-btn danger" type="button" (click)="asking.set('delete')"><ion-icon name="trash-outline"></ion-icon> Delete bill</button>
        } @else if (!ready()) {
          <nx-skeleton-list [count]="5" />
        } @else {
          @if (svc.error(); as e) { <nx-error-state [message]="e" /> }
          <nx-empty-state icon="receipt-outline" title="Bill not found" text="It may have been deleted."><a class="nx-btn sm" routerLink="/bills">Open Bills</a></nx-empty-state>
        }
      </main>

      @if (editingRef()) {
        <nx-fin-sheet title="Consumer number" (closed)="editingRef.set(false)">
          <div class="nx-field"><label for="bv-ref">As printed on your bill</label><input id="bv-ref" [value]="refDraft()" (input)="refDraft.set($any($event.target).value)" maxlength="30" autocapitalize="characters" autocomplete="off" /></div>
          <p class="nx-muted small">The full number stays on this phone.</p>
          <button class="nx-btn" type="button" (click)="saveRef()" [disabled]="busy()">Save</button>
        </nx-fin-sheet>
      }
      @if (asking() === 'delete') {
        <nx-bill-confirm title="Delete this bill?" [text]="deleteText()" [busy]="busy()" (confirmed)="remove()" (closed)="asking.set(null)" />
      }
      @if (asking() === 'cancel') {
        <nx-bill-confirm title="Cancel this bill?" text="It stays in your history as cancelled, is left out of totals, and its reminders stop. Payments already recorded are kept." action="Cancel bill" cancel="Keep" [busy]="busy()" (confirmed)="cancel(true)" (closed)="asking.set(null)" />
      }
      @if (deleting(); as p) {
        <nx-bill-confirm title="Delete this payment?" [text]="paymentText(p)" [busy]="busy()" (confirmed)="removePayment(p)" (closed)="deleting.set(null)" />
      }
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; }
    .t { font: 600 18px var(--nx-font-display); overflow-wrap: anywhere; }
    .big { font-size: 32px; }
    .st { background: rgba(255, 255, 255, .2); border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 600; }
    .split { display: flex; justify-content: space-between; }
    .nx-kv { margin: 0; grid-template-columns: auto 1fr; }
    .nx-kv dt { white-space: nowrap; }
    .nx-kv dd { overflow-wrap: anywhere; }
    .rec { display: inline-flex; align-items: center; gap: 6px; margin-top: 14px; text-align: left; }
    .notes { margin-top: 12px; font-size: 13.5px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .ref { overflow-wrap: anywhere; }
    .pay { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--nx-line); padding-top: 10px; }
    .plain { display: flex; flex-direction: column; gap: 2px; text-decoration: none; color: inherit; overflow-wrap: anywhere; }
    .left { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; }
  `,
})
export class BillViewPage extends BillsScreen implements OnInit {
  readonly utility = inject(UtilityBillsService);
  readonly files = inject(FinanceFilesService);
  private readonly numbers = inject(ConsumerNumbersService);
  private readonly links = inject(PaymentLinkService);
  private readonly bills = inject(BillsService);
  readonly id = input.required<string>();

  readonly view = computed(() => this.svc.view(this.id()));
  readonly title = computed(() => (this.view() ? billTitle(this.view()!.bill) : ''));
  readonly cat = computed(() => (this.view() ? this.svc.category(this.view()!.bill) : null));
  readonly pill = computed(() => billPill(this.view()!));
  readonly pending = computed(() => (this.view() ? pendingOf(this.view()!) : 0));
  readonly pct = computed(() => {
    const v = this.view();
    return !v || !v.bill.expected_amount ? 0 : this.pending() === 0 ? 100 : Math.min(99, Math.floor((v.paidAmount / v.bill.expected_amount) * 100));
  });
  readonly due = computed(() => relativeDue(this.view()!.bill.due_date));
  readonly tpl = computed(() => this.svc.template(this.view()?.bill.template_id));
  readonly isDaily = computed(() => this.tpl()?.frequency === 'daily');
  readonly freq = computed(() => (this.tpl() ? frequencyLabel(this.tpl()!) : ''));
  readonly payments = computed(() => this.svc.paymentsOf(this.id()));
  readonly others = computed(() => (this.tpl() ? this.svc.views().filter((v) => v.bill.template_id === this.tpl()!.id && v.bill.id !== this.id()).reverse().slice(0, 4) : []));
  readonly suggested = computed(() => (this.view() ? this.bills.candidates(this.view()!.bill).length : 0));
  readonly reminders = computed(() => {
    const b = this.view()!.bill;
    if (b.remind_on === false) return 'Off';
    return b.remind_days ? REMINDER_CHOICES.filter((r) => b.remind_days!.includes(r.days)).map((r) => r.label).join(', ') || 'Off' : 'As in your settings';
  });
  readonly fullRef = computed(() => (this.view() ? this.numbers.get(this.view()!.bill) : null));
  readonly masked = computed(() => maskedRef(this.view()?.bill.consumer_ref_last4) || (this.fullRef() ? '••••' : ''));

  readonly shown = signal(false);
  readonly editingRef = signal(false);
  readonly refDraft = signal('');
  readonly asking = signal<'delete' | 'cancel' | null>(null);
  readonly deleting = signal<BillPayment | null>(null);
  readonly audit = signal<FinanceAuditEntry[] | null>(null);

  async ngOnInit(): Promise<void> {
    void this.numbers.load();
    await this.open();
    if (this.view()?.bill.bill_type === 'credit_card') await this.nav.navigateForward(['/finance/bills', this.id()], { replaceUrl: true, animated: false });
  }

  method = payMethodLabel;
  from(p: BillPayment): string {
    const l = this.links.label(p);
    return l && l !== 'Cash' ? ` · ${l}` : '';
  }

  deleteText(): string {
    const n = this.payments().length;
    return `The bill, its documents and its reminders are removed.${n ? ` The ${n === 1 ? 'expense' : `${n} expenses`} recorded for it in Daily Money ${n === 1 ? 'is' : 'are'} kept.` : ''}`;
  }
  paymentText(p: BillPayment): string {
    return `${formatInr(p.paid_amount)} becomes pending again, and the expense added for it in Daily Money is removed. A payment found in your bank messages stays in Daily Money.`;
  }

  async cancel(on: boolean): Promise<void> {
    await this.act(() => this.svc.setCancelled(this.view()!.bill, on), on ? 'Bill cancelled' : 'Bill restored');
    this.asking.set(null);
  }
  async remove(): Promise<void> {
    const ok = await this.act(() => this.svc.removeBill(this.view()!.bill), 'Bill deleted');
    this.asking.set(null);
    if (ok) await this.back();
  }
  async removePayment(p: BillPayment): Promise<void> {
    await this.act(() => this.svc.removePayment(p), 'Payment deleted');
    this.deleting.set(null);
  }
  async convert(): Promise<void> {
    await this.act(() => this.svc.convert(this.view()!.bill), 'Now a recurring bill');
  }

  startRef(): void {
    this.refDraft.set(this.fullRef() ?? '');
    this.editingRef.set(true);
  }
  /** Saves the number on the phone; its last 4 digits go on every bill of this biller. */
  async saveRef(): Promise<void> {
    const b = this.view()!.bill;
    const ref = this.refDraft().trim();
    const last4 = refLast4(ref);
    if (ref && !(last4 && /^[A-Za-z0-9][A-Za-z0-9 /-]{2,29}$/.test(ref))) {
      await this.toast.show('Enter the number as printed on your bill (at least 4 digits).', 'error');
      return;
    }
    const ok = await this.act(async () => {
      if (last4 !== b.consumer_ref_last4) {
        const key = seriesKey(b);
        for (const v of this.svc.views().filter((x) => seriesKey(x.bill) === key)) await this.svc.updateBill(v.bill, { consumer_ref_last4: last4 });
        const t = this.tpl();
        if (t) await this.svc.updateTemplate(t, { consumer_ref_last4: last4 });
        await this.numbers.set(b, null);
      }
      await this.numbers.set({ ...b, consumer_ref_last4: last4 }, ref || null);
    }, ref ? 'Consumer number saved' : 'Consumer number removed');
    if (ok) this.editingRef.set(false);
  }

  /** Looks through saved messages for this biller's latest bill. */
  async fetch(): Promise<void> {
    const b = this.view()!.bill;
    try {
      const r = await this.utility.fetchFor(b);
      if (r.kind === 'updated' || r.kind === 'added') {
        await this.toast.show(`Latest bill: ${formatInr(r.bill.expected_amount)} due ${relativeDue(r.bill.due_date)}`, 'success');
        if (r.bill.id !== b.id) await this.nav.navigateForward(['/bills', r.bill.id]);
      } else if (r.kind === 'paid') await this.toast.show('Payment found', 'success');
      else await this.toast.show(this.masked() ? 'No new bill in your messages yet.' : 'Add your consumer number so Nexora can find this biller’s messages.', 'info');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async toggleAudit(): Promise<void> {
    if (this.audit()) this.audit.set(null);
    else await this.act(async () => this.audit.set(await this.svc.audit(this.id())));
  }
  describe(a: FinanceAuditEntry): string {
    const what = a.table_name === 'bill_payments' ? 'Payment' : 'Bill';
    const before = a.old_row ?? {};
    const now = a.new_row ?? {};
    const value = (k: string, v: unknown) => (v === null || v === undefined || v === '' ? 'none' : k.endsWith('amount') ? formatInr(Number(v)) : k === 'method' || k === 'payment_method' ? payMethodLabel(v as BillPayment['method']) : k.endsWith('_at') ? String(v).slice(0, 10) : String(v));
    if (a.action === 'insert') return `${what} added`;
    if (a.action === 'delete' || (now['deleted_at'] && !before['deleted_at'])) return `${what} deleted${before['paid_amount'] ? `: ${formatInr(Number(before['paid_amount']))}` : ''}`;
    const changes = Object.keys(FIELD).filter((k) => k in now && String(before[k] ?? '') !== String(now[k] ?? '')).map((k) => `${FIELD[k]} ${value(k, before[k])} → ${value(k, now[k])}`);
    return changes.length ? `${what}: ${changes.join(', ')}` : `${what} updated`;
  }
}
