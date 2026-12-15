import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { daysAgo, fmt, isoDay } from '../core/format';
import { Analytics } from '../core/models';
import { Session } from '../core/session';
import { errorText } from '../core/ui';
import { BarListComponent } from '../shared/bar-list';
import { LineChartComponent } from '../shared/line-chart';

const FEATURE_LABELS: Record<string, string> = {
  money: 'Daily Money', chits: 'Chit funds', lending: 'Lending & borrowing', bank_interest: 'Bank interest', calendar: 'Calendar & events', notes: 'Notes',
  messages: 'Messages', bills: 'Bills', policies: 'Insurance & loans', trips: 'Trips', warranties: 'Warranties', vault: 'Vault', documents: 'Documents', assistant: 'AI assistant',
};

/** Aggregate statistics only. No amount, balance or transaction detail is ever returned. */
@Component({
  selector: 'ax-analytics',
  imports: [FormsModule, LineChartComponent, BarListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><div><h1>Analytics</h1><p>Counts of users and records. Personal financial details are never included.</p></div></div>
      <form class="toolbar" (ngSubmit)="load()" aria-label="Date range">
        @for (p of presets; track p.days) { <button type="button" class="btn sm" [class.ghost]="preset() !== p.days" (click)="usePreset(p.days)">{{ p.label }}</button> }
        <label class="check">From <input type="date" name="from" [(ngModel)]="from" [max]="to" /></label>
        <label class="check">To <input type="date" name="to" [(ngModel)]="to" [max]="today" /></label>
        <button class="btn ghost sm" type="submit" (click)="preset.set(0)">Apply</button>
      </form>
      @if (error()) { <p class="notice danger" role="alert">{{ error() }}</p> }

      @if (a(); as a) {
        <div class="kpis">
          <div class="kpi"><span class="k">Registrations</span><span class="v">{{ n(total(a.registrations)) }}</span><span class="s">{{ day(a.from) }} – {{ day(a.to) }}</span></div>
          <div class="kpi"><span class="k">Average daily active</span><span class="v">{{ n(avgDau()) }}</span></div>
          <div class="kpi"><span class="k">Monthly active (end of range)</span><span class="v">{{ n(a.active.at(-1)?.mau ?? 0) }}</span></div>
          <div class="kpi"><span class="k">Support tickets opened</span><span class="v">{{ n(a.support.created) }}</span><span class="s">avg. resolution {{ a.support.avg_resolution_hours ?? '—' }} h</span></div>
          <div class="kpi"><span class="k">Notifications sent</span><span class="v">{{ n(a.notifications.broadcasts) }}</span><span class="s">{{ n(a.notifications.recipients) }} deliveries</span></div>
        </div>
        <div class="grid two">
          <section class="card"><ax-line-chart title="User registrations per day" unit="sign-ups" [points]="regs()" /></section>
          <section class="card"><ax-line-chart title="Daily active users" [points]="dau()" /></section>
          <section class="card"><ax-line-chart title="Monthly active users (rolling 30 days)" [points]="mau()" /></section>
          <section class="card"><ax-line-chart title="Support tickets opened per day" unit="tickets" [points]="tickets()" /></section>
        </div>
        <div class="grid three" style="margin-top:16px">
          <section class="card"><ax-bar-list title="Feature usage (users who added records)" [bars]="usage()" [max]="14" /></section>
          <section class="card"><ax-bar-list title="App version" [bars]="versions()" /></section>
          <section class="card"><ax-bar-list title="Device model" [bars]="models()" /></section>
          <section class="card"><ax-bar-list title="Tickets by category" unit="tickets" [bars]="byCategory()" /></section>
          <section class="card"><ax-bar-list title="Tickets by status" unit="tickets" [bars]="byStatus()" /></section>
          <section class="card"><ax-bar-list title="Tickets by priority" unit="tickets" [bars]="byPriority()" /></section>
        </div>
      } @else if (!error()) { <p class="muted">Loading…</p> }
    </div>
  `,
})
export class AnalyticsPage implements OnInit {
  private readonly session = inject(Session);
  protected readonly presets = [{ days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }, { days: 365, label: '12 months' }];
  protected readonly today = isoDay(new Date());
  protected from = daysAgo(29);
  protected to = this.today;
  protected readonly preset = signal(30);
  protected readonly a = signal<Analytics | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly n = fmt.num;
  protected readonly day = fmt.day;

  protected readonly regs = computed(() => (this.a()?.registrations ?? []).map((p) => ({ day: p.day, value: p.count })));
  protected readonly dau = computed(() => (this.a()?.active ?? []).map((p) => ({ day: p.day, value: p.dau })));
  protected readonly mau = computed(() => (this.a()?.active ?? []).map((p) => ({ day: p.day, value: p.mau })));
  protected readonly tickets = computed(() => (this.a()?.support.by_day ?? []).map((p) => ({ day: p.day, value: p.count })));
  protected readonly avgDau = computed(() => {
    const d = this.a()?.active ?? [];
    return d.length ? Math.round(d.reduce((s, x) => s + x.dau, 0) / d.length) : 0;
  });
  protected readonly usage = computed(() => (this.a()?.feature_usage ?? []).map((f) => ({ label: FEATURE_LABELS[f.feature] ?? f.feature, value: f.users, hint: `${fmt.num(f.records)} records` })));
  protected readonly versions = computed(() => (this.a()?.app_versions ?? []).map((v) => ({ label: v.version, value: v.users })));
  protected readonly models = computed(() => (this.a()?.device_models ?? []).map((v) => ({ label: v.model, value: v.users })));
  protected readonly byCategory = computed(() => toBars(this.a()?.support.by_category));
  protected readonly byStatus = computed(() => toBars(this.a()?.support.by_status));
  protected readonly byPriority = computed(() => toBars(this.a()?.support.by_priority));

  ngOnInit(): void {
    void this.load();
  }

  protected total(s: { count: number }[]): number {
    return s.reduce((t, p) => t + p.count, 0);
  }

  protected usePreset(days: number): void {
    this.preset.set(days);
    this.from = daysAgo(days - 1);
    this.to = this.today;
    void this.load();
  }

  protected async load(): Promise<void> {
    try {
      this.a.set(await this.session.call<Analytics>('analytics.get', { from: this.from, to: this.to }));
      this.error.set(null);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}

function toBars(m: Record<string, number> | undefined) {
  return Object.entries(m ?? {}).map(([k, v]) => ({ label: fmt.label(k), value: v }));
}
