import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { IonContent, IonIcon, IonRefresher, IonRefresherContent } from '@ionic/angular';
import { ReceiptKind } from '../../shared/domain/portal';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { PaymentRowComponent } from './payment-row.component';
import { PortalService } from './portal.service';
import { ReceiptSheetComponent } from './receipt-sheet.component';

/** Every rent, loan and chit payment with its receipt, and the receipts that are no longer valid. */
@Component({
  selector: 'nx-portal-receipts',
  imports: [IonContent, IonIcon, IonRefresher, IonRefresherContent, BackHeaderComponent, EmptyStateComponent, ErrorStateComponent, SkeletonListComponent, InrPipe, ShortDatePipe, PaymentRowComponent, ReceiptSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <nx-back-header title="Payments & receipts" fallback="/portal" />
      <main class="nx-page">
        @if (svc.error(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="svc.load()">Retry</button></nx-error-state> }
        @if (tabs().length > 2) {
          <div class="nx-segment" role="tablist">
            @for (t of tabs(); track t.key) { <button type="button" role="tab" [class.active]="show() === t.key" [attr.aria-selected]="show() === t.key" (click)="show.set(t.key)">{{ t.label }}</button> }
          </div>
        }
        @if (!svc.loaded() && svc.loading()) { <nx-skeleton-list /> } @else {
          <div class="nx-list">
            @for (p of payments(); track p.id) { <nx-payment-row [payment]="p" (receipt)="sheet.set({ kind: $event.kind, id: $event.id })" /> }
            @empty { <nx-empty-state icon="receipt-outline" title="No payments yet" text="Payments appear here once they are recorded." /> }
          </div>
          @if (old().length) {
            <div class="nx-section-head"><h2>Cancelled receipts</h2></div>
            <p class="nx-muted small">These numbers are no longer valid. They are kept so nothing disappears from your history.</p>
            <div class="nx-list">
              @for (r of old(); track r.id) {
                <div class="nx-row"><span class="nx-tile red"><ion-icon name="ban-outline"></ion-icon></span>
                  <span class="body"><span class="title strike">{{ r.receipt_no }}</span><span class="sub">{{ r.date | shortDate }} · {{ r.status_reason || 'Not valid' }}</span></span>
                  <span class="trail">{{ r.amount | inr }}</span></div>
              }
            </div>
          }
        }
      </main>
    </ion-content>
    @if (sheet(); as s) { <nx-receipt-sheet [kind]="s.kind" [paymentId]="s.id" (closed)="sheet.set(null)" /> }
  `,
  styles: `
    .small { font-size: 12.5px; margin: -8px 0 0; }
    .strike { text-decoration: line-through; }
    .nx-row { cursor: default; }
  `,
})
export class PortalReceiptsPage {
  readonly svc = inject(PortalService);
  /** Set by links from the dashboard and notifications: opens this payment's receipt. */
  readonly kind = input<string>();
  readonly open = input<string>();
  readonly sheet = linkedSignal<{ kind: ReceiptKind; id: string } | null>(() => (this.open() && (this.kind() === 'rent' || this.kind() === 'loan' || this.kind() === 'chit') ? { kind: this.kind() as ReceiptKind, id: this.open()! } : null));
  readonly show = signal<'all' | ReceiptKind>('all');
  readonly tabs = computed((): { key: 'all' | ReceiptKind; label: string }[] => {
    const o = this.svc.overview();
    return [{ key: 'all', label: 'All' }, ...(o.tenant ? [{ key: 'rent' as const, label: 'Rent' }] : []), ...(o.borrower ? [{ key: 'loan' as const, label: 'Loan' }] : []), ...(o.chitMember ? [{ key: 'chit' as const, label: 'Chit' }] : [])];
  });
  readonly payments = computed(() => this.svc.overview().recent.filter((p) => this.show() === 'all' || p.kind === this.show()));
  readonly old = computed(() => this.svc.receipts().filter((r) => r.status !== 'valid' && (this.show() === 'all' || r.kind === this.show())));

  async refresh(ev: Event): Promise<void> {
    await this.svc.load();
    await (ev.target as HTMLIonRefresherElement).complete();
  }
}
