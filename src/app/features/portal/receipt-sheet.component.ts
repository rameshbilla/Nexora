import { ChangeDetectionStrategy, Component, inject, input, OnInit, output, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { monthName } from '../../shared/domain/chit-group';
import { ReceiptKind } from '../../shared/domain/portal';
import { ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { FinSheetComponent } from '../money/shared/fin-ui';
import { PortalFilesService } from './portal-files.service';
import type { IssuedReceipt } from './portal-pdf';
import { PortalService } from './portal.service';

/** One payment's receipt, for the owner and for the customer: the same number and the same facts. */
@Component({
  selector: 'nx-receipt-sheet',
  imports: [IonIcon, FinSheetComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nx-fin-sheet title="Receipt" (closed)="closed.emit()">
      @if (error(); as e) {
        <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load()">Retry</button></nx-error-state>
      } @else if (receipt()) {
        @let r = receipt()!;
        <dl class="nx-kv wide">
          <dt>Receipt no.</dt><dd>{{ r.receipt_no }}</dd>
          <dt>Issued</dt><dd>{{ r.issued_at.slice(0, 10) | shortDate }}</dd>
          <dt>{{ r.kind === 'rent' ? 'Tenant' : r.kind === 'chit' ? 'Member' : 'Borrower' }}</dt><dd>{{ r.snapshot.party?.name || '—' }}</dd>
          <dt>Paid on</dt><dd>{{ r.snapshot.payment.date | shortDate }}</dd>
          <dt>Amount paid</dt><dd>{{ r.snapshot.payment.amount | inr }}</dd>
          @if (r.snapshot.payment.reference) { <dt>Reference</dt><dd>{{ r.snapshot.payment.reference }}</dd> }
          @if (r.kind === 'rent') {
            <dt>Property</dt><dd>{{ r.snapshot.property.name }}, {{ r.snapshot.property.unit }}</dd>
            <dt>Pending before</dt><dd>{{ r.snapshot.previous_pending | inr }}</dd>
            <dt>Still pending</dt><dd [class.nx-due]="r.snapshot.remaining > 0">{{ r.snapshot.remaining | inr }}</dd>
          } @else if (r.kind === 'chit') {
            <dt>Chit group</dt><dd>{{ r.snapshot.group.name }} ({{ r.snapshot.group.code }})</dd>
            <dt>Member no.</dt><dd>{{ r.snapshot.group.member_no }}</dd>
            <dt>Month</dt><dd>{{ month(r.snapshot.group.month) }} ({{ r.snapshot.group.month_no }} of {{ r.snapshot.group.months }})</dd>
            <dt>Instalment due</dt><dd>{{ r.snapshot.due | inr }}@if (r.snapshot.dividend) { <small> after {{ r.snapshot.dividend | inr }} dividend</small> }</dd>
            <dt>Still pending</dt><dd [class.nx-due]="r.snapshot.remaining > 0">{{ r.snapshot.remaining | inr }}</dd>
          } @else {
            <dt>To principal</dt><dd>{{ r.snapshot.payment.principal | inr }}</dd>
            <dt>To interest</dt><dd>{{ r.snapshot.payment.interest | inr }}</dd>
            @if (r.snapshot.principal_after !== null) { <dt>Principal left</dt><dd>{{ r.snapshot.principal_after | inr }}</dd> }
          }
        </dl>
        @if (r.kind !== 'loan' && r.snapshot.remaining > 0) { <p class="rn-note"><ion-icon name="information-circle-outline"></ion-icon><span>This is a receipt for a part payment. It shows the amount still pending.</span></p> }
        <div class="rn-chips" role="radiogroup" aria-label="Receipt language">
          <button type="button" role="radio" [class.on]="files.lang() === 'en'" [attr.aria-checked]="files.lang() === 'en'" (click)="files.setLang('en')">English</button>
          <button type="button" role="radio" lang="te" [class.on]="files.lang() === 'te'" [attr.aria-checked]="files.lang() === 'te'" (click)="files.setLang('te')">తెలుగు</button>
        </div>
        <div class="pt-btns">
          <button class="nx-btn sm" type="button" (click)="files.receipt(r, 'save')" [disabled]="files.busy()"><ion-icon name="download-outline"></ion-icon> {{ files.busy() ? 'Making PDF…' : 'Download PDF' }}</button>
          <button class="nx-btn sm outline" type="button" (click)="files.receipt(r, 'share')" [disabled]="files.busy()"><ion-icon name="share-social-outline"></ion-icon> Share</button>
        </div>
      } @else {
        <nx-skeleton-list [count]="2" />
      }
    </nx-fin-sheet>
  `,
})
export class ReceiptSheetComponent implements OnInit {
  private readonly portal = inject(PortalService);
  readonly files = inject(PortalFilesService);
  readonly kind = input.required<ReceiptKind>();
  readonly paymentId = input.required<string>();
  readonly closed = output<void>();
  readonly month = monthName;
  readonly receipt = signal<IssuedReceipt | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      this.receipt.set(await this.portal.receipt(this.kind(), this.paymentId()));
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not open the receipt.');
    }
  }
}
