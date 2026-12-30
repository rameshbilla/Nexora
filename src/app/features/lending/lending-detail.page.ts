import { countText, MoneyGroup, moneyGroups } from '../../shared/domain/lending-interest';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnInit, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { isShareCancel } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { emiSchedule, LedgerRow, METHOD_LABEL, paymentError, rateLabel, SCHEDULE_LABEL } from '../../shared/domain/lending';
import { formatInr, parseRupees } from '../../shared/domain/money';
import { PAY_MODES } from '../../shared/domain/money-manager';
import { FinanceAuditEntry, LendingPayment, PayMode } from '../../shared/models/domain';
import { ReceiptSheetComponent } from '../portal/receipt-sheet.component';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FinanceFilesComponent } from '../money/shared/finance-files.component';
import { FinanceFilesService } from '../money/shared/finance-files.service';
import { FinSheetComponent, parseRateBps, rateText, rupeesText } from '../money/shared/fin-ui';
import { csvAmount, financePdf, pdfInr, saveExport } from '../money/shared/finance-export';
import { LendingShareComponent } from './lending-share.component';
import { LendingItem, LendingService, PaymentInput } from './lending.service';
import { PaidFromComponent } from '../money/shared/paid-from.component';
import { PAY_CASH, PAY_NONE, PaymentLinkService, PaySource } from '../money/shared/payment-link.service';

type Sheet = 'pay' | 'give' | 'rate' | 'export' | null;

interface PayForm {
  amount: string;
  date: string;
  mode: PayMode;
  principal: string;
  interest: string;
  notes: string;
  /** UPI / bank reference: printed on the receipt the borrower gets. */
  reference: string;
  source: PaySource;
}

const STATUS_TEXT = { settled: 'Settled', overdue: 'Overdue', due_soon: 'Due soon', active: 'Active' } as const;

/** One lending or borrowing record: balances, payments, rate changes, EMI plan and change history. */
const GROUP_WORDS = {
  interest: { tab: 'Interest', tabBorrowed: 'Interest', lent: 'Interest received', borrowed: 'Interest paid', tile: 'green', icon: 'trending-up-outline' },
  principal: { tab: 'Principal', tabBorrowed: 'Principal', lent: 'Principal received', borrowed: 'Principal repaid', tile: 'violet', icon: 'arrow-down-outline' },
  given: { tab: 'Money lent', tabBorrowed: 'Borrowed', lent: 'Money lent', borrowed: 'Money borrowed', tile: 'amber', icon: 'arrow-up-outline' },
} as const;

@Component({
  selector: 'nx-lending-detail',
  imports: [LendingShareComponent, ThumbComponent, IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe, FinSheetComponent, FinanceFilesComponent, PaidFromComponent, ReceiptSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="item()?.rec?.person_name ?? 'Record'" fallback="/lending">
        @if (item()) {
          <button class="nx-icon-btn" type="button" (click)="sheet.set('export')" aria-label="Export statement"><ion-icon name="download-outline"></ion-icon></button>
          <a class="nx-icon-btn" [routerLink]="['/lending', id(), 'edit']" aria-label="Edit"><ion-icon name="create-outline"></ion-icon></a>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (item(); as it) {
          @let r = it.rec;
          @let s = it.sum.state;
          @let lent = r.kind === 'lent';
          <section class="nx-hero hero">
            <span class="lbl">{{ lent ? 'To collect' : 'I owe' }} · <b>{{ statusText[it.sum.status] }}</b></span>
            <b class="big">{{ s.totalDue | inr }}</b>
            <div class="grid">
              <div><span>Rate of interest</span><b>{{ rate(s.rate_bps, r.frequency) }}</b></div>
              <div><span>Principal outstanding</span><b>{{ s.principalOutstanding | inr }}</b></div>
              <div><span>Interest pending{{ it.int.monthCount ? ' · ' + count(it.int.monthCount, 'month') : ' (full months)' }}</span><b>{{ it.int.months | inr }}</b></div>
              @if (it.int.days) { <div><span>{{ it.int.dayCount ? count(it.int.dayCount, 'day') + ' since ' + (it.int.daysFrom | shortDate) : 'Running days' }} (not added)</span><b>{{ it.int.days | inr }}</b></div> }
              <div><span>{{ lent ? 'Principal received' : 'Principal repaid' }}</span><b>{{ s.principalReceived | inr }}</b></div>
              <div><span>{{ lent ? 'Interest received' : 'Interest paid' }}</span><b>{{ s.interestReceived | inr }}</b></div>
            </div>
            @if (it.sum.overdueAmount) {
              <span class="warn"><ion-icon name="alert-circle-outline"></ion-icon> {{ it.sum.overdueAmount | inr }} overdue</span>
            } @else if (it.sum.nextDue) {
              <span class="foot">Next due {{ it.sum.nextDue | shortDate }} · {{ it.sum.nextAmount | inr }}</span>
            }
          </section>

          <div class="actions">
            @if (!r.closed_on) {
              <button class="nx-btn" type="button" (click)="openPay()"><ion-icon name="add-circle-outline"></ion-icon> {{ lent ? 'Record payment received' : 'Record repayment' }}</button>
            }
            @if (lent && it.sum.status !== 'settled') {
              <button class="nx-btn outline" type="button" (click)="sharing.set(true)"><ion-icon name="logo-whatsapp"></ion-icon> Send interest details</button>
            }
            <div class="nx-grid-2">
              <button class="nx-btn outline sm" type="button" (click)="openRate()"><ion-icon name="trending-up-outline"></ion-icon> Change rate</button>
              <button class="nx-btn outline sm" type="button" (click)="openGive()"><ion-icon name="cash-outline"></ion-icon> {{ lent ? 'Lend more' : 'Borrow more' }}</button>
              @if (r.mobile) { <a class="nx-btn outline sm" [href]="'tel:' + r.mobile"><ion-icon name="call-outline"></ion-icon> Call</a> }
              <button class="nx-btn outline sm" type="button" (click)="toggleClosed()" [disabled]="busy()"><ion-icon [name]="r.closed_on ? 'refresh-outline' : 'checkmark-done-outline'"></ion-icon> {{ r.closed_on ? 'Reopen' : 'Mark settled' }}</button>
            </div>
          </div>

          <section class="nx-card facts">
            <div><span>{{ lent ? 'Lent' : 'Borrowed' }}</span><b>{{ r.principal | inr }} on {{ r.start_date | shortDate }}</b></div>
            @if (s.disbursed !== r.principal) { <div><span>Total given (with later amounts)</span><b>{{ s.disbursed | inr }}</b></div> }
            <div><span>Rate now</span><b>{{ rate(s.rate_bps, r.frequency) }}</b></div>
            <div><span>Calculation</span><b>{{ methodLabel[r.method] }}</b></div>
            <div><span>Repayment</span><b>{{ scheduleLabel[r.schedule] }}</b></div>
            @if (r.due_date) { <div><span>Due date</span><b>{{ r.due_date | shortDate }}</b></div> }
            <div><span>Interest for finished months</span><b>{{ s.interestAccrued | inr }}</b></div>
            @if (s.capitalised) { <div><span>Interest added to principal</span><b>{{ s.capitalised | inr }}</b></div> }
            @if (s.interestAdvance) { <div><span>Interest paid in advance</span><b>{{ s.interestAdvance | inr }}</b></div> }
            <div><span>Expected interest{{ r.due_date ? ' by due date' : '' }}</span><b>{{ it.sum.expectedInterest | inr }}</b></div>
            @if (r.mobile) { <div><span>Mobile</span><b>{{ r.mobile }}</b></div> }
            @if (r.closed_on) { <div><span>Settled on</span><b>{{ r.closed_on | shortDate }}</b></div> }
            @if (r.notes) { <p class="note">{{ r.notes }}</p> }
            <a class="person" [routerLink]="['/lending/person', personKey()]" [queryParams]="{ kind: r.kind }">All records with {{ r.person_name }} <ion-icon name="chevron-forward"></ion-icon></a>
          </section>

          @if (it.int.list.length || it.int.daysInterest) {
            <section class="nx-card facts" aria-label="Interest calculation">
              <h2>Interest by month</h2>
              @for (m of it.int.list.slice(0, allMonths() ? undefined : 6); track $index) {
                <div><span>{{ m.from | shortDate }} – {{ m.to | shortDate }}@if (m.on && s.disbursed !== r.principal) { <small>on {{ m.on | inr }}</small> }</span><b>{{ m.interest | inr }}<small [class]="m.pending ? 'nx-out' : 'nx-in'">{{ !m.pending ? (r.method === 'compound' ? 'Paid or added' : 'Paid') : m.pending < m.interest ? (m.pending | inr) + ' pending' : 'Pending' }}</small></b></div>
              } @empty { <p class="hint">The first month is not finished yet.</p> }
              @if (it.int.list.length > 6) { <button type="button" class="link more" (click)="allMonths.set(!allMonths())">{{ allMonths() ? 'Show fewer' : 'Show all ' + it.int.list.length }}</button> }
              <div class="sum"><span>Pending for full months</span><b>{{ it.int.months | inr }}</b></div>
            </section>
          }

          <div class="nx-segment money" role="tablist" aria-label="Money lent, principal and interest">
            @for (g of groups(); track g.key) {
              <button type="button" role="tab" [class.active]="tab() === g.key" [attr.aria-selected]="tab() === g.key" (click)="tab.set(g.key)">{{ lent ? words[g.key].tab : words[g.key].tabBorrowed }}<small>{{ g.total | inr }}</small></button>
            }
          </div>
          @if (shown(); as g) {
            @let w = words[g.key];
            <div class="nx-list" role="tabpanel" [attr.aria-label]="lent ? w.lent : w.borrowed">
              @for (p of g.rows; track $index) {
                <button type="button" class="nx-row pay" (click)="openPayment(p.id)" [disabled]="!p.id">
                  <nx-thumb [src]="photos.photoOf('lending_payment', p.id)"><span [class]="'nx-tile ' + w.tile"><ion-icon [name]="w.icon"></ion-icon></span></nx-thumb>
                  <span class="body">
                    <span class="title">{{ p.date | shortDate }} · {{ g.key !== 'given' ? modeOf(p.id) : !p.id ? 'First amount' : lent ? 'Lent more' : 'Borrowed more' }}</span>
                    @if (p.partOf) { <span class="sub">Part of a {{ p.partOf | inr }} payment</span> }
                    <span class="sub">{{ g.key === 'interest' ? 'Interest due' : 'Principal' }} after this: {{ p.after | inr }}</span>
                  </span>
                  <span class="trail" [class.nx-in]="g.key !== 'given' && lent">{{ p.amount | inr }}@if (files(p.id)) { <small><ion-icon name="attach-outline"></ion-icon>{{ files(p.id) }}</small> }</span>
                </button>
              } @empty {
                <p class="hint none">{{ g.key === 'interest' ? 'No interest ' : 'No principal ' }}{{ lent ? 'received' : 'paid' }} yet.</p>
              }
            </div>
          }

          @if (rates().length) {
            <div class="nx-section-head"><h2>Rate changes</h2></div>
            <div class="nx-list">
              @for (c of rates(); track c.id) {
                <div class="nx-row">
                  <span class="nx-tile violet"><ion-icon name="trending-up-outline"></ion-icon></span>
                  <span class="body"><span class="title">{{ rate(c.rate_bps, r.frequency) }} from {{ c.effective_date | shortDate }}</span>@if (c.note) { <span class="sub">{{ c.note }}</span> }</span>
                  <button class="nx-icon-btn" type="button" (click)="removeRate(c.id)" aria-label="Remove rate change"><ion-icon name="trash-outline"></ion-icon></button>
                </div>
              }
            </div>
          }

          @if (emi().length) {
            <div class="nx-section-head"><h2>EMI plan</h2><button class="nx-btn ghost sm" type="button" (click)="showEmi.set(!showEmi())">{{ showEmi() ? 'Hide' : 'Show ' + emi().length + ' months' }}</button></div>
            @if (showEmi()) {
              <div class="nx-card tbl" role="table" aria-label="EMI plan">
                <div class="tr th" role="row"><span>#</span><span>Due</span><span>EMI</span><span>Interest</span><span>Balance</span></div>
                @for (e of emi(); track e.no) {
                  <div class="tr" role="row" [class.past]="e.due <= today"><span>{{ e.no }}</span><span>{{ e.due | shortDate }}</span><span>{{ e.emi | inr }}</span><span>{{ e.interest | inr }}</span><span>{{ e.balance | inr }}</span></div>
                }
              </div>
            }
          }

          <section class="nx-card">
            <nx-finance-files type="lending_record" [entityId]="r.id" label="Agreements & documents" />
          </section>

          <div class="nx-section-head"><h2>Change history</h2>@if (audit() === null) { <button class="nx-btn ghost sm" type="button" (click)="loadAudit()" [disabled]="auditBusy()">{{ auditBusy() ? 'Loading…' : 'Show' }}</button> }</div>
          @if (audit(); as a) {
            <div class="nx-list">
              @for (e of a; track e.id) {
                <div class="nx-row"><span class="body"><span class="title">{{ auditText(e) }}</span><span class="sub">{{ e.at | shortDate }} · {{ time(e.at) }}</span></span></div>
              } @empty {
                <p class="hint">No changes recorded yet (history is kept on the server once you are online).</p>
              }
            </div>
          }

          @if (confirmDelete()) {
            <div class="nx-card confirm" role="alertdialog" aria-label="Confirm delete">
              <p>Delete this record with all its payments, rate changes and documents? This cannot be undone.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger sm" type="button" (click)="remove()" [disabled]="busy()">Delete</button>
                <button class="nx-btn outline sm" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="nx-btn ghost danger-text" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete record</button>
          }
        } @else if (!svc.loading()) {
          <nx-empty-state icon="cash-outline" title="Record not found" text="It may have been deleted." />
        }
      </main>

      @if (sheet() === 'pay' && item(); as it) {
        <nx-fin-sheet [title]="editing() ? 'Edit payment' : it.rec.kind === 'lent' ? 'Payment received' : 'Repayment made'" (closed)="sheet.set(null)">
          <div class="nx-grid-2">
            <div class="nx-field"><label for="p-amt">Amount (₹)</label><input id="p-amt" inputmode="decimal" [value]="pf().amount" (input)="setPay('amount', $any($event.target).value)" /></div>
            <div class="nx-field"><label for="p-date">Date</label><input id="p-date" type="date" [max]="today" [min]="it.rec.start_date" [value]="pf().date" (change)="setPay('date', $any($event.target).value)" /></div>
          </div>
          @if (payState(); as st) {
          <p class="hint">On {{ pf().date | shortDate }}: interest due {{ payInt()?.months ?? 0 | inr }}{{ payInt()?.monthCount ? ' for ' + count(payInt()!.monthCount, 'month') : '' }}, principal outstanding {{ st.principalOutstanding | inr }}.
            @if (payInt()?.months) { <button type="button" class="link" (click)="setPay('amount', rupee(payInt()!.months))">Interest due</button> }
            <button type="button" class="link" (click)="settleAll()">Full settlement{{ payInt()?.days ? ' (with ' + (payInt()!.dayCount ? count(payInt()!.dayCount!, 'day') : 'running days') + ')' : '' }}</button>
          </p>
          }
          <div class="split">
            <div class="nx-field"><label for="p-int">Towards interest (₹)</label><input id="p-int" inputmode="decimal" [value]="pf().interest" (input)="setSplit('interest', $any($event.target).value)" /></div>
            <div class="nx-field"><label for="p-pri">Towards principal (₹)</label><input id="p-pri" inputmode="decimal" [value]="pf().principal" (input)="setSplit('principal', $any($event.target).value)" /></div>
          </div>
          @if (extra(); as x) {
            <p class="hint">{{ x | inr }} is more than the interest due, so it is kept as interest paid in advance. <button type="button" class="link" (click)="extraToPrincipal()">Put it towards principal</button></p>
          } @else if (!interestFree()) { <p class="hint">Principal changes only when you enter it here.</p> }
          <div class="modes" role="radiogroup" aria-label="Payment method">
            @for (m of modes; track m.key) {
              <button type="button" role="radio" [class.on]="pf().mode === m.key" [attr.aria-checked]="pf().mode === m.key" (click)="setPay('mode', m.key)"><ion-icon [name]="m.icon"></ion-icon>{{ m.label }}</button>
            }
          </div>
          <nx-paid-from fieldId="p-from" [label]="it.rec.kind === 'lent' ? 'Received into' : 'Paid from'" [value]="pf().source" (valueChange)="setSource($event)" [note]="it.rec.kind === 'lent' ? 'Added to Finance as money received.' : 'Added to Finance as money paid out.'" />
          <div class="nx-field"><label for="p-ref">UPI / bank reference (optional)</label><input id="p-ref" maxlength="60" autocomplete="off" [value]="pf().reference" (input)="setPay('reference', $any($event.target).value)" /></div>
          <div class="nx-field"><label for="p-notes">Notes</label><input id="p-notes" maxlength="500" [value]="pf().notes" (input)="setPay('notes', $any($event.target).value)" /></div>
          @if (sheetError()) { <p class="err" role="alert">{{ sheetError() }}</p> }
          <button class="nx-btn" type="button" (click)="savePayment()" [disabled]="busy()">{{ busy() ? 'Saving…' : editing() ? 'Save changes' : 'Save payment' }}</button>
        </nx-fin-sheet>
      }

      @if (sheet() === 'give' && item(); as it) {
        <nx-fin-sheet [title]="editing() ? 'Edit amount added' : it.rec.kind === 'lent' ? 'Lend more' : 'Borrow more'" (closed)="sheet.set(null)">
          <p class="hint">Adds to the principal. Its interest counts in full months from the date given.</p>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="g-amt">Amount (₹)</label><input id="g-amt" inputmode="decimal" [value]="pf().amount" (input)="setPay('amount', $any($event.target).value)" /></div>
            <div class="nx-field"><label for="g-date">Date</label><input id="g-date" type="date" [max]="today" [min]="it.rec.start_date" [value]="pf().date" (change)="setPay('date', $any($event.target).value)" /></div>
          </div>
          <div class="modes" role="radiogroup" aria-label="Payment method">
            @for (m of modes; track m.key) {
              <button type="button" role="radio" [class.on]="pf().mode === m.key" [attr.aria-checked]="pf().mode === m.key" (click)="setPay('mode', m.key)"><ion-icon [name]="m.icon"></ion-icon>{{ m.label }}</button>
            }
          </div>
          <nx-paid-from fieldId="g-from" [label]="it.rec.kind === 'lent' ? 'Paid from' : 'Received into'" [value]="pf().source" (valueChange)="setSource($event)" [note]="it.rec.kind === 'lent' ? 'Added to Finance as money paid out.' : 'Added to Finance as money received.'" />
          <div class="nx-field"><label for="g-notes">Notes</label><input id="g-notes" maxlength="500" [value]="pf().notes" (input)="setPay('notes', $any($event.target).value)" /></div>
          @if (sheetError()) { <p class="err" role="alert">{{ sheetError() }}</p> }
          <button class="nx-btn" type="button" (click)="saveGive()" [disabled]="busy()">{{ busy() ? 'Saving…' : editing() ? 'Save changes' : 'Save' }}</button>
        </nx-fin-sheet>
      }

      @if (sheet() === 'rate' && item(); as it) {
        <nx-fin-sheet title="Change interest rate" (closed)="sheet.set(null)">
          <p class="hint">The new rate counts from the first month that starts on or after this date. Earlier months, and payments already recorded, are not changed.</p>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="r-rate">New rate (% {{ it.rec.frequency === 'monthly' ? 'a month' : it.rec.frequency === 'yearly' ? 'a year' : 'a day' }})</label><input id="r-rate" inputmode="decimal" [value]="rateForm().rate" (input)="rateForm.set({ rate: $any($event.target).value, date: rateForm().date, note: rateForm().note })" /></div>
            <div class="nx-field"><label for="r-date">From</label><input id="r-date" type="date" [min]="it.rec.start_date" [value]="rateForm().date" (change)="rateForm.set({ rate: rateForm().rate, date: $any($event.target).value, note: rateForm().note })" /></div>
          </div>
          <div class="nx-field"><label for="r-note">Reason (optional)</label><input id="r-note" maxlength="300" [value]="rateForm().note" (input)="rateForm.set({ rate: rateForm().rate, date: rateForm().date, note: $any($event.target).value })" /></div>
          @if (sheetError()) { <p class="err" role="alert">{{ sheetError() }}</p> }
          <button class="nx-btn" type="button" (click)="saveRate()" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save new rate' }}</button>
        </nx-fin-sheet>
      }

      @if (viewing(); as p) {
        <nx-fin-sheet [title]="(p.paid_on | shortDate) + ' · ' + (p.amount | inr)" (closed)="viewing.set(null)">
          <div class="facts">
            <div><span>Type</span><b>{{ p.kind === 'disbursement' ? 'Amount added to principal' : 'Payment' }}</b></div>
            @if (p.kind === 'payment') {
              <div><span>Towards interest</span><b>{{ p.interest_part | inr }}</b></div>
              <div><span>Towards principal</span><b>{{ p.principal_part | inr }}</b></div>
            }
            <div><span>Method</span><b>{{ modeOf(p.id) }}</b></div>
            @if (p.reference) { <div><span>Reference</span><b>{{ p.reference }}</b></div> }
            @if (svc.paidFrom(p)) { <div><span>{{ (item()?.rec?.kind === 'lent') === (p.kind === 'payment') ? 'Received into' : 'Paid from' }}</span><b>{{ svc.paidFrom(p) }}</b></div> }
            @if (p.transaction_id) { <div><span>Finance</span><b><a [routerLink]="['/finance/transactions', p.transaction_id]">View entry</a></b></div> }
            @if (rowOf(p.id); as w) { <div><span>Balance after</span><b>{{ w.principalAfter | inr }} + {{ w.interestPendingAfter | inr }} interest</b></div> }
            @if (p.notes) { <p class="note">{{ p.notes }}</p> }
          </div>
          @if (financeAmount(p); as fa) {
            <p class="hint">Finance shows {{ fa | inr }} for this payment, but the loan counts {{ p.amount | inr }}. <button type="button" class="link" (click)="openEdit(p, fa)">Use {{ fa | inr }} here too</button></p>
          }
          <button class="nx-btn" type="button" (click)="openEdit(p)"><ion-icon name="create-outline"></ion-icon> {{ p.kind === 'disbursement' ? 'Edit amount' : 'Edit payment' }}</button>
          @if (p.kind === 'payment' && p.principal_part && !interestFree()) { <button class="nx-btn outline" type="button" (click)="allToInterest(p)">Count the {{ p.principal_part | inr }} principal as interest</button> }
          @if (p.kind === 'payment' && item()?.rec?.kind === 'lent') { <button class="nx-btn outline" type="button" (click)="receipt.set(p.id); viewing.set(null)"><ion-icon name="receipt-outline"></ion-icon> Payment receipt (PDF)</button> }
          <nx-finance-files type="lending_payment" [entityId]="p.id" label="Receipts" />
          @if (confirmPayDelete()) {
            <div class="nx-grid-2">
              <button class="nx-btn danger sm" type="button" (click)="removePayment(p)" [disabled]="busy()">Delete payment</button>
              <button class="nx-btn outline sm" type="button" (click)="confirmPayDelete.set(false)">Cancel</button>
            </div>
          } @else {
            <button class="nx-btn ghost danger-text" type="button" (click)="confirmPayDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete this payment</button>
            <p class="hint">Every change is kept in the change history.</p>
          }
        </nx-fin-sheet>
      }

      @if (sharing() && item(); as it) { <nx-lending-share [items]="[it]" (closed)="sharing.set(false)" /> }

      @if (sheet() === 'export') {
        <nx-fin-sheet title="Export statement" (closed)="sheet.set(null)">
          <button class="nx-btn" type="button" (click)="export('pdf')" [disabled]="busy()"><ion-icon name="document-text-outline"></ion-icon> PDF statement</button>
          <button class="nx-btn outline" type="button" (click)="export('csv')" [disabled]="busy()"><ion-icon name="grid-outline"></ion-icon> Spreadsheet (CSV, opens in Excel)</button>
        </nx-fin-sheet>
      }
    </ion-content>
    @if (receipt(); as r) { <nx-receipt-sheet kind="loan" [paymentId]="r" (closed)="receipt.set(null)" /> }
  `,
  styles: `
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .lbl { font-size: 13px; opacity: .9; }
    .big { font: 700 28px var(--nx-font-display); }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .grid div { display: flex; flex-direction: column; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .grid .wide { grid-column: 1 / -1; }
    .facts span small { display: block; font-size: 11px; }
    .facts b small { display: block; font: 500 11px var(--nx-font-body); }
    .facts .sum { border-top: 1px solid var(--nx-line); padding-top: 8px; }
    .more { align-self: flex-start; padding: 4px 0; }
    .grid span { font-size: 11.5px; opacity: .85; }
    .grid b { font: 600 14px var(--nx-font-display); }
    .warn, .foot { display: flex; gap: 6px; align-items: center; font-size: 13px; font-weight: 600; margin-top: 6px; }
    .actions { display: flex; flex-direction: column; gap: 8px; }
    .actions a.nx-btn { text-decoration: none; }
    .facts { display: flex; flex-direction: column; gap: 8px; }
    .facts div { display: flex; justify-content: space-between; gap: 12px; font-size: 13.5px; }
    .facts span { color: var(--nx-muted); }
    .facts b { text-align: right; font-weight: 600; }
    .note { margin: 0; font-size: 13px; color: var(--nx-muted); white-space: pre-wrap; }
    .person { display: flex; align-items: center; justify-content: space-between; color: var(--nx-primary); font-size: 13.5px; font-weight: 600; text-decoration: none; padding-top: 4px; border-top: 1px solid var(--nx-line); }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .pay { width: 100%; text-align: left; border: 0; font: inherit; color: inherit; cursor: pointer; }
    .pay:disabled { cursor: default; opacity: 1; }
    .money button { min-width: 0; }
    .money small { display: block; font: 500 11.5px var(--nx-font-body); font-variant-numeric: tabular-nums; }
    .none { padding: 4px 2px; }
    .trail small { display: flex; align-items: center; justify-content: flex-end; gap: 2px; font: 400 11px var(--nx-font-body); color: var(--nx-muted); }
    .tbl { padding: 8px 10px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
    .tr { display: grid; grid-template-columns: 26px 1.1fr 1fr 1fr 1.1fr; gap: 6px; padding: 5px 0; border-bottom: 1px solid var(--nx-line); }
    .tr span:nth-child(n + 3) { text-align: right; }
    .th { font-weight: 600; color: var(--nx-muted); }
    .past { color: var(--nx-muted); }
    .hint { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    .link { border: 0; background: none; color: var(--nx-primary); font: 600 12.5px var(--nx-font-body); padding: 0 4px; cursor: pointer; text-decoration: underline; }
    .split { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .modes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .modes button { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 2px; border: 1.5px solid var(--nx-line); border-radius: 12px; background: var(--nx-surface); color: var(--nx-ink); font: 500 12px var(--nx-font-body); cursor: pointer; }
    .modes button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .err { color: var(--nx-danger); font-size: 12.5px; margin: 0; }
    .confirm p { margin: 0 0 10px; font-size: 14px; }
    .danger-text { color: var(--nx-danger); }
  `,
})
export class LendingDetailPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(LendingService);
  private readonly links = inject(PaymentLinkService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly fileSvc = inject(FinanceFilesService);
  readonly id = input.required<string>();

  readonly today = todayIso();
  readonly modes = PAY_MODES;
  readonly methodLabel = METHOD_LABEL;
  readonly scheduleLabel = SCHEDULE_LABEL;
  readonly statusText = STATUS_TEXT;
  readonly rate = rateLabel;
  readonly rupee = rupeesText;

  readonly item = computed(() => this.svc.byId(this.id()));
  readonly payments = computed(() => this.svc.paymentsOf(this.id()));
  /** Rate changes, latest first (ratesOf is oldest first for the interest calculation). */
  readonly rates = computed(() => [...this.svc.ratesOf(this.id())].reverse());
  readonly groups = computed(() => {
    const it = this.item();
    return it ? moneyGroups(it.rec, it.sum.state.rows) : [];
  });
  readonly words = GROUP_WORDS;
  readonly tab = signal<MoneyGroup['key']>('given');
  readonly shown = computed(() => this.groups().find((g) => g.key === this.tab()));
  readonly emi = computed(() => {
    const r = this.item()?.rec;
    return r ? emiSchedule(r) : [];
  });
  readonly personKey = computed(() => (this.item()?.rec.person_name ?? '').trim().toLowerCase().replace(/\s+/g, ' '));

  readonly sheet = signal<Sheet>(null);
  readonly sharing = signal(false);
  readonly viewing = signal<LendingPayment | null>(null);
  readonly receipt = signal<string | null>(null);
  /** The payment being corrected in the sheet; null while adding a new one. */
  readonly editing = signal<string | null>(null);
  readonly pf = signal<PayForm>(this.blankPay());
  readonly rateForm = signal({ rate: '', date: todayIso(), note: '' });
  readonly sheetError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly confirmPayDelete = signal(false);
  readonly showEmi = signal(false);
  readonly allMonths = signal(false);
  readonly count = countText;
  readonly audit = signal<FinanceAuditEntry[] | null>(null);
  readonly auditBusy = signal(false);

  /** Balances just before the payment being entered (on its date). */
  readonly payState = computed(() => {
    const r = this.item()?.rec;
    const d = this.pf().date || todayIso();
    return r ? this.svc.stateOn(r, d, this.editing()) : null;
  });

  readonly payInt = computed(() => {
    const r = this.item()?.rec;
    const st = this.payState();
    return r && st ? this.svc.interestOf(r, st, this.editing()) : null;
  });

  /** No interest at all on this loan: a payment can only be principal. */
  readonly interestFree = computed(() => {
    const r = this.item()?.rec;
    return !!r && !r.rate_bps && !this.rates().some((c) => c.rate_bps) && !this.payState()?.interestPending;
  });

  /** Entered as interest beyond what finished months owe (and could go to principal, if wanted). */
  readonly extra = computed(() => {
    const over = (parseRupees(this.pf().interest) ?? 0) - (this.payInt()?.months ?? 0);
    const room = (this.payState()?.principalOutstanding ?? 0) - (parseRupees(this.pf().principal) ?? 0);
    return Math.max(0, Math.min(over, room));
  });

  /** "Edit in the loan" was tapped on this payment's entry in Finance. */
  private readonly openFromFinance = effect(() => {
    const id = this.links.toEdit();
    const p = id && this.item() ? this.payments().find((x) => x.id === id) : undefined;
    if (!p) return;
    this.links.toEdit.set(null);
    untracked(() => this.openEdit(p));
  });

  ngOnInit(): void {
    void this.svc.load().catch(() => undefined);
  }

  ionViewWillEnter(): void {
    void this.svc.load().catch(() => undefined);
  }

  private blankPay(): PayForm {
    const source = this.links.lastSource();
    return { amount: '', date: todayIso(), mode: this.modeFor(source, 'cash'), principal: '', interest: '', notes: '', reference: '', source };
  }

  rowOf(id: string): LedgerRow | undefined {
    return this.item()?.sum.state.rows.find((x) => x.id === id);
  }

  files(id: string | undefined): number {
    return id ? this.fileSvc.countOf('lending_payment', id) : 0;
  }

  modeOf(id: string | undefined): string {
    const p = this.payments().find((x) => x.id === id);
    return p ? (PAY_MODES.find((m) => m.key === p.method)?.label ?? p.method) : '';
  }

  private linkNote(l: { adopted: boolean; transaction_id: string | null }): string {
    return l.adopted ? ' · linked to the bank’s SMS entry' : l.transaction_id ? ' · added to Finance' : '';
  }

  time(at: string): string {
    return new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  }

  openPay(): void {
    this.editing.set(null);
    this.pf.set(this.blankPay());
    this.sheetError.set(null);
    this.sheet.set('pay');
  }

  openGive(): void {
    this.editing.set(null);
    this.pf.set(this.blankPay());
    this.sheetError.set(null);
    this.sheet.set('give');
  }

  /** Opens a saved payment for correction; `amount` replaces its amount. */
  openEdit(p: LendingPayment, amount?: number): void {
    this.viewing.set(null);
    this.editing.set(p.id);
    this.pf.set({
      amount: rupeesText(p.amount),
      date: p.paid_on,
      mode: p.method,
      principal: rupeesText(p.principal_part),
      interest: rupeesText(p.interest_part),
      notes: p.notes,
      reference: p.reference ?? '',
      source: this.links.sourceOf(p),
    });
    if (amount !== undefined) this.setPay('amount', rupeesText(amount));
    this.sheetError.set(null);
    this.sheet.set(p.kind === 'disbursement' ? 'give' : 'pay');
  }

  /** Opens the payment with its principal part moved to interest, to be checked and saved. */
  allToInterest(p: LendingPayment): void {
    this.openEdit(p);
    this.pf.update((f) => ({ ...f, interest: rupeesText(p.amount), principal: '' }));
  }

  /** What Finance shows, when it is not the amount the loan counts. */
  financeAmount(p: LendingPayment): number | null {
    const a = this.links.enteredAmount(p);
    return a === p.amount ? null : a;
  }

  /** Saves the sheet as a new payment, or as a correction of the one being edited. */
  private async store(it: LendingItem, row: PaymentInput): Promise<string | null> {
    const cur = this.editing() ? this.payments().find((x) => x.id === this.editing()) : undefined;
    if (!cur) return this.linkNote((await this.svc.addPayment(it.rec, row)).link);
    const problem = this.svc.editProblem(it.rec, cur, row);
    this.sheetError.set(problem);
    if (problem) return null;
    const { link } = await this.svc.updatePayment(it.rec, cur, row);
    return link.transaction_id && !link.adopted ? ' · updated in Finance too' : '';
  }

  openRate(): void {
    const s = this.item()?.sum.state;
    this.rateForm.set({ rate: rateText(s?.rate_bps), date: todayIso(), note: '' });
    this.sheetError.set(null);
    this.sheet.set('rate');
  }

  openPayment(id: string | undefined): void {
    const p = this.payments().find((x) => x.id === id);
    if (!p) return;
    this.confirmPayDelete.set(false);
    this.viewing.set(p);
  }

  setPay<K extends keyof PayForm>(key: K, value: PayForm[K]): void {
    this.pf.update((f) => ({ ...f, [key]: value, ...(key === 'amount' ? this.splitOf(value as string, f.principal) : {}), ...(key === 'mode' && value === 'cash' && f.source !== PAY_NONE ? { source: PAY_CASH } : {}) }));
  }

  /** A payment is interest; principal stays what was entered, never filled in on its own. */
  private splitOf(amountText: string, principalText: string): Pick<PayForm, 'interest' | 'principal'> {
    const amt = parseRupees(amountText);
    if (!amt) return { interest: '', principal: principalText };
    if (this.interestFree()) return { interest: '', principal: rupeesText(amt) };
    const principal = Math.min(amt, parseRupees(principalText) ?? 0);
    return { interest: rupeesText(amt - principal), principal: principal ? rupeesText(principal) : '' };
  }

  /** Everything owed on the date, with the running days: the one place they are charged. */
  settleAll(): void {
    const st = this.payState();
    const int = this.payInt();
    if (!st || !int) return;
    const interest = int.months + int.days;
    this.pf.update((f) => ({ ...f, amount: rupeesText(st.principalOutstanding + interest), interest: rupeesText(interest), principal: rupeesText(st.principalOutstanding) }));
  }

  extraToPrincipal(): void {
    const x = this.extra();
    this.pf.update((f) => ({ ...f, interest: rupeesText((parseRupees(f.interest) ?? 0) - x), principal: rupeesText((parseRupees(f.principal) ?? 0) + x) }));
  }

  /** Picking an account or card also sets a matching payment method. */
  setSource(source: PaySource): void {
    this.pf.update((f) => ({ ...f, source, mode: this.modeFor(source, f.mode) }));
  }

  private modeFor(source: PaySource, mode: PayMode): PayMode {
    if (source === PAY_CASH) return 'cash';
    if (source === PAY_NONE) return mode;
    if (this.links.isCard(source)) return 'bank';
    return mode === 'cash' ? 'upi' : mode;
  }

  /** Editing one side of the split fills in the other so they add up to the amount. */
  setSplit(side: 'interest' | 'principal', value: string): void {
    const amt = parseRupees(this.pf().amount) ?? 0;
    const n = parseRupees(value || '0');
    const other = n === null ? '' : rupeesText(Math.max(0, amt - n));
    this.pf.update((f) => ({ ...f, [side]: value, [side === 'interest' ? 'principal' : 'interest']: other }));
  }

  async savePayment(): Promise<void> {
    const it = this.item();
    if (!it || this.busy()) return;
    const f = this.pf();
    const amount = parseRupees(f.amount);
    const interest = parseRupees(f.interest || '0');
    const principal = parseRupees(f.principal || '0');
    const st = this.payState();
    if (!st) return;
    const problem = paymentError({ paid_on: f.date, amount, principal, interest }, st, it.rec.start_date, todayIso());
    this.sheetError.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      const note = await this.store(it, { kind: 'payment', paidOn: f.date, amount: amount!, principal: principal!, interest: interest!, method: f.mode, reference: f.reference, notes: f.notes, source: f.source });
      if (note === null) return;
      this.tab.set(interest ? 'interest' : 'principal');
      this.sheet.set(null);
      const after = this.item();
      await this.toast.show((after?.rec.closed_on ? 'Payment saved · fully settled' : `Payment saved · ${formatInr(after?.sum.state.totalDue ?? 0)} left`) + note, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async saveGive(): Promise<void> {
    const it = this.item();
    if (!it || this.busy()) return;
    const f = this.pf();
    const amount = parseRupees(f.amount);
    const problem = !amount || amount <= 0 ? 'Enter the amount.' : !f.date || f.date < it.rec.start_date ? 'The date must be on or after the start date.' : f.date > todayIso() ? 'The date cannot be in the future.' : null;
    this.sheetError.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      const edit = !!this.editing();
      if (it.rec.closed_on && !edit) await this.svc.close(it.rec, null);
      const note = await this.store(it, { kind: 'disbursement', paidOn: f.date, amount: amount!, principal: amount!, interest: 0, method: f.mode, notes: f.notes, source: f.source });
      if (note === null) return;
      this.tab.set('given');
      this.sheet.set(null);
      await this.toast.show((edit ? 'Changes saved' : 'Amount added') + note, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async saveRate(): Promise<void> {
    const it = this.item();
    if (!it || this.busy()) return;
    const v = this.rateForm();
    const bps = parseRateBps(v.rate);
    const problem = bps === null || bps > 100_000 ? 'Enter the new rate, like 1.5.' : !v.date || v.date < it.rec.start_date ? 'The date must be on or after the start date.' : null;
    this.sheetError.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      await this.svc.addRateChange(it.rec, v.date, bps!, v.note);
      this.sheet.set(null);
      await this.toast.show('Rate updated', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async removeRate(id: string): Promise<void> {
    try {
      await this.svc.removeRateChange(id);
      await this.toast.show('Rate change removed');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async removePayment(p: LendingPayment): Promise<void> {
    const it = this.item();
    if (!it || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.removePayment(it.rec, p);
      this.viewing.set(null);
      await this.toast.show('Payment deleted');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async toggleClosed(): Promise<void> {
    const it = this.item();
    if (!it || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.close(it.rec, it.rec.closed_on ? null : todayIso());
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async loadAudit(): Promise<void> {
    const it = this.item();
    if (!it) return;
    this.auditBusy.set(true);
    try {
      this.audit.set(await this.svc.audit(it.rec));
    } catch (e) {
      await this.toast.error(e, 'Could not load the history. Check your connection.');
    } finally {
      this.auditBusy.set(false);
    }
  }

  auditText(e: FinanceAuditEntry): string {
    const row = (e.new_row ?? e.old_row ?? {}) as Record<string, unknown>;
    const amt = (k: string) => formatInr(Number(row[k] ?? 0));
    if (e.table_name === 'lending_payments') {
      const what = row['kind'] === 'disbursement' ? 'Amount added' : 'Payment';
      if (e.action === 'insert') return `${what} of ${amt('amount')} recorded for ${row['paid_on']}`;
      if (e.action === 'delete' || (e.new_row && e.new_row['deleted_at'] && !e.old_row?.['deleted_at'])) return `${what} of ${amt('amount')} (${row['paid_on']}) deleted`;
      return `${what} of ${amt('amount')} edited`;
    }
    if (e.table_name === 'lending_rate_changes') {
      const r = `${Number(row['rate_bps'] ?? 0) / 100}%`;
      if (e.action === 'insert') return `Rate changed to ${r} from ${row['effective_date']}`;
      if (e.new_row?.['deleted_at']) return `Rate change to ${r} removed`;
      return `Rate change edited to ${r}`;
    }
    if (e.action === 'insert') return 'Record created';
    const changed = Object.keys(e.new_row ?? {}).filter((k) => k !== 'updated_at' && JSON.stringify(e.new_row?.[k]) !== JSON.stringify(e.old_row?.[k]));
    if (changed.includes('deleted_at')) return 'Record deleted';
    const names: Record<string, string> = { rate_bps: 'rate', principal: 'amount', due_date: 'due date', closed_on: 'settled status', person_name: 'name', notes: 'notes', mobile: 'mobile', reminders_on: 'reminders' };
    return `Changed ${changed.map((k) => names[k] ?? k.replace(/_/g, ' ')).join(', ') || 'details'}`;
  }

  async remove(): Promise<void> {
    const it = this.item();
    if (!it || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.remove(it.rec);
      await this.toast.show('Record deleted');
      await this.nav.navigateBack('/lending');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async export(kind: 'pdf' | 'csv'): Promise<void> {
    const it = this.item();
    if (!it) return;
    const r = it.rec;
    const s = it.sum.state;
    this.busy.set(true);
    const name = `Nexora ${r.kind === 'lent' ? 'lent to' : 'borrowed from'} ${r.person_name}`;
    try {
      if (kind === 'csv') {
        await saveExport('csv', name, [
          ['Date', 'Type', 'Amount (INR)', 'Interest (INR)', 'Principal (INR)', 'Interest due before (INR)', 'Principal after (INR)', 'Interest pending after (INR)', 'Method', 'Notes'],
          ...s.rows.map((p) => [
            p.date,
            p.kind === 'payment' ? 'Payment' : 'Amount added',
            csvAmount(p.amount),
            csvAmount(p.interest),
            csvAmount(p.principal),
            csvAmount(p.interestDueBefore),
            csvAmount(p.principalAfter),
            csvAmount(p.interestPendingAfter),
            this.modeOf(p.id),
            this.payments().find((x) => x.id === p.id)?.notes ?? '',
          ]),
        ]);
      } else {
        const blob = await financePdf(`${r.kind === 'lent' ? 'Lent to' : 'Borrowed from'} ${r.person_name}`, `Statement as of ${todayIso()}`, [
          {
            title: 'Summary',
            pairs: [
              ['Amount', `${pdfInr(r.principal)} on ${r.start_date}`],
              ['Rate now', rateLabel(s.rate_bps, r.frequency)],
              ['Calculation', METHOD_LABEL[r.method]],
              ['Due date', r.due_date ?? '-'],
              ['Principal received', pdfInr(s.principalReceived)],
              ['Interest received', pdfInr(s.interestReceived)],
              ['Principal outstanding', pdfInr(s.principalOutstanding)],
              ['Interest pending (full months)', pdfInr(it.int.months)],
              ['Total due now', pdfInr(s.totalDue)],
              ['Status', STATUS_TEXT[it.sum.status]],
            ],
          },
          ...(this.rates().length ? [{ title: 'Rate changes', lines: this.rates().map((c) => `${c.effective_date}: ${rateLabel(c.rate_bps, r.frequency)}${c.note ? ' (' + c.note + ')' : ''}`) }] : []),
          {
            title: 'Payments',
            columns: [
              { label: 'Date', width: 0.16 },
              { label: 'Type', width: 0.14 },
              { label: 'Amount', width: 0.16, align: 'right' as const },
              { label: 'Interest', width: 0.16, align: 'right' as const },
              { label: 'Principal', width: 0.16, align: 'right' as const },
              { label: 'Balance after', width: 0.22, align: 'right' as const },
            ],
            rows: s.rows.map((p) => [p.date, p.kind === 'payment' ? 'Payment' : 'Added', pdfInr(p.amount), pdfInr(p.interest), pdfInr(p.principal), pdfInr(p.principalAfter + p.interestPendingAfter)]),
          },
        ]);
        await saveExport('pdf', name, blob);
      }
      this.sheet.set(null);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not create the export. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
