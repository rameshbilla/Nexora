import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { deliverFile } from '../../core/native/file-export';
import { chitReport, DUE_LABEL, monthName, REQUEST_STATUS } from '../../shared/domain/chit-group';
import { XLSX_MIME, xlsxBytes } from '../../shared/domain/xlsx';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { ColumnsComponent } from '../money/shared/fin-ui';
import { financePdf, saveExport } from '../money/shared/finance-export';
import { chitPdf, chitXlsx } from './chit-export';
import { ChitScreen } from './chit-ui';

type View = 'due' | 'payments' | 'lifting' | 'requests';

/** Figures of all or one group for a date range, with PDF and Excel. */
@Component({
  selector: 'nx-chit-reports',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe, ColumnsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl ct">
      <nx-back-header title="Chit reports" fallback="/chit-groups" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (!svc.loaded()) { @if (!svc.error()) { <nx-skeleton-list /> } } @else {
          @let x = r();
          <section class="nx-card stack"><div class="nx-field"><label for="rr-g">Chit group</label><select id="rr-g" (change)="group.set(val($event))"><option value="">All groups</option>@for (g of svc.groups(); track g.id) { <option [value]="g.id" [selected]="g.id === group()">{{ g.name }}</option> }</select></div>
            <div class="nx-grid-2"><div class="nx-field"><label for="rr-a">From</label><input id="rr-a" type="date" [value]="from()" (change)="from.set(val($event) || from())" /></div><div class="nx-field"><label for="rr-b">To</label><input id="rr-b" type="date" [value]="to()" (change)="to.set(val($event) || to())" /></div></div>
            @if (from() > to()) { <p class="bad" role="alert">The first date is after the last one.</p> }</section>
          <section class="pt-grid" aria-label="Totals">
            <div class="nx-card"><small>Collected</small><b class="paid">{{ x.collected | inr }}</b></div><div class="nx-card"><small>Pending</small><b class="due">{{ x.pending | inr }}</b></div><div class="nx-card"><small>Overdue</small><b class="late">{{ x.overdue | inr }}</b></div><div class="nx-card"><small>Payouts published</small><b>{{ payouts() | inr }}</b></div>
            <div class="nx-card"><small>Groups</small><b>{{ x.groups.total }}</b><small>{{ x.groups.active }} active, {{ x.groups.completed }} completed</small></div><div class="nx-card"><small>Members</small><b>{{ x.members.total }}</b><small>{{ x.members.active }} in active groups</small></div>
          </section>
          @if (bars().length) { <section class="nx-card stack"><h2>Month by month</h2><nx-columns [data]="bars()" colorA="var(--nx-primary)" colorB="var(--nx-success)" legendA="Due" legendB="Collected" /></section> }
          <div class="nx-grid-2"><button class="nx-btn sm" type="button" [disabled]="busy() || from() > to()" (click)="pdf()"><ion-icon name="document-text-outline"></ion-icon> PDF</button><button class="nx-btn sm outline" type="button" [disabled]="busy() || from() > to()" (click)="excel()"><ion-icon name="download-outline"></ion-icon> Excel</button></div>
          @if (error(); as e) { <p class="bad" role="alert">{{ e }}</p> }
          <div class="nx-chips" role="tablist">@for (t of views; track t.key) { <button type="button" role="tab" [class.on]="view() === t.key" [attr.aria-selected]="view() === t.key" (click)="view.set(t.key); limit.set(30)">{{ t.label }}</button> }</div>
          <div class="nx-list">
            @for (l of lines().slice(0, limit()); track $index) { <div class="nx-row"><span class="body"><span class="title">{{ l.title }}</span><span class="sub">{{ l.sub }}</span><span class="sub">{{ l.date | shortDate }}</span></span><span class="trail ct-trail">@if (l.amount !== null) { <span>{{ l.amount | inr }}</span> }<span [class]="'nx-pill ' + l.tone">{{ l.pill }}</span></span></div> }
            @empty { <nx-empty-state icon="document-text-outline" title="Nothing in these dates" /> }
          </div>
          @if (lines().length > limit()) { <button class="nx-btn ghost" type="button" (click)="limit.set(limit() + 50)">Show more</button> }
        }
      </main>
    </ion-content>
  `,
  styles: `.bad { margin: 0; color: var(--nx-danger); font-size: 13.5px; }`,
})
export class ChitReportsPage extends ChitScreen {
  readonly group = signal('');
  readonly from = signal(`${+this.today.slice(0, 4) - 1}${this.today.slice(4, 7)}-01`);
  readonly to = signal(this.today);
  readonly view = signal<View>('due');
  readonly limit = signal(30);
  readonly views: { key: View; label: string }[] = [{ key: 'due', label: 'Pending' }, { key: 'payments', label: 'Payments' }, { key: 'lifting', label: 'Lifting' }, { key: 'requests', label: 'Requests' }];
  readonly r = computed(() => chitReport(this.svc.groups().filter((g) => !this.group() || g.id === this.group()), this.today, this.from(), this.to()));
  readonly payouts = computed(() => this.r().lifted.reduce((s, x) => s + x.result.net_payout, 0));
  readonly bars = computed(() => this.r().months.slice(-12).map((m) => ({ label: monthName(`${m.month}-01`).slice(0, 3), a: m.due, b: m.collected })));
  readonly lines = computed((): { title: string; sub: string; date: string; amount: number | null; pill: string; tone: string }[] => {
    const x = this.r();
    switch (this.view()) {
      case 'due': return x.rows.filter((d) => d.left > 0 && d.state !== 'upcoming').map((d) => ({ title: d.member.full_name, sub: `${d.group.code} · ${monthName(d.cycle.month)}`, date: d.cycle.due_date, amount: d.left, pill: DUE_LABEL[d.state].label, tone: DUE_LABEL[d.state].tone }));
      case 'payments': return x.payments.map((p) => ({ title: p.member.full_name, sub: `${p.group.code} · ${monthName(p.cycle.month)}`, date: p.payment.paid_on, amount: p.payment.amount, pill: 'Received', tone: 'ok' }));
      case 'lifting': return x.lifted.map((l) => ({ title: l.member.full_name, sub: `${l.group.code} · ${monthName(l.cycle.month)}`, date: l.result.result_date, amount: l.result.net_payout, pill: l.result.payout_status === 'paid' ? 'Paid' : 'Not paid yet', tone: l.result.payout_status === 'paid' ? 'ok' : 'warn' }));
      default: return x.requests.map((q) => ({ title: q.member.full_name, sub: `${q.group.code} · for ${monthName(q.cycle.month)}`, date: q.request.created_at.slice(0, 10), amount: null, pill: REQUEST_STATUS[q.request.status].label, tone: REQUEST_STATUS[q.request.status].tone }));
    }
  });
  private name(): string {
    const g = this.svc.group(this.group());
    return `Nexora-Chits-${g ? g.code + '-' : ''}${this.from()}-to-${this.to()}`;
  }
  pdf(): Promise<unknown> {
    return this.act(async () => saveExport('pdf', this.name(), await financePdf('Chit report', `${this.svc.group(this.group())?.name ?? 'All groups'}, ${this.from()} to ${this.to()}`, chitPdf(this.r()))));
  }
  excel(): Promise<unknown> {
    return this.act(() => deliverFile(new Blob([xlsxBytes(chitXlsx(this.r()))], { type: XLSX_MIME }), `${this.name()}.xlsx`, XLSX_MIME));
  }
}
