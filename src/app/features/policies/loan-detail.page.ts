import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { LOAN_TYPES } from '../../shared/domain/catalog';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../shared/ui/pipes';
import { PoliciesService } from './policies.service';

@Component({
  selector: 'nx-loan-detail',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, InrPipe, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Loan" fallback="/finance/policies" />
      <main class="nx-page">
        @if (loan(); as l) {
          <section class="nx-hero head">
            <span>{{ meta().label }} · {{ l.lender }}</span>
            <span class="nx-amount big">{{ l.outstanding | inr }}</span>
            <span class="small">Outstanding of {{ l.principal | inr }}</span>
            <div class="track" role="progressbar" [attr.aria-valuenow]="info().paidPct" aria-valuemin="0" aria-valuemax="100" aria-label="Loan repaid"><span [style.width.%]="info().paidPct"></span></div>
            <span class="small">{{ info().paidPct }}% repaid</span>
          </section>
          <dl class="nx-card nx-kv">
            <dt>EMI</dt><dd>{{ l.emi_amount | inr }}</dd>
            <dt>Next EMI</dt><dd>{{ info().next ? (info().next | longDate) : 'Loan complete' }}</dd>
            <dt>EMIs left</dt><dd>{{ info().remaining }} of {{ l.tenure_months }}</dd>
            <dt>Interest</dt><dd>{{ l.interest_rate_bps / 100 }}% p.a.</dd>
            <dt>Started</dt><dd>{{ l.start_date | longDate }}</dd>
            <dt>Account</dt><dd>{{ l.account_last4 ? '••' + l.account_last4 : '—' }}</dd>
          </dl>
          @if (confirmDelete()) {
            <div class="nx-card" role="alertdialog"><p>Delete this loan and its EMI reminders?</p>
              <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()">Delete</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div></div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete loan</button>
          }
        } @else {
          <nx-empty-state icon="home-outline" title="Loan not found" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; gap: 4px; }
    .big { font-size: 30px; margin-top: 6px; }
    .small { font-size: 12.5px; opacity: .85; }
    .track { height: 8px; border-radius: 999px; background: rgba(255,255,255,.25); margin-top: 12px; overflow: hidden; }
    .track span { display: block; height: 100%; background: #3cf0a0; border-radius: inherit; }
  `,
})
export class LoanDetailPage implements OnInit {
  private readonly svc = inject(PoliciesService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly loan = computed(() => this.svc.loans().find((l) => l.id === this.id()));
  readonly meta = computed(() => LOAN_TYPES[this.loan()?.loan_type ?? 'other']);
  readonly info = computed(() => (this.loan() ? this.svc.loanInfo(this.loan()!) : { next: null, remaining: 0, paidPct: 0 }));
  readonly confirmDelete = signal(false);

  ngOnInit(): void {
    void this.svc.load();
  }

  async remove() {
    try {
      await this.svc.removeLoan(this.id());
      await this.toast.show('Loan deleted', 'success');
      await this.nav.navigateBack('/finance/policies');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
