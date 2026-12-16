import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { isShareCancel } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { INSTALLMENT_STATUS_LABEL, installmentError, ScheduleRow } from '../../shared/domain/chit';
import { todayIso } from '../../shared/domain/day-math';
import { parseRupees } from '../../shared/domain/money';
import { PAY_MODES } from '../../shared/domain/money-manager';
import { PayMode } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FinanceFilesComponent } from '../money/shared/finance-files.component';
import { FinSheetComponent, rupeesText } from '../money/shared/fin-ui';
import { csvAmount, financePdf, pdfInr, saveExport } from '../money/shared/finance-export';
import { ChitsService } from './chits.service';
import { PaidFromComponent } from '../money/shared/paid-from.component';
import { PAY_CASH, PAY_NONE, PaymentLinkService, PaySource } from '../money/shared/payment-link.service';

interface MonthForm {
  dividend: string;
  paid: string;
  paidOn: string;
  mode: PayMode;
  reference: string;
  notes: string;
  source: PaySource;
}

/** One chit: progress, the month-by-month schedule, payments, dividends and receipts. */
@Component({
  selector: 'nx-chit-detail',
  imports: [ThumbComponent, IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe, FinSheetComponent, FinanceFilesComponent, PaidFromComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="chit()?.name ?? 'Chit'" fallback="/chits">
        @if (chit()) {
          <button class="nx-icon-btn" type="button" (click)="showExport.set(true)" aria-label="Export"><ion-icon name="download-outline"></ion-icon></button>
          <a class="nx-icon-btn" [routerLink]="['/chits', id(), 'edit']" aria-label="Edit chit"><ion-icon name="create-outline"></ion-icon></a>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (chit(); as c) {
          @let s = summary()!;
          <section class="nx-hero hero">
            <span class="lbl">{{ c.organizer || 'Chit fund' }} · {{ c.months }} months · due on day {{ c.due_day }}</span>
            <b class="big">{{ c.chit_value | inr }}</b>
            <span class="bar"><i [style.width.%]="s.progress * 100"></i></span>
            <div class="grid">
              <div><span>Paid</span><b>{{ s.totalPaid | inr }}</b></div>
              <div><span>Remaining</span><b>{{ s.remaining | inr }}</b></div>
              <div><span>Months paid</span><b>{{ s.paidCount }} / {{ c.months }}</b></div>
              <div><span>Dividends</span><b>{{ s.totalDividend | inr }}</b></div>
            </div>
            @if (s.overdueCount) { <span class="warn"><ion-icon name="alert-circle-outline"></ion-icon> {{ s.overdueCount }} overdue · {{ s.overdueAmount | inr }}</span> }
          </section>

          <section class="nx-card facts">
            <div><span>Monthly instalment</span><b>{{ c.installment | inr }}</b></div>
            <div><span>Members</span><b>{{ c.members }}@if (c.my_member_no) { · I am #{{ c.my_member_no }} }</b></div>
            <div><span>Period</span><b>{{ c.start_date | shortDate }} – {{ c.end_date | shortDate }}</b></div>
            <div><span>Payout</span><b>@if (c.payout_month) { Month {{ c.payout_month }}@if (c.payout_amount) { · {{ c.payout_amount | inr }} } } @else { Not taken yet }</b></div>
            @if (s.net !== null) { <div><span>Net so far (payout − paid)</span><b [class.nx-in]="s.net >= 0" [class.nx-out]="s.net < 0">{{ s.net | inr }}</b></div> }
            <div><span>Reminders</span><b>{{ c.reminders_on ? leadText(c.remind_days) : 'Off' }}</b></div>
            @if (c.auction_notes) { <p class="note">{{ c.auction_notes }}</p> }
            @if (c.notes) { <p class="note">{{ c.notes }}</p> }
          </section>

          <div class="nx-section-head"><h2>Monthly schedule</h2></div>
          <div class="nx-list">
            @for (r of rowsLatestFirst(); track r.month) {
              <button type="button" class="nx-row month" (click)="open(r)">
                <nx-thumb [src]="photos.photoOf('chit_installment', r.record?.id)"><span [class]="'nx-tile ' + tone(r)"><b>{{ r.month }}</b></span></nx-thumb>
                <span class="body">
                  <span class="title">{{ (r.paidOn ?? r.due) | shortDate }}@if (c.payout_month === r.month) { <span class="nx-pill info">Payout</span> }</span>
                  <span class="sub">{{ statusLabel[r.status] }}@if (r.paidOn) { · due {{ r.due | shortDate }}@if (svc.paidFrom(r.record)) { · from {{ svc.paidFrom(r.record) }} } }@if (r.dividend) { · dividend {{ r.dividend | inr }} }</span>
                </span>
                <span class="trail">
                  {{ (r.paid ? r.paid : r.amountDue) | inr }}
                  @if (r.paid && r.paid !== r.amountDue) { <small>due {{ r.amountDue | inr }}</small> }
                </span>
              </button>
            }
          </div>

          @if (confirmDelete()) {
            <div class="nx-card confirm" role="alertdialog" aria-label="Confirm delete">
              <p>Delete “{{ c.name }}” with all its monthly records and receipts? This cannot be undone.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger sm" type="button" (click)="remove()" [disabled]="busy()">Delete</button>
                <button class="nx-btn outline sm" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="nx-btn ghost danger-text" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete chit</button>
          }
        } @else if (!svc.loading()) {
          <nx-empty-state icon="people-outline" title="Chit not found" text="It may have been deleted." />
        }
      </main>

      @if (editing(); as r) {
        <nx-fin-sheet [title]="'Month ' + r.month + ' · due ' + (r.due | shortDate)" (closed)="editing.set(null)">
          <p class="hint">Instalment {{ chit()!.installment | inr }}. Enter the dividend (auction discount) for this month; the amount due is the instalment minus the dividend.</p>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="m-div">Dividend (₹)</label><input id="m-div" inputmode="decimal" [value]="f().dividend" (input)="set('dividend', $any($event.target).value)" /></div>
            <div class="nx-field"><label>Amount due</label><output class="due">{{ dueNow() | inr }}</output></div>
            <div class="nx-field"><label for="m-paid">Amount paid (₹)</label><input id="m-paid" inputmode="decimal" [value]="f().paid" (input)="set('paid', $any($event.target).value)" /></div>
            <div class="nx-field"><label for="m-on">Paid on</label><input id="m-on" type="date" [max]="today" [value]="f().paidOn" (change)="set('paidOn', $any($event.target).value)" /></div>
          </div>
          <button class="nx-btn outline sm" type="button" (click)="payFull()">Paid in full ({{ dueNow() | inr }})</button>
          <div class="modes" role="radiogroup" aria-label="Payment mode">
            @for (m of modes; track m.key) {
              <button type="button" role="radio" [class.on]="f().mode === m.key" [attr.aria-checked]="f().mode === m.key" (click)="set('mode', m.key)"><ion-icon [name]="m.icon"></ion-icon>{{ m.label }}</button>
            }
          </div>
          <div class="nx-field"><label for="m-ref">Reference / receipt no.</label><input id="m-ref" maxlength="120" [value]="f().reference" (input)="set('reference', $any($event.target).value)" /></div>
          <div class="nx-field"><label for="m-notes">Notes</label><input id="m-notes" maxlength="500" [value]="f().notes" (input)="set('notes', $any($event.target).value)" /></div>
          <nx-paid-from fieldId="m-from" [value]="f().source" (valueChange)="setSource($event)" note="Added to Finance as a “Chit Payment” expense, and kept in step when you edit or clear this month." />
          @if (r.record?.transaction_id) { <a class="fin-link" [routerLink]="['/finance/transactions', r.record!.transaction_id]">View this payment in Finance</a> }
          @if (sheetError()) { <p class="err" role="alert">{{ sheetError() }}</p> }
          <nx-finance-files type="chit_installment" [entityId]="r.record?.id ?? null" [ensure]="ensureMonth" label="Payment receipts" />
          <div class="nx-grid-2">
            <button class="nx-btn" type="button" (click)="saveMonth()" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save month' }}</button>
            @if (r.record) { <button class="nx-btn outline" type="button" (click)="clearMonth()" [disabled]="busy()">Clear month</button> }
          </div>
        </nx-fin-sheet>
      }

      @if (showExport()) {
        <nx-fin-sheet title="Export chit history" (closed)="showExport.set(false)">
          <button class="nx-btn" type="button" (click)="export('pdf')" [disabled]="busy()"><ion-icon name="document-text-outline"></ion-icon> PDF report</button>
          <button class="nx-btn outline" type="button" (click)="export('csv')" [disabled]="busy()"><ion-icon name="grid-outline"></ion-icon> Spreadsheet (CSV, opens in Excel)</button>
        </nx-fin-sheet>
      }
    </ion-content>
  `,
  styles: `
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .lbl { font-size: 12.5px; opacity: .85; }
    .big { font: 700 28px var(--nx-font-display); }
    .bar { display: block; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, .25); overflow: hidden; margin: 6px 0; }
    .bar i { display: block; height: 100%; background: #fff; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .grid div { display: flex; flex-direction: column; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; }
    .grid span { font-size: 11.5px; opacity: .85; }
    .grid b { font: 600 14px var(--nx-font-display); }
    .warn { display: flex; gap: 6px; align-items: center; font-size: 13px; font-weight: 600; margin-top: 6px; }
    .facts { display: flex; flex-direction: column; gap: 8px; }
    .facts div { display: flex; justify-content: space-between; gap: 12px; font-size: 13.5px; }
    .facts span { color: var(--nx-muted); }
    .facts b { text-align: right; font-weight: 600; }
    .note { margin: 0; font-size: 13px; color: var(--nx-muted); white-space: pre-wrap; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .month { width: 100%; text-align: left; border: 0; font: inherit; color: inherit; cursor: pointer; }
    .month .nx-tile b { font: 700 14px var(--nx-font-display); }
    .title .nx-pill { margin-left: 6px; }
    .trail small { display: block; font: 400 11px var(--nx-font-body); color: var(--nx-muted); }
    .hint { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    .due { display: block; padding: 10px 0; font: 600 18px var(--nx-font-display); }
    .fin-link { font-size: 13px; color: var(--nx-primary); }
    .modes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .modes button { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 2px; border: 1.5px solid var(--nx-line); border-radius: 12px; background: var(--nx-surface); color: var(--nx-ink); font: 500 12px var(--nx-font-body); cursor: pointer; }
    .modes button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .check { display: flex; gap: 10px; align-items: center; font-size: 13.5px; }
    .check input { width: 18px; height: 18px; accent-color: var(--nx-primary); }
    .err { color: var(--nx-danger); font-size: 12.5px; margin: 0; }
    .confirm p { margin: 0 0 10px; font-size: 14px; }
    .danger-text { color: var(--nx-danger); }
  `,
})
export class ChitDetailPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(ChitsService);
  private readonly links = inject(PaymentLinkService);
  private lastLink = '';
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();

  readonly today = todayIso();
  readonly modes = PAY_MODES;
  readonly statusLabel = INSTALLMENT_STATUS_LABEL;
  readonly chit = computed(() => this.svc.byId(this.id()));
  readonly rows = computed(() => {
    const c = this.chit();
    return c ? this.svc.schedule(c) : [];
  });
  /** Latest month first for the on-screen list; exports keep chronological order. */
  readonly rowsLatestFirst = computed(() => [...this.rows()].reverse());
  readonly summary = computed(() => this.svc.summaries().get(this.id()));

  readonly editing = signal<ScheduleRow | null>(null);
  readonly f = signal<MonthForm>(this.blank());
  readonly sheetError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly showExport = signal(false);
  readonly dueNow = computed(() => Math.max(0, (this.chit()?.installment ?? 0) - (parseRupees(this.f().dividend || '0') ?? 0)));

  ngOnInit(): void {
    void this.svc.load().catch(() => undefined);
  }

  ionViewWillEnter(): void {
    void this.svc.load().catch(() => undefined);
  }

  tone(r: ScheduleRow): string {
    return { paid: 'green', partial: 'amber', overdue: 'red', due_soon: 'amber', upcoming: 'violet' }[r.status];
  }

  leadText(days: readonly number[]): string {
    if (!days.length) return 'On';
    return [...days].sort((a, b) => b - a).map((d) => (d === 0 ? 'on the day' : `${d}d before`)).join(', ');
  }

  private blank(): MonthForm {
    const source = this.links.lastSource();
    return { dividend: '', paid: '', paidOn: todayIso(), mode: this.modeFor(source, 'cash'), reference: '', notes: '', source };
  }

  open(r: ScheduleRow): void {
    const rec = r.record;
    this.f.set(
      rec
        ? {
            dividend: rupeesText(rec.dividend),
            paid: rupeesText(rec.paid_amount),
            paidOn: rec.paid_on ?? todayIso(),
            mode: rec.payment_mode ?? 'cash',
            reference: rec.reference ?? '',
            notes: rec.notes,
            source: rec.paid_amount > 0 ? this.links.sourceOf(rec) : this.links.lastSource(),
          }
        : this.blank(),
    );
    this.sheetError.set(null);
    this.editing.set(r);
  }

  set<K extends keyof MonthForm>(key: K, value: MonthForm[K]): void {
    this.f.update((v) => ({ ...v, [key]: value, ...(key === 'mode' && value === 'cash' && v.source !== PAY_NONE ? { source: PAY_CASH } : {}) }));
  }

  /** Picking an account or card also sets a matching payment mode. */
  setSource(source: PaySource): void {
    this.f.update((v) => ({ ...v, source, mode: this.modeFor(source, v.mode) }));
  }

  private modeFor(source: PaySource, mode: PayMode): PayMode {
    if (source === PAY_CASH) return 'cash';
    if (source === PAY_NONE) return mode;
    if (this.links.isCard(source)) return 'bank';
    return mode === 'cash' ? 'upi' : mode;
  }

  payFull(): void {
    this.f.update((v) => ({ ...v, paid: rupeesText(this.dueNow()), paidOn: v.paidOn || todayIso() }));
  }

  /** Validates and saves the open month; returns the saved row's id (used before attaching a receipt). */
  private async persist(): Promise<string | null> {
    const c = this.chit();
    const r = this.editing();
    if (!c || !r) return null;
    const v = this.f();
    const dividend = v.dividend.trim() ? parseRupees(v.dividend) : 0;
    const paid = v.paid.trim() ? parseRupees(v.paid) : 0;
    if (dividend === null || paid === null) {
      this.sheetError.set('Enter amounts like 4500 or 4500.50.');
      return null;
    }
    const paidOn = paid > 0 ? v.paidOn || null : null;
    const problem = installmentError(c, { dividend, paid, paidOn }, todayIso());
    this.sheetError.set(problem);
    if (problem) return null;
    const { saved, link } = await this.svc.saveMonth(c, r, { dividend, paid, paidOn, mode: v.mode, reference: v.reference, notes: v.notes, source: v.source });
    // Keep the sheet pointing at the saved row so a second save patches instead of inserting.
    this.editing.set({ ...r, record: saved });
    this.lastLink = link.adopted ? 'Linked to the bank’s SMS entry in Finance' : link.transaction_id ? 'Finance updated' : '';
    return saved.id;
  }

  readonly ensureMonth = async (): Promise<string | null> => {
    try {
      return await this.persist();
    } catch (e) {
      await this.toast.error(e);
      return null;
    }
  };

  async saveMonth(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      if (await this.persist()) {
        this.editing.set(null);
        await this.toast.show(this.lastLink ? `Month saved · ${this.lastLink}` : 'Month saved', 'success');
      }
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async clearMonth(): Promise<void> {
    const rec = this.editing()?.record;
    if (!rec || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.clearMonth(rec);
      this.editing.set(null);
      await this.toast.show('Month cleared');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    const c = this.chit();
    if (!c || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.remove(c);
      await this.toast.show('Chit deleted');
      await this.nav.navigateBack('/chits');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async export(kind: 'pdf' | 'csv'): Promise<void> {
    const c = this.chit();
    const s = this.summary();
    if (!c || !s) return;
    this.busy.set(true);
    const mode = (m: PayMode | null) => (m ? (PAY_MODES.find((x) => x.key === m)?.label ?? m) : '');
    const name = `Nexora chit ${c.name}`;
    try {
      if (kind === 'csv') {
        await saveExport('csv', name, [
          ['Month', 'Due date', 'Status', 'Instalment (INR)', 'Dividend (INR)', 'Amount due (INR)', 'Paid (INR)', 'Paid on', 'Mode', 'Reference', 'Notes'],
          ...this.rows().map((r) => [
            String(r.month),
            r.due,
            this.statusLabel[r.status],
            csvAmount(c.installment),
            csvAmount(r.dividend),
            csvAmount(r.amountDue),
            csvAmount(r.paid),
            r.paidOn ?? '',
            [mode(r.record?.payment_mode ?? null), this.svc.paidFrom(r.record)].filter(Boolean).join(' · '),
            r.record?.reference ?? '',
            r.record?.notes ?? '',
          ]),
        ]);
      } else {
        const blob = await financePdf(c.name, `${c.organizer || 'Chit fund'} · generated ${todayIso()}`, [
          {
            title: 'Summary',
            pairs: [
              ['Chit value', pdfInr(c.chit_value)],
              ['Monthly instalment', pdfInr(c.installment)],
              ['Months', `${s.paidCount} paid of ${c.months}`],
              ['Total paid', pdfInr(s.totalPaid)],
              ['Dividends', pdfInr(s.totalDividend)],
              ['Remaining', pdfInr(s.remaining)],
              ['Payout', c.payout_month ? `Month ${c.payout_month}${c.payout_amount ? ' · ' + pdfInr(c.payout_amount) : ''}` : 'Not taken'],
              ['Overdue', s.overdueCount ? `${s.overdueCount} · ${pdfInr(s.overdueAmount)}` : 'None'],
            ],
          },
          {
            title: 'Monthly history',
            columns: [
              { label: 'Month', width: 0.08 },
              { label: 'Due', width: 0.15 },
              { label: 'Status', width: 0.15 },
              { label: 'Dividend', width: 0.15, align: 'right' },
              { label: 'Due amt', width: 0.16, align: 'right' },
              { label: 'Paid', width: 0.16, align: 'right' },
              { label: 'Paid on', width: 0.15 },
            ],
            rows: this.rows().map((r) => [String(r.month), r.due, this.statusLabel[r.status], pdfInr(r.dividend), pdfInr(r.amountDue), pdfInr(r.paid), r.paidOn ?? '-']),
          },
        ]);
        await saveExport('pdf', name, blob);
      }
      this.showExport.set(false);
    } catch (e) {
      if (!isShareCancel(e)) await this.toast.error(e, 'Could not create the export. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
