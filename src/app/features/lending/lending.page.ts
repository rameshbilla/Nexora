import { FinanceFilesService } from '../../features/money/shared/finance-files.service';
import { ThumbComponent } from '../../shared/ui/thumb.component';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { isShareCancel } from '../../core/native/file-export';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { countText, sumInterest } from '../../shared/domain/lending-interest';
import { LendingStatus, personKey, PersonReport, rateLabel } from '../../shared/domain/lending';
import { LendingKind } from '../../shared/models/domain';
import { CustomersService } from '../customers/customers.service';
import { PortalService } from '../portal/portal.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { csvAmount, financePdf, pdfInr, saveExport } from '../money/shared/finance-export';
import { LendingService } from './lending.service';

type Tab = LendingKind | 'people';
/** One person, with what was lent to them and borrowed from them. */
interface Person {
  key: string;
  name: string;
  records: number;
  overdue: number;
  lent?: PersonReport;
  borrowed?: PersonReport;
}
type Show = 'open' | 'overdue' | 'settled' | 'all';

const STATUS_LABEL: Record<LendingStatus, string> = { settled: 'Settled', overdue: 'Overdue', due_soon: 'Due soon', active: 'Active' };

/** Lending & Interest Manager: money lent, money borrowed and person-wise totals. */
@Component({
  selector: 'nx-lending',
  imports: [ThumbComponent, IonContent, IonIcon, IonRefresher, IonRefresherContent, RouterLink, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe, FinSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content></ion-refresher-content></ion-refresher>
      <nx-back-header title="Lending & Interest" fallback="/tabs/home">
        <button class="nx-icon-btn" type="button" (click)="showExport.set(true)" aria-label="Export"><ion-icon name="download-outline"></ion-icon></button>
      </nx-back-header>
      <main class="nx-page">
        @if (portal.overview().borrower) {
          <a class="nx-banner info" routerLink="/portal/loans" style="text-decoration:none;color:inherit"><ion-icon name="cash-outline"></ion-icon><span style="flex:1"><b>The loan you repay</b> is in My rent &amp; loans</span><ion-icon name="chevron-forward"></ion-icon></a>
        }
        <div class="tabs" role="tablist">
          @for (t of tabs; track t.key) {
            <button type="button" role="tab" [class.on]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="setTab(t.key)">{{ t.label }}</button>
          }
        </div>

        @let t = tab() === 'borrowed' ? svc.borrowedTotals() : svc.lentTotals();
        <section class="nx-hero hero" [class.borrow]="tab() === 'borrowed'">
          <span class="lbl">{{ tab() === 'borrowed' ? 'I still owe' : 'Still to collect' }}</span>
          <b class="big">{{ t.pending | inr }}</b>
          <div class="grid">
            <div><span>{{ tab() === 'borrowed' ? 'Total borrowed' : 'Total lent' }}</span><b>{{ t.given | inr }}</b></div>
            <div><span>Principal outstanding</span><b>{{ t.principalOutstanding | inr }}</b></div>
            <div><span>Interest {{ tab() === 'borrowed' ? 'paid' : 'received' }}</span><b>{{ t.interestReceived | inr }}</b></div>
            <div><span>Interest expected</span><b>{{ t.interestExpected | inr }}</b></div>
            <div><span>Interest pending (full months)</span><b>{{ pendingInt().months | inr }}</b></div>
            <div><span>Running days (not added)</span><b>{{ pendingInt().days | inr }}</b></div>
          </div>
          @if (t.overdueCount) { <span class="warn"><ion-icon name="alert-circle-outline"></ion-icon> {{ t.overdueCount }} overdue · {{ t.overdue | inr }}</span> }
        </section>

        @if (svc.error(); as e) {
          <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load(true)">Retry</button></nx-error-state>
        }
        @if (customers.isOwner() && tab() === 'lent' && svc.records().length) {
          <a class="nx-banner info" routerLink="/customers" style="text-decoration:none;color:inherit"><ion-icon name="person-add-outline"></ion-icon><span style="flex:1"><b>Customers</b>: give borrowers their own login</span><ion-icon name="chevron-forward"></ion-icon></a>
        }

        <div class="nx-field q"><ion-icon name="search-outline" aria-hidden="true"></ion-icon><input type="search" placeholder="Search person or note" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search" /></div>

        @if (svc.loading()) {
          <nx-skeleton-list [count]="3" />
        } @else if (tab() === 'people') {
          <div class="nx-list">
            @for (p of people(); track p.key) {
              <button type="button" class="nx-row" (click)="openPerson(p)">
                <span [class]="'nx-tile ' + (p.lent ? 'green' : 'amber')"><b>{{ initials(p.name) }}</b></span>
                <span class="body">
                  <span class="title">{{ p.name }}</span>
                  <span class="sub">{{ p.lent && p.borrowed ? 'Lent and borrowed' : p.lent ? 'Lent' : 'Borrowed' }} · {{ p.records }} {{ p.records === 1 ? 'record' : 'records' }}@if (p.overdue) { · <em class="nx-out">overdue {{ p.overdue | inr }}</em> }</span>
                </span>
                <span class="trail">
                  @if (p.lent; as x) { {{ x.principalOutstanding + x.interestPending | inr }}<small>to collect</small> }
                  @if (p.borrowed; as x) { {{ x.principalOutstanding + x.interestPending | inr }}<small>I owe</small> }
                </span>
              </button>
            } @empty {
              <nx-empty-state icon="people-outline" title="No people yet" text="People appear here once you record money lent or borrowed." />
            }
          </div>
        } @else {
          <div class="chips" role="radiogroup" aria-label="Show">
            @for (s of shows; track s.key) { <button type="button" role="radio" [class.on]="show() === s.key" [attr.aria-checked]="show() === s.key" (click)="show.set(s.key)">{{ s.label }}</button> }
          </div>
          <div class="nx-list">
            @for (i of list(); track i.rec.id) {
              <a class="nx-row" [routerLink]="['/lending', i.rec.id]">
                <nx-thumb [src]="photos.photoOf('lending_record', i.rec.id)"><span [class]="'nx-tile ' + tone(i.sum.status)"><b>{{ initials(i.rec.person_name) }}</b></span></nx-thumb>
                <span class="body">
                  <span class="title">{{ i.rec.person_name }}</span>
                  <span class="sub">{{ i.rec.principal | inr }} · {{ rate(i.sum.state.rate_bps, i.rec.frequency) }} · since {{ i.rec.start_date | shortDate }}</span>
                  <span class="sub">
                    <span [class]="'nx-pill ' + pill(i.sum.status)">{{ statusLabel[i.sum.status] }}</span>
                    @if (i.sum.overdueAmount) { {{ i.sum.overdueAmount | inr }} overdue }
                    @else if (i.sum.nextDue) { next {{ i.sum.nextDue | shortDate }} · {{ i.sum.nextAmount | inr }} }
                  </span>
                </span>
                <span class="trail">{{ i.sum.state.totalDue | inr }}
                  @if (i.int.months) { <small>{{ count(i.int.monthCount, 'month') }} int. {{ i.int.months | inr }}</small> }
                  @if (!i.int.months) { <small>principal</small> }
                </span>
              </a>
            } @empty {
              <nx-empty-state [icon]="tab() === 'lent' ? 'cash-outline' : 'wallet-outline'" [title]="query() ? 'Nothing matches' : tab() === 'lent' ? 'No money lent yet' : 'No borrowings yet'" [text]="query() ? 'Try another name.' : 'Record who has your money, the rate and when it is due. Interest is worked out for you.'" />
            }
          </div>
        }
      </main>
      <a slot="fixed" class="fab" [hidden]="picking() || showExport()" routerLink="/lending/new" [queryParams]="{ kind: tab() === 'borrowed' ? 'borrowed' : 'lent' }" aria-label="Add record"><ion-icon name="add"></ion-icon></a>

      @if (picking(); as p) {
        <nx-fin-sheet [title]="p.name + ': choose a record'" (closed)="picking.set(null)">
          <div class="nx-list">
            @for (i of choices(); track i.rec.id) {
              <button type="button" class="nx-row" (click)="go(['/lending', i.rec.id])">
                <span [class]="'nx-tile ' + (i.rec.kind === 'lent' ? 'green' : 'amber')"><ion-icon [name]="i.rec.kind === 'lent' ? 'arrow-up-outline' : 'arrow-down-outline'"></ion-icon></span>
                <span class="body">
                  <span class="title">{{ i.rec.kind === 'lent' ? 'Lent' : 'Borrowed' }} {{ i.rec.principal | inr }}</span>
                  <span class="sub">since {{ i.rec.start_date | shortDate }} · {{ rate(i.sum.state.rate_bps, i.rec.frequency) }}</span>
                  <span class="sub"><span [class]="'nx-pill ' + pill(i.sum.status)">{{ statusLabel[i.sum.status] }}</span></span>
                </span>
                <span class="trail">{{ i.sum.state.totalDue | inr }}<small>{{ i.rec.kind === 'lent' ? 'to collect' : 'I owe' }}</small></span>
              </button>
            }
          </div>
          @if (p.lent && p.lent.records > 1) { <button class="nx-btn outline" type="button" (click)="go(['/lending/person', p.key], 'lent')">All money lent, together</button> }
          @if (p.borrowed && p.borrowed.records > 1) { <button class="nx-btn outline" type="button" (click)="go(['/lending/person', p.key], 'borrowed')">All money borrowed, together</button> }
        </nx-fin-sheet>
      }

      @if (showExport()) {
        <nx-fin-sheet title="Export lending report" (closed)="showExport.set(false)">
          <p class="hint">Every record (lent and borrowed) with balances as of today, plus person-wise totals.</p>
          <button class="nx-btn" type="button" (click)="export('pdf')" [disabled]="busy()"><ion-icon name="document-text-outline"></ion-icon> PDF report</button>
          <button class="nx-btn outline" type="button" (click)="export('csv')" [disabled]="busy()"><ion-icon name="grid-outline"></ion-icon> Spreadsheet (CSV, opens in Excel)</button>
        </nx-fin-sheet>
      }
    </ion-content>
  `,
  styles: `
    main { padding-bottom: 96px; }
    .tabs { display: grid; grid-template-columns: repeat(3, 1fr); background: var(--nx-surface-2); border-radius: 14px; padding: 4px; gap: 4px; }
    .tabs button { border: 0; background: transparent; border-radius: 10px; padding: 8px; font: 600 13px var(--nx-font-body); color: var(--nx-muted); cursor: pointer; }
    .tabs button.on { background: var(--nx-surface); color: var(--nx-ink); box-shadow: var(--nx-shadow-card); }
    .hero { display: flex; flex-direction: column; gap: 4px; }
    .lbl { font-size: 13px; opacity: .85; }
    .big { font: 700 28px var(--nx-font-display); }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .grid div { display: flex; flex-direction: column; background: rgba(255, 255, 255, .14); border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .grid span { font-size: 11.5px; opacity: .85; }
    .grid b { font: 600 14px var(--nx-font-display); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .warn { display: flex; gap: 6px; align-items: center; font-size: 13px; font-weight: 600; margin-top: 6px; }
    .q { position: relative; }
    .q ion-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--nx-muted); }
    .q input { padding-left: 36px; }
    .chips { display: flex; gap: 6px; overflow-x: auto; }
    .chips button { border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; white-space: nowrap; }
    .chips button.on { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .nx-tile b { font: 700 13px var(--nx-font-display); }
    .sub .nx-pill { margin-right: 4px; }
    .trail small { display: block; font: 400 11px var(--nx-font-body); color: var(--nx-muted); }
    em { font-style: normal; }
    .hint { margin: 0; font-size: 13px; color: var(--nx-muted); }
    .fab[hidden] { display: none; }
    .fab { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); width: 58px; height: 58px; border-radius: 18px; background: var(--nx-primary); color: var(--nx-primary-contrast); display: grid; place-items: center; font-size: 28px; box-shadow: var(--nx-shadow-hero); text-decoration: none; }
  `,
})
export class LendingPage implements OnInit {
  readonly photos = inject(FinanceFilesService);
  readonly svc = inject(LendingService);
  protected readonly customers = inject(CustomersService);
  protected readonly portal = inject(PortalService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly statusLabel = STATUS_LABEL;
  readonly tabs: { key: Tab; label: string }[] = [
    { key: 'lent', label: 'Lent' },
    { key: 'borrowed', label: 'Borrowed' },
    { key: 'people', label: 'People' },
  ];
  readonly shows: { key: Show; label: string }[] = [
    { key: 'open', label: 'Open' },
    { key: 'overdue', label: 'Overdue' },
    { key: 'settled', label: 'Settled' },
    { key: 'all', label: 'All' },
  ];
  readonly tab = signal<Tab>('lent');
  readonly show = signal<Show>('open');
  readonly query = signal('');
  readonly busy = signal(false);
  readonly showExport = signal(false);

  readonly list = computed(() => {
    const q = this.query().trim().toLowerCase();
    const kind = this.tab();
    return this.svc
      .items()
      .filter((i) => i.rec.kind === kind)
      .filter((i) => {
        const st = i.sum.status;
        if (this.show() === 'open' && st === 'settled') return false;
        if (this.show() === 'overdue' && st !== 'overdue') return false;
        if (this.show() === 'settled' && st !== 'settled') return false;
        return !q || `${i.rec.person_name} ${i.rec.notes} ${i.rec.mobile ?? ''}`.toLowerCase().includes(q);
      })
      .sort((a, b) => rank(a.sum.status) - rank(b.sum.status) || (a.sum.nextDue ?? '9999').localeCompare(b.sum.nextDue ?? '9999'));
  });

  readonly people = computed(() => {
    const q = this.query().trim().toLowerCase();
    const byName = new Map<string, Person>();
    for (const r of this.svc.people()) {
      const key = personKey(r.name);
      const p = byName.get(key) ?? { key, name: r.name, records: 0, overdue: 0 };
      byName.set(key, { ...p, [r.kind]: r, records: p.records + r.records, overdue: p.overdue + r.overdue });
    }
    return [...byName.values()].filter((p) => !q || p.name.toLowerCase().includes(q));
  });

  /** The person whose records are listed to choose from. */
  readonly picking = signal<Person | null>(null);
  readonly choices = computed(() => {
    const p = this.picking();
    return p ? this.svc.ofPerson(p.key).sort((a, b) => rank(a.sum.status) - rank(b.sum.status) || b.rec.start_date.localeCompare(a.rec.start_date)) : [];
  });

  /** One record opens at once; with several, the user chooses. */
  openPerson(p: Person): void {
    const mine = this.svc.ofPerson(p.key);
    if (mine.length === 1) this.go(['/lending', mine[0].rec.id]);
    else this.picking.set(p);
  }

  go(path: string[], kind?: LendingKind): void {
    this.picking.set(null);
    void this.router.navigate(path, { queryParams: kind ? { kind } : {} });
  }

  ngOnInit(): void {
    const t = this.route.snapshot.queryParamMap.get('tab');
    if (t === 'borrowed' || t === 'people' || t === 'lent') this.tab.set(t);
    void this.load();
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  setTab(t: Tab): void {
    this.tab.set(t);
    void this.router.navigate([], { queryParams: { tab: t }, replaceUrl: true });
  }

  load(force = false): Promise<unknown> {
    return this.svc.load(force).catch(() => undefined);
  }

  async refresh(ev: Event): Promise<void> {
    await this.load(true);
    (ev.target as HTMLIonRefresherElement).complete();
  }

  rate = rateLabel;

  initials(name: string): string {
    return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
  }

  readonly count = countText;
  /** Pending interest of the shown tab (lent, or borrowed). */
  readonly pendingInt = computed(() => sumInterest(this.svc.items().filter((i) => (i.rec.kind === 'borrowed') === (this.tab() === 'borrowed')).map((i) => i.int)));

  tone(s: LendingStatus): string {
    return { settled: 'green', overdue: 'red', due_soon: 'amber', active: 'violet' }[s];
  }

  pill(s: LendingStatus): string {
    return { settled: 'ok', overdue: 'bad', due_soon: 'warn', active: 'info' }[s];
  }

  async export(kind: 'pdf' | 'csv'): Promise<void> {
    this.busy.set(true);
    const items = this.svc.items();
    const name = `Nexora lending ${todayIso()}`;
    try {
      if (kind === 'csv') {
        await saveExport('csv', name, [
          ['Type', 'Person', 'Mobile', 'Start', 'Due', 'Rate', 'Amount given (INR)', 'Principal received (INR)', 'Interest received (INR)', 'Principal outstanding (INR)', 'Interest pending, full months (INR)', 'Overdue (INR)', 'Status'],
          ...items.map((i) => [
            i.rec.kind === 'lent' ? 'Lent' : 'Borrowed',
            i.rec.person_name,
            i.rec.mobile ?? '',
            i.rec.start_date,
            i.rec.due_date ?? '',
            rateLabel(i.sum.state.rate_bps, i.rec.frequency),
            csvAmount(i.sum.state.disbursed),
            csvAmount(i.sum.state.principalReceived),
            csvAmount(i.sum.state.interestReceived),
            csvAmount(i.sum.state.principalOutstanding),
            csvAmount(i.int.months),
            csvAmount(i.sum.overdueAmount),
            STATUS_LABEL[i.sum.status],
          ]),
        ]);
      } else {
        const lent = this.svc.lentTotals();
        const bor = this.svc.borrowedTotals();
        const cols = [
          { label: 'Person', width: 0.24 },
          { label: 'Rate', width: 0.16 },
          { label: 'Given', width: 0.15, align: 'right' as const },
          { label: 'Received', width: 0.15, align: 'right' as const },
          { label: 'Outstanding', width: 0.16, align: 'right' as const },
          { label: 'Status', width: 0.14 },
        ];
        const rowsOf = (k: LendingKind) =>
          items
            .filter((i) => i.rec.kind === k)
            .map((i) => [i.rec.person_name, rateLabel(i.sum.state.rate_bps, i.rec.frequency), pdfInr(i.sum.state.disbursed), pdfInr(i.sum.state.principalReceived + i.sum.state.interestReceived), pdfInr(i.sum.state.totalDue), STATUS_LABEL[i.sum.status]]);
        const blob = await financePdf('Lending & interest report', `As of ${todayIso()}`, [
          {
            title: 'Summary',
            pairs: [
              ['Total lent', pdfInr(lent.given)],
              ['To collect', pdfInr(lent.pending)],
              ['Interest received', pdfInr(lent.interestReceived)],
              ['Overdue (lent)', pdfInr(lent.overdue)],
              ['Total borrowed', pdfInr(bor.given)],
              ['I owe', pdfInr(bor.pending)],
              ['Interest paid', pdfInr(bor.interestReceived)],
              ['Overdue (borrowed)', pdfInr(bor.overdue)],
            ],
          },
          { title: 'Money lent', columns: cols, rows: rowsOf('lent') },
          { title: 'Money borrowed', columns: cols, rows: rowsOf('borrowed') },
          {
            title: 'Person-wise',
            columns: [
              { label: 'Person', width: 0.3 },
              { label: 'Type', width: 0.14 },
              { label: 'Given', width: 0.18, align: 'right' },
              { label: 'Outstanding', width: 0.2, align: 'right' },
              { label: 'Overdue', width: 0.18, align: 'right' },
            ],
            rows: this.svc.people().map((p) => [p.name, p.kind === 'lent' ? 'Lent' : 'Borrowed', pdfInr(p.given), pdfInr(p.principalOutstanding + p.interestPending), pdfInr(p.overdue)]),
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

const rank = (s: LendingStatus) => ({ overdue: 0, due_soon: 1, active: 2, settled: 3 })[s];
