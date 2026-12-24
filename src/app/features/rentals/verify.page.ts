import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { RentPayment } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, ShortDatePipe } from '../../shared/ui/pipes';
import { modeLabel } from './rental-labels';
import { RentalsService } from './rentals.service';

/** UPI / bank reference payments waiting for the owner to check their own bank or UPI app. */
@Component({
  selector: 'nx-rent-verify',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, InrPipe, ShortDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Payments to verify" fallback="/rentals" />
      <main class="nx-page">
        <p class="rn-note"><ion-icon name="shield-checkmark-outline"></ion-icon>
          <span>Open your bank or UPI app and look for each reference ID. Mark it verified only when you see the money. Nexora does not connect to banks.</span></p>
        <div class="nx-list">
          @for (p of list(); track p.id) {
            <article class="nx-card item">
              <a class="top" [routerLink]="['/rentals/agreement', p.agreement_id]">
                <span class="body"><b>{{ who(p) }}</b><span class="nx-muted small">{{ svc.unitLabel(svc.agreement(p.agreement_id)?.unit_id ?? '') }}</span></span>
                <b class="amt">{{ p.amount | inr }}</b>
              </a>
              <dl class="nx-kv">
                <dt>Reference</dt><dd class="ref">{{ p.txn_reference }}</dd>
                <dt>Mode</dt><dd>{{ mode(p) }}@if (p.upi_app) { · {{ p.upi_app }} }</dd>
                @if (p.bank_name) { <dt>Bank</dt><dd>{{ p.bank_name }}</dd> }
                <dt>Date</dt><dd>{{ (p.txn_date ?? p.payment_date) | shortDate }}</dd>
              </dl>
              @if (rejecting() === p.id) {
                <input class="reason" aria-label="Reason" placeholder="Reason (e.g. not received)" [value]="reason()" (input)="reason.set($any($event.target).value)" />
                <div class="btns">
                  <button class="nx-btn sm outline" type="button" (click)="rejecting.set(null)">Cancel</button>
                  <button class="nx-btn sm danger" type="button" (click)="reject(p)">Reject</button>
                </div>
              } @else {
                <div class="btns">
                  <button class="nx-btn sm" type="button" (click)="verify(p)"><ion-icon name="checkmark"></ion-icon> Verified</button>
                  <button class="nx-btn sm danger" type="button" (click)="rejecting.set(p.id); reason.set('')">Not received</button>
                </div>
              }
            </article>
          } @empty {
            <nx-empty-state icon="checkmark-done-outline" title="Nothing to verify" text="Payments saved with a UPI / bank reference show up here." />
          }
        </div>
      </main>
    </ion-content>
  `,
  styles: `
    .item { display: flex; flex-direction: column; gap: 10px; }
    .top { display: flex; align-items: center; gap: 10px; color: inherit; text-decoration: none; }
    .body { flex: 1; display: flex; flex-direction: column; gap: 2px; }
    .small { font-size: 12.5px; }
    .amt { font: 700 18px var(--nx-font-display); }
    .ref { font-family: monospace; letter-spacing: .04em; }
    .btns { display: flex; gap: 8px; }
    .btns .nx-btn { flex: 1; }
    .reason { font: 400 14px var(--nx-font-body); color: var(--nx-ink); background: var(--nx-surface); border: 1.5px solid var(--nx-line); border-radius: 12px; padding: 9px 10px; }
  `,
})
export class RentVerifyPage implements OnInit {
  protected readonly svc = inject(RentalsService);
  private readonly toast = inject(ToastService);
  protected readonly rejecting = signal<string | null>(null);
  protected readonly reason = signal('');
  protected readonly list = computed(() => this.svc.overview().pending);

  ngOnInit(): void {
    void this.svc.load();
  }

  protected who(p: RentPayment): string { return (p.tenant_id ? this.svc.tenant(p.tenant_id)?.full_name : '') || p.payer_name || 'Payer'; }
  protected mode(p: RentPayment): string { return modeLabel(p.payment_mode); }

  protected async verify(p: RentPayment): Promise<void> {
    await this.svc.verifyPayment(p.id).then(() => this.toast.show('Payment verified', 'success'), (e) => this.toast.error(e));
  }

  protected async reject(p: RentPayment): Promise<void> {
    await this.svc.rejectPayment(p.id, this.reason().trim()).then(() => this.toast.show('Payment rejected', 'success'), (e) => this.toast.error(e));
    this.rejecting.set(null);
  }
}
