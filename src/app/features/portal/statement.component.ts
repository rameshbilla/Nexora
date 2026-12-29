import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { addMonthsIso, todayIso } from '../../shared/domain/day-math';
import { loanStatement, placeOf, PortalCustomer, rentStatement } from '../../shared/domain/portal';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FileAction, PortalFilesService } from './portal-files.service';

/** Rent and loan statements with a date range. Rent and loans are always separate statements. */
@Component({
  selector: 'nx-statement',
  imports: [IonIcon, EmptyStateComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pt-stack' },
  template: `
    @if (current(); as c) {
      @if (options().length > 1) {
        <div class="nx-field"><label for="st-what">Statement for</label>
          <select id="st-what" [value]="c.id" (change)="picked.set($any($event.target).value)">@for (o of options(); track o.id) { <option [value]="o.id" [selected]="o.id === c.id">{{ o.label }}</option> }</select></div>
      }
      <div class="rn-chips" role="group" aria-label="Period">
        @for (p of presets; track p.label) { <button type="button" [class.on]="from() === p.from(today) && to() === today" (click)="from.set(p.from(today)); to.set(today)">{{ p.label }}</button> }
      </div>
      <div class="nx-grid-2">
        <div class="nx-field"><label for="st-from">From</label><input id="st-from" type="date" [max]="to()" [value]="from()" (change)="from.set($any($event.target).value)" /></div>
        <div class="nx-field"><label for="st-to">To</label><input id="st-to" type="date" [max]="today" [value]="to()" (change)="to.set($any($event.target).value)" /></div>
      </div>
      @if (!valid()) {
        <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>Choose a start date before the end date, up to today.</span></div>
      } @else {
        <section class="nx-card">
          <h2>{{ c.label }}</h2>
          <p class="nx-muted">{{ from() | shortDate }} to {{ to() | shortDate }}</p>
          <dl class="nx-kv">
            @if (rent(); as s) {
              <dt>{{ s.opening < 0 ? 'Opening advance' : 'Opening balance' }}</dt><dd>{{ abs(s.opening) | inr }}</dd>
              <dt>Rent ({{ s.months.length }})</dt><dd>{{ s.charged | inr }}</dd>
              <dt>Payments ({{ s.payments.length }})</dt><dd class="nx-in">{{ s.paid | inr }}</dd>
              @if (s.others > 0) { <dt>Paid by others</dt><dd>{{ s.others | inr }}</dd> }
              <dt>Overdue</dt><dd [class.nx-due]="s.overdue > 0">{{ s.overdue | inr }}</dd>
              <dt><b>{{ s.closing < 0 ? 'Closing advance' : 'Closing balance' }}</b></dt><dd>{{ abs(s.closing) | inr }}</dd>
            }
            @if (loan(); as s) {
              <dt>Original amount</dt><dd>{{ s.original | inr }}</dd>
              <dt>Principal repaid</dt><dd>{{ s.principalRepaid | inr }}</dd>
              <dt>Interest charged</dt><dd>{{ s.interestCharged | inr }}</dd>
              <dt>Interest paid</dt><dd>{{ s.interestPaid | inr }}</dd>
              <dt>Outstanding principal</dt><dd>{{ s.principal | inr }}</dd>
              <dt>Pending interest</dt><dd>{{ s.interestPending | inr }}</dd>
              <dt><b>Closing balance</b></dt><dd>{{ s.closing | inr }}</dd>
            }
          </dl>
        </section>
        <div class="pt-btns">
          <button class="nx-btn sm" type="button" (click)="make('save')" [disabled]="files.busy()"><ion-icon name="download-outline"></ion-icon> {{ files.busy() ? 'Making PDF…' : 'Download PDF' }}</button>
          <button class="nx-btn sm outline" type="button" (click)="make('share')" [disabled]="files.busy()"><ion-icon name="share-social-outline"></ion-icon> Share</button>
        </div>
      }
    } @else { <nx-empty-state icon="document-text-outline" title="Nothing to state yet" text="Statements are ready once a rental or loan is linked." /> }
  `,
  styles: `
    h2 { font: 600 16px var(--nx-font-display); margin: 0; }
    p { margin: 2px 0 12px; font-size: 13px; }
  `,
})
export class StatementComponent {
  readonly files = inject(PortalFilesService);
  readonly customers = input.required<readonly PortalCustomer[]>();
  readonly today = todayIso();
  readonly picked = signal<string | null>(null);
  readonly from = signal(addMonthsIso(this.today, -6));
  readonly to = signal(this.today);
  readonly presets = [
    { label: 'This month', from: (t: string) => `${t.slice(0, 8)}01` },
    { label: '3 months', from: (t: string) => addMonthsIso(t, -3) },
    { label: '6 months', from: (t: string) => addMonthsIso(t, -6) },
    { label: '1 year', from: (t: string) => addMonthsIso(t, -12) },
  ];
  readonly options = computed(() => this.customers().flatMap((c) => [
    ...c.agreements.map((ag) => ({ id: ag.agreement.id, label: `Rent · ${placeOf(ag)}`, c, ag, loan: null })),
    ...c.loans.map((loan) => ({ id: loan.record.id, label: `Loan · ${loan.record.id.slice(0, 8).toUpperCase()}`, c, ag: null, loan })),
  ]));
  readonly current = computed(() => this.options().find((o) => o.id === this.picked()) ?? this.options()[0]);
  readonly valid = computed(() => /^\d{4}-\d\d-\d\d$/.test(this.from()) && /^\d{4}-\d\d-\d\d$/.test(this.to()) && this.from() <= this.to() && this.to() <= this.today);
  readonly rent = computed(() => (this.valid() && this.current()?.ag ? rentStatement(this.current()!.ag!, this.from(), this.to()) : null));
  readonly loan = computed(() => (this.valid() && this.current()?.loan ? loanStatement(this.current()!.loan!, this.from(), this.to()) : null));
  readonly abs = Math.abs;

  make(how: FileAction): void {
    const o = this.current();
    if (o?.ag && this.rent()) void this.files.rentStatement(o.c, o.ag, this.rent()!, how);
    if (o?.loan && this.loan()) void this.files.loanStatement(o.c, o.loan, this.loan()!, how);
  }
}
