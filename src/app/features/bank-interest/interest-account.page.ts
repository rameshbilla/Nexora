import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { isShareCancel } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { ACCOUNT_TYPE_LABEL, CREDIT_FREQUENCY_LABEL, DayRow, ENTRY_KIND_LABEL, entryError, fdValue, missingCreditDays, periodReport, rdMaturity, tenureMonths } from '../../shared/domain/bank-interest';
import { todayIso } from '../../shared/domain/day-math';
import { parseRupees } from '../../shared/domain/money';
import { BankInterestEntry, InterestEntryKind } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FinanceFilesComponent } from '../money/shared/finance-files.component';
import { Column, ColumnsComponent, FinSheetComponent, rupeesText } from '../money/shared/fin-ui';
import { csvAmount, financePdf, pdfInr, saveExport } from '../money/shared/finance-export';
import { BankInterestService } from './bank-interest.service';

type Range = 30 | 90 | 365 | 0;
type ReportBy = 'day' | 'month' | 'year';

interface EntryForm {
  id: string | null;
  date: string;
  kind: InterestEntryKind;
  amount: string;
  notes: string;
}

const TYPE_SHORT: Record<InterestEntryKind | 'estimate', string> = { credit: 'Credited', accrual: 'Accrued', deposit: 'Deposit', withdrawal: 'Withdrawal', balance: 'Balance', estimate: 'Estimate' };

/** One interest account: estimates vs credited interest, day-wise history and reports. */
@Component({
  selector: 'nx-interest-account',
  imports: [ThumbComponent, IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe, FinSheetComponent, FinanceFilesComponent, ColumnsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="item()?.acc?.nickname || item()?.acc?.institution || 'Account'" fallback="/bank-interest">
        @if (item()) {
          <button class="nx-icon-btn" type="button" (click)="showExport.set(true)" aria-label="Export"><ion-icon name="download-outline"></ion-icon></button>
          <a class="nx-icon-btn" [routerLink]="['/bank-interest', id(), 'edit']" aria-label="Edit account"><ion-icon name="create-outline"></ion-icon></a>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (item(); as it) {
          @let a = it.acc;
          @let t = it.totals;
          <section class="nx-hero hero">
            <span class="lbl">{{ a.institution }} · {{ typeLabel[a.account_type] }} · {{ rateLine() }}</span>
            <b class="big">{{ t.balance | inr }}</b>
            <div class="grid three">
              <div><span>Today (est.)</span><b>{{ t.todayEstimate | inr }}</b></div>
              <div><span>Month (est.)</span><b>{{ t.monthEstimate | inr }}</b></div>
              <div><span>Year (est.)</span><b>{{ t.yearEstimate | inr }}</b></div>
            </div>
            @if (maturity()) { <span class="foot">Matures {{ a.maturity_date! | shortDate }} · estimated value {{ maturity() | inr }}</span> }
          </section>

          <section class="nx-card cmp" aria-label="Estimated and credited interest">
            <div class="th"><span></span><span>Estimated</span><span>Credited</span></div>
            <div><span>This month</span><b>{{ t.estimatedThisMonth | inr }}</b><b class="nx-in">{{ t.creditedThisMonth | inr }}</b></div>
            <div><span>This year</span><b>{{ t.estimatedThisYear | inr }}</b><b class="nx-in">{{ t.creditedThisYear | inr }}</b></div>
            <div><span>Since {{ a.opening_date | shortDate }}</span><b>{{ t.estimatedToDate | inr }}</b><b class="nx-in">{{ t.credited | inr }}</b></div>
            <p class="hint">Estimated since last credit: {{ t.pendingEstimate | inr }}@if (t.lastCredit) { · last credit {{ t.lastCredit | shortDate }} } · Credited: {{ freqLabel[a.credit_frequency].toLowerCase() }}</p>
          </section>

          <div class="actions">
            <button class="nx-btn" type="button" (click)="openEntry(null, quickDate(), 'credit')"><ion-icon name="add-circle-outline"></ion-icon> Record {{ quickDate() === today ? 'today’s' : 'yesterday’s' }} interest</button>
            <div class="nx-grid-2">
              <button class="nx-btn outline sm" type="button" (click)="openEntry(null, today, 'deposit')"><ion-icon name="arrow-down-outline"></ion-icon> Deposit</button>
              <button class="nx-btn outline sm" type="button" (click)="openEntry(null, today, 'withdrawal')"><ion-icon name="arrow-up-outline"></ion-icon> Withdrawal</button>
              <button class="nx-btn outline sm" type="button" (click)="openEntry(null, today, 'balance')"><ion-icon name="create-outline"></ion-icon> Correct balance</button>
              <button class="nx-btn outline sm" type="button" (click)="openEntry(null, today, 'accrual')"><ion-icon name="time-outline"></ion-icon> Accrued (not credited)</button>
            </div>
          </div>

          @if (missing().length && a.credit_frequency === 'daily') {
            <div class="nx-banner info missing">
              <span>No interest recorded for {{ missing().length }} {{ missing().length === 1 ? 'day' : 'days' }} this week.</span>
              <button class="nx-btn sm" type="button" (click)="fillMissing()" [disabled]="busy()">Fill with estimates</button>
            </div>
          }

          <div class="nx-section-head"><h2>Daily interest</h2><span class="muted">last {{ chart().length }} days</span></div>
          <section class="nx-card"><nx-columns [data]="chart()" colorA="var(--nx-primary)" colorB="var(--nx-success)" legendA="Estimated" legendB="Credited" /></section>

          <div class="nx-section-head"><h2>Reports</h2>
            <div class="seg" role="radiogroup" aria-label="Report by">
              @for (r of reportBys; track r.key) { <button type="button" role="radio" [class.on]="reportBy() === r.key" [attr.aria-checked]="reportBy() === r.key" (click)="reportBy.set(r.key)">{{ r.label }}</button> }
            </div>
          </div>
          <div class="nx-card tbl rep" role="table" aria-label="Interest report">
            <div class="tr th" role="row"><span>{{ reportBy() === 'day' ? 'Date' : reportBy() === 'month' ? 'Month' : 'Year' }}</span><span>Estimated</span><span>Credited</span><span>Difference</span></div>
            @for (p of report(); track p.key) {
              <div class="tr" role="row"><span>{{ periodLabel(p.key) }}</span><span>{{ p.estimated | inr }}</span><span>{{ p.credited | inr }}</span><span [class.nx-out]="p.credited < p.estimated" [class.nx-in]="p.credited > p.estimated">{{ p.credited - p.estimated | inr }}</span></div>
            }
          </div>

          <div class="nx-section-head"><h2>Day-wise history</h2>
            <select class="range" [value]="range()" (change)="setRange($any($event.target).value)" aria-label="Show days">
              <option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option><option value="0">All</option>
            </select>
          </div>
          <div class="nx-card tbl hist" role="table" aria-label="Day-wise history">
            <div class="tr th" role="row"><span>Date</span><span>Opening</span><span>Interest</span><span>Credited</span><span>Closing</span><span>Type</span></div>
            @for (d of historyRows(); track d.date) {
              <button type="button" class="tr" role="row" (click)="openDay(d)" [class.has]="d.types[0] !== 'estimate'">
                <span>{{ d.date | shortDate }}</span><span>{{ d.opening | inr }}</span><span>{{ d.estimated | inr }}</span><span [class.nx-in]="d.credited > 0">{{ d.credited ? (d.credited | inr) : '–' }}</span><span>{{ d.closing | inr }}</span><span>{{ typeText(d) }}</span>
              </button>
            }
          </div>
          @if (moreHistory()) { <p class="hint center">Showing the latest {{ historyRows().length }} days. Export for the full history.</p> }

          <div class="nx-section-head"><h2>Recorded entries</h2></div>
          <div class="nx-list">
            @for (e of entries().slice(0, entryLimit()); track e.id) {
              <button type="button" class="nx-row ent" (click)="openEntry(e)">
                <nx-thumb [src]="photos.photoOf('interest_entry', e.id)"><span [class]="'nx-tile ' + (e.kind === 'credit' ? 'green' : e.kind === 'withdrawal' ? 'red' : e.kind === 'deposit' ? 'blue' : 'amber')"><ion-icon [name]="e.kind === 'credit' ? 'sparkles-outline' : e.kind === 'withdrawal' ? 'arrow-up-outline' : e.kind === 'deposit' ? 'arrow-down-outline' : 'create-outline'"></ion-icon></span></nx-thumb>
                <span class="body"><span class="title">{{ kindLabel[e.kind] }}</span><span class="sub">{{ e.entry_date | shortDate }}@if (e.notes) { · {{ e.notes }} }</span></span>
                <span class="trail">{{ e.amount | inr }}</span>
              </button>
            } @empty {
              <nx-empty-state icon="sparkles-outline" title="Nothing recorded yet" text="Record the interest your bank credits; it is shown next to the estimate." />
            }
          </div>
          @if (entries().length > entryLimit()) { <button class="nx-btn ghost sm" type="button" (click)="entryLimit.set(entryLimit() + 30)">Show more</button> }

          @if (a.notes) { <section class="nx-card"><p class="note">{{ a.notes }}</p></section> }

          @if (confirmDelete()) {
            <div class="nx-card confirm" role="alertdialog" aria-label="Confirm delete">
              <p>Delete this account and all {{ entries().length }} recorded entries? This cannot be undone.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger sm" type="button" (click)="remove()" [disabled]="busy()">Delete</button>
                <button class="nx-btn outline sm" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="nx-btn ghost danger-text" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete account</button>
          }
        } @else if (!svc.loading()) {
          <nx-empty-state icon="business-outline" title="Account not found" text="It may have been deleted." />
        }
      </main>

      @if (ef(); as f) {
        <nx-fin-sheet [title]="f.id ? 'Edit entry' : kindLabel[f.kind]" (closed)="ef.set(null)">
          <div class="kinds" role="radiogroup" aria-label="Entry type">
            @for (k of kinds; track k) {
              <button type="button" role="radio" [class.on]="f.kind === k" [attr.aria-checked]="f.kind === k" (click)="setEntry('kind', k)">{{ typeShort[k] }}</button>
            }
          </div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="e-date">Date</label><input id="e-date" type="date" [min]="item()!.acc.opening_date" [max]="today" [value]="f.date" (change)="setEntry('date', $any($event.target).value)" /></div>
            <div class="nx-field"><label for="e-amt">{{ f.kind === 'balance' ? 'Balance that day (₹)' : 'Amount (₹)' }}</label><input id="e-amt" inputmode="decimal" [value]="f.amount" (input)="setEntry('amount', $any($event.target).value)" /></div>
          </div>
          @if (f.kind === 'credit' || f.kind === 'accrual') {
            <p class="hint">Estimate for {{ f.date | shortDate }}: {{ estimateFor(f.date) | inr }}. <button type="button" class="link" (click)="setEntry('amount', rupee(estimateFor(f.date)))">Use estimate</button></p>
          }
          @if (f.kind === 'balance') { <p class="hint">Sets the balance at the end of that day (use it to match your statement).</p> }
          <div class="nx-field"><label for="e-notes">Notes</label><input id="e-notes" maxlength="300" [value]="f.notes" (input)="setEntry('notes', $any($event.target).value)" /></div>
          @if (sheetError()) { <p class="err" role="alert">{{ sheetError() }}</p> }
          <nx-finance-files type="interest_entry" [entityId]="f.id" [ensure]="ensureEntry" label="Statement or screenshot" />
          <div class="nx-grid-2">
            <button class="nx-btn" type="button" (click)="saveEntry()" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
            @if (f.id) { <button class="nx-btn outline danger-text" type="button" (click)="removeEntry()" [disabled]="busy()">Delete</button> }
          </div>
        </nx-fin-sheet>
      }

      @if (showExport()) {
        <nx-fin-sheet title="Export interest history" (closed)="showExport.set(false)">
          <button class="nx-btn" type="button" (click)="export('pdf')" [disabled]="busy()"><ion-icon name="document-text-outline"></ion-icon> PDF report</button>
          <button class="nx-btn outline" type="button" (click)="export('csv')" [disabled]="busy()"><ion-icon name="grid-outline"></ion-icon> Day-wise spreadsheet (CSV)</button>
        </nx-fin-sheet>
      }
    </ion-content>
  `,
  styles: `
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .lbl { font-size: 12.5px; opacity: .85; }
    .big { font: 700 28px var(--nx-font-display); }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 8px; }
    .grid div { display: flex; flex-direction: column; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .grid span { font-size: 11.5px; opacity: .85; }
    .grid b { font: 600 14px var(--nx-font-display); }
    .foot { font-size: 12px; opacity: .85; margin-top: 6px; }
    .cmp { display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; }
    .cmp div { display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: 8px; }
    .cmp div b { text-align: right; font-weight: 600; }
    .cmp .th span { font-size: 12px; color: var(--nx-muted); text-align: right; }
    .cmp div span:first-child { color: var(--nx-muted); text-align: left; }
    .actions { display: flex; flex-direction: column; gap: 8px; }
    .missing { display: flex; align-items: center; gap: 10px; font-size: 13px; }
    .missing span { flex: 1; }
    h2 { font: 600 15px var(--nx-font-display); margin: 0; }
    .muted { font-size: 12px; color: var(--nx-muted); }
    .seg { display: flex; gap: 4px; }
    .seg button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 4px 10px; font: 500 12px var(--nx-font-body); cursor: pointer; }
    .seg button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .range { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 10px; padding: 4px 8px; font: 500 12.5px var(--nx-font-body); }
    .tbl { padding: 6px 10px; font-size: 12px; font-variant-numeric: tabular-nums; overflow-x: auto; max-height: 440px; overflow-y: auto; }
    .tr { display: grid; gap: 6px; padding: 6px 0; border: 0; border-bottom: 1px solid var(--nx-line); background: none; width: 100%; font: inherit; color: inherit; text-align: left; }
    .rep .tr { grid-template-columns: 1.1fr 1fr 1fr 1fr; }
    .hist .tr { grid-template-columns: 64px 1fr 0.8fr 0.8fr 1fr 66px; min-width: 460px; cursor: pointer; }
    .tr span:not(:first-child):not(:last-child) { text-align: right; }
    .rep .tr span:last-child { text-align: right; }
    .th { position: sticky; top: 0; background: var(--nx-surface); font-weight: 600; color: var(--nx-muted); cursor: default; }
    .hist .tr.has span:last-child { color: var(--nx-primary); font-weight: 600; }
    .ent { width: 100%; text-align: left; border: 0; font: inherit; color: inherit; cursor: pointer; }
    .kinds { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; }
    .kinds button { border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 10px; padding: 7px 2px; font: 600 11.5px var(--nx-font-body); cursor: pointer; }
    .kinds button.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .hint { margin: 0; font-size: 12.5px; color: var(--nx-muted); }
    .center { text-align: center; }
    .link { border: 0; background: none; color: var(--nx-primary); font: 600 12.5px var(--nx-font-body); padding: 0; cursor: pointer; text-decoration: underline; }
    .note { margin: 0; font-size: 13px; color: var(--nx-muted); white-space: pre-wrap; }
    .err { color: var(--nx-danger); font-size: 12.5px; margin: 0; }
    .confirm p { margin: 0 0 10px; font-size: 14px; }
    .danger-text { color: var(--nx-danger); }
  `,
})
export class InterestAccountPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(BankInterestService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();

  readonly today = todayIso();
  readonly typeLabel = ACCOUNT_TYPE_LABEL;
  readonly freqLabel = CREDIT_FREQUENCY_LABEL;
  readonly kindLabel = ENTRY_KIND_LABEL;
  readonly typeShort = TYPE_SHORT;
  readonly kinds: InterestEntryKind[] = ['credit', 'deposit', 'withdrawal', 'accrual', 'balance'];
  readonly reportBys: { key: ReportBy; label: string }[] = [
    { key: 'day', label: 'Daily' },
    { key: 'month', label: 'Monthly' },
    { key: 'year', label: 'Yearly' },
  ];
  readonly rupee = rupeesText;

  readonly item = computed(() => this.svc.byId(this.id()));
  readonly entries = computed(() => [...this.svc.entriesOf(this.id())].sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at)));
  readonly history = computed(() => {
    const a = this.item()?.acc;
    return a ? this.svc.history(a) : [];
  });
  readonly range = signal<Range>(30);
  readonly reportBy = signal<ReportBy>('month');
  readonly entryLimit = signal(30);
  readonly historyRows = computed(() => {
    const all = [...this.history()].reverse();
    return this.range() ? all.slice(0, this.range()) : all.slice(0, 3660);
  });
  readonly moreHistory = computed(() => this.historyRows().length < this.history().length);
  readonly report = computed(() => periodReport(this.reportBy() === 'day' ? this.history().slice(-31) : this.history(), this.reportBy()));
  readonly chart = computed<Column[]>(() =>
    this.history()
      .slice(-14)
      .map((d) => ({ label: d.date.slice(8), a: d.estimated, b: d.credited })),
  );
  readonly missing = computed(() => {
    const a = this.item()?.acc;
    return a ? missingCreditDays(a, this.svc.entriesOf(a.id), todayIso()) : [];
  });
  readonly rateLine = computed(() => {
    const a = this.item()?.acc;
    if (!a) return '';
    return a.calc_method === 'fixed_daily' ? `₹${rupeesText(a.fixed_daily)} a day (~${(a.rate_bps / 100).toFixed(2)}%)` : `${a.rate_bps / 100}% a year`;
  });
  readonly maturity = computed(() => {
    const a = this.item()?.acc;
    if (!a?.maturity_date) return 0;
    if (a.account_type === 'fd') return fdValue(a.opening_balance, a.rate_bps, a.opening_date, a.maturity_date, a.credit_frequency);
    if (a.account_type === 'rd' && a.monthly_deposit) return rdMaturity(a.monthly_deposit, a.rate_bps, tenureMonths(a.opening_date, a.maturity_date));
    return 0;
  });
  /** Daily-credit accounts: record today's; others: yesterday's (most banks post the next day). */
  readonly quickDate = computed(() => {
    const a = this.item()?.acc;
    const y = this.svc.yesterday();
    if (!a) return this.today;
    if (a.credit_frequency === 'daily' && !this.svc.entriesOf(a.id).some((e) => e.kind === 'credit' && e.entry_date === y) && y >= a.opening_date) return y;
    return this.today;
  });

  readonly ef = signal<EntryForm | null>(null);
  readonly sheetError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly showExport = signal(false);

  ngOnInit(): void {
    void this.svc.load().catch(() => undefined);
  }

  ionViewWillEnter(): void {
    void this.svc.load().catch(() => undefined);
  }

  setRange(v: string): void {
    const n = Number(v);
    this.range.set(n === 30 || n === 90 || n === 365 ? n : 0);
  }

  typeText(d: DayRow): string {
    return d.types.map((t) => TYPE_SHORT[t]).join(', ');
  }

  periodLabel(key: string): string {
    if (key.length === 7) return new Date(`${key}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
    if (key.length === 10) return new Date(`${key}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return key;
  }

  estimateFor(date: string): number {
    const a = this.item()?.acc;
    return a && date ? this.svc.estimateOn(a, date) : 0;
  }

  openEntry(e: BankInterestEntry | null, date = this.today, kind: InterestEntryKind = 'credit'): void {
    this.sheetError.set(null);
    if (e) {
      this.ef.set({ id: e.id, date: e.entry_date, kind: e.kind, amount: rupeesText(e.amount), notes: e.notes });
      return;
    }
    const amount = kind === 'credit' || kind === 'accrual' ? rupeesText(this.estimateFor(date)) : '';
    this.ef.set({ id: null, date, kind, amount: amount === '0' ? '' : amount, notes: '' });
  }

  /** Tapping a day: edit what was recorded, or record that day's credit. */
  openDay(d: DayRow): void {
    const e = this.svc.entriesOf(this.id()).find((x) => x.entry_date === d.date);
    this.openEntry(e ?? null, d.date, 'credit');
  }

  setEntry<K extends keyof EntryForm>(key: K, value: EntryForm[K]): void {
    this.ef.update((f) => (f ? { ...f, [key]: value } : f));
  }

  private async persist(): Promise<string | null> {
    const a = this.item()?.acc;
    const f = this.ef();
    if (!a || !f) return null;
    const amount = parseRupees(f.amount || (f.kind === 'balance' ? '0' : ''));
    const problem = entryError({ entry_date: f.date, amount, kind: f.kind }, a.opening_date, todayIso());
    this.sheetError.set(problem);
    if (problem) return null;
    const saved = await this.svc.saveEntry(a, { id: f.id ?? undefined, date: f.date, kind: f.kind, amount: amount!, notes: f.notes });
    this.ef.update((x) => (x ? { ...x, id: saved.id } : x));
    return saved.id;
  }

  readonly ensureEntry = async (): Promise<string | null> => {
    try {
      return await this.persist();
    } catch (e) {
      await this.toast.error(e);
      return null;
    }
  };

  async saveEntry(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      if (await this.persist()) {
        this.ef.set(null);
        await this.toast.show('Saved', 'success');
      }
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async removeEntry(): Promise<void> {
    const id = this.ef()?.id;
    const e = id ? this.svc.entriesOf(this.id()).find((x) => x.id === id) : undefined;
    if (!e || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.removeEntry(e);
      this.ef.set(null);
      await this.toast.show('Entry deleted');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  async fillMissing(): Promise<void> {
    const a = this.item()?.acc;
    if (!a || this.busy()) return;
    this.busy.set(true);
    try {
      const n = await this.svc.fillCredits(a, this.missing(), (d) => this.svc.estimateOn(a, d));
      await this.toast.show(`Recorded ${n} ${n === 1 ? 'day' : 'days'} at the estimate. Edit any that differ.`, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    const a = this.item()?.acc;
    if (!a || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.remove(a);
      await this.toast.show('Account deleted');
      await this.nav.navigateBack('/bank-interest');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async export(kind: 'pdf' | 'csv'): Promise<void> {
    const it = this.item();
    if (!it) return;
    const a = it.acc;
    const t = it.totals;
    this.busy.set(true);
    const name = `Nexora interest ${a.institution}${a.nickname ? ' ' + a.nickname : ''}`;
    const rows = [...this.history()].reverse();
    try {
      if (kind === 'csv') {
        await saveExport('csv', name, [
          ['Date', 'Opening balance (INR)', 'Estimated interest (INR)', 'Credited (INR)', 'Deposits (INR)', 'Withdrawals (INR)', 'Closing balance (INR)', 'Type'],
          ...rows.map((d) => [d.date, csvAmount(d.opening), csvAmount(d.estimated), csvAmount(d.credited), csvAmount(d.deposits), csvAmount(d.withdrawals), csvAmount(d.closing), this.typeText(d)]),
        ]);
      } else {
        const blob = await financePdf(`${a.institution}${a.nickname ? ' - ' + a.nickname : ''}`, `${ACCOUNT_TYPE_LABEL[a.account_type]} · ${this.rateLine()} · as of ${todayIso()}`, [
          {
            title: 'Summary',
            pairs: [
              ['Balance', pdfInr(t.balance)],
              ['Per day (est.)', pdfInr(t.todayEstimate)],
              ['Per month (est.)', pdfInr(t.monthEstimate)],
              ['Per year (est.)', pdfInr(t.yearEstimate)],
              ['Estimated this year', pdfInr(t.estimatedThisYear)],
              ['Credited this year', pdfInr(t.creditedThisYear)],
              ['Estimated to date', pdfInr(t.estimatedToDate)],
              ['Credited to date', pdfInr(t.credited)],
            ],
          },
          {
            title: 'Monthly',
            columns: [
              { label: 'Month', width: 0.25 },
              { label: 'Estimated', width: 0.25, align: 'right' },
              { label: 'Credited', width: 0.25, align: 'right' },
              { label: 'Accrued (bank)', width: 0.25, align: 'right' },
            ],
            rows: periodReport(this.history(), 'month').map((p) => [p.key, pdfInr(p.estimated), pdfInr(p.credited), pdfInr(p.accrued)]),
          },
          {
            title: 'Day-wise history',
            columns: [
              { label: 'Date', width: 0.16 },
              { label: 'Opening', width: 0.18, align: 'right' },
              { label: 'Interest', width: 0.14, align: 'right' },
              { label: 'Credited', width: 0.14, align: 'right' },
              { label: 'Closing', width: 0.18, align: 'right' },
              { label: 'Type', width: 0.2 },
            ],
            rows: rows.slice(0, 400).map((d) => [d.date, pdfInr(d.opening), pdfInr(d.estimated), d.credited ? pdfInr(d.credited) : '-', pdfInr(d.closing), this.typeText(d)]),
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
