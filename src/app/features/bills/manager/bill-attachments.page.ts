import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { billTitle } from '../../../shared/domain/bills-manager';
import { formatInr } from '../../../shared/domain/money';
import { longDate } from '../../../shared/domain/dates';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../../shared/ui/empty-state.component';
import { FinanceFilesComponent } from '../../money/shared/finance-files.component';
import { FinanceFilesService } from '../../money/shared/finance-files.service';
import { BillsScreen } from './bills-ui';

/** Every bill document and payment receipt, under the bill it belongs to. */
@Component({
  selector: 'nx-bill-attachments',
  imports: [IonContent, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, FinanceFilesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content class="nx-bl">
      <nx-back-header title="Bill files" fallback="/bills" />
      <main class="nx-page">
        @if (!ready()) { <nx-skeleton-list /> } @else {
          @if (all().length > 5) { <div class="nx-field"><input type="search" placeholder="Search by bill" aria-label="Search by bill" [value]="text()" (input)="text.set($any($event.target).value)" /></div> }
          @for (r of shown().slice(0, limit()); track r.v.bill.id) {
            <section class="nx-card stack">
              <div class="nx-section-head"><h2>{{ r.title }}</h2><a [routerLink]="['/bills', r.v.bill.id]">Open bill</a></div>
              <p class="nx-muted small">Due {{ r.due }}</p>
              @if (r.docs) { <nx-finance-files type="bill" [entityId]="r.v.bill.id" label="Documents" [replaceable]="true" /> }
              @for (p of r.pays; track p.id) { <nx-finance-files type="bill_payment" [entityId]="p.id" [label]="'Receipt · ' + p.label" [replaceable]="true" /> }
            </section>
          } @empty { <nx-empty-state icon="attach-outline" title="No files yet" text="Open a bill to attach its PDF or photo, or add a receipt to a payment."><a class="nx-btn sm" routerLink="/bills/all">See bills</a></nx-empty-state> }
          @if (shown().length > limit()) { <button class="nx-btn outline" type="button" (click)="limit.set(limit() + 20)">Show more</button> }
        }
      </main>
    </ion-content>
  `,
})
export class BillAttachmentsPage extends BillsScreen implements OnInit {
  private readonly files = inject(FinanceFilesService);
  readonly text = signal('');
  readonly limit = signal(20);
  readonly all = computed(() =>
    [...this.svc.views()].reverse()
      .map((v) => ({
        v, title: billTitle(v.bill), due: longDate(v.bill.due_date), docs: this.files.countOf('bill', v.bill.id),
        pays: this.svc.paymentsOf(v.bill.id).filter((p) => this.files.countOf('bill_payment', p.id)).map((p) => ({ id: p.id, label: `${formatInr(p.paid_amount)}, ${longDate(p.paid_at)}` })),
      }))
      .filter((r) => r.docs || r.pays.length),
  );
  readonly shown = computed(() => this.all().filter((r) => r.title.toLowerCase().includes(this.text().trim().toLowerCase())));

  ngOnInit(): void {
    void this.open();
  }
}
