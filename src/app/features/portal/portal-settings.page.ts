import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { formatPhone } from '../../core/auth/identifier';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { phoneDigits } from '../rentals/rental-labels';
import { PortalService } from './portal.service';

type Pref = 'rent' | 'loan' | 'payments' | 'chit';

/** The customer's reminder choices, their details as the owner has them, and the owner's contact. */
@Component({
  selector: 'nx-portal-settings',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header title="Reminders & contact" fallback="/portal" />
      <main class="nx-page">
        @if (prefs(); as p) {
          <section class="nx-card col">
            <h2>Reminders</h2>
            @if (svc.overview().tenant) { <label class="rn-check"><input type="checkbox" [checked]="p.rent" [disabled]="busy()" (change)="set('rent', $any($event.target).checked)" /> Rent due and overdue</label> }
            @if (svc.overview().borrower) { <label class="rn-check"><input type="checkbox" [checked]="p.loan" [disabled]="busy()" (change)="set('loan', $any($event.target).checked)" /> Loan repayments due and overdue</label> }
            @if (svc.overview().chitMember) { <label class="rn-check"><input type="checkbox" [checked]="p.chit !== false" [disabled]="busy()" (change)="set('chit', $any($event.target).checked)" /> Chit instalments and lifting dates</label> }
            <label class="rn-check"><input type="checkbox" [checked]="p.payments" [disabled]="busy()" (change)="set('payments', $any($event.target).checked)" /> When a payment is recorded</label>
            <p class="nx-muted">Reminders appear in Nexora and as phone notifications. They never show amounts.</p>
          </section>
          @for (c of svc.customers(); track c.id) {
            <section class="nx-card col">
              <h2>{{ c.owner.name || 'Your owner' }}</h2>
              @if (c.owner.phone) {
                <div class="pt-btns">
                  <a class="nx-btn sm" [href]="'tel:' + c.owner.phone"><ion-icon name="call-outline"></ion-icon> Call</a>
                  <a class="nx-btn sm outline" [href]="'https://wa.me/' + digits(c.owner.phone)" target="_blank" rel="noopener"><ion-icon name="logo-whatsapp"></ion-icon> WhatsApp</a>
                </div>
              }
              <dl class="nx-kv wide">
                <dt>Your name</dt><dd>{{ c.name }}</dd>
                <dt>Customer ID</dt><dd>{{ c.code }}</dd>
                <dt>Mobile</dt><dd>{{ phone(c.mobile) }}</dd>
                <dt>Username</dt><dd>{{ c.username }}</dd>
                @for (x of c.chits ?? []; track x.member.id) { <dt>{{ x.group.name }}</dt><dd>{{ x.member.member_code }}, member no. {{ x.member.member_no }}@if (x.member.nominee_name) { <br />Nominee: {{ x.member.nominee_name }}@if (x.member.nominee_relation) { ({{ x.member.nominee_relation }}) } }</dd> }
              </dl>
              <p class="nx-muted">To correct your name or mobile number here, ask {{ c.owner.name || 'your owner' }}.</p>
            </section>
          }
          <nav class="nx-settings-list" aria-label="Account">
            <a routerLink="/account/password"><ion-icon class="lead-icon" name="lock-closed-outline"></ion-icon><span>Change password</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
            <a routerLink="/portal/join"><ion-icon class="lead-icon" name="key-outline"></ion-icon><span>Add another owner or lender</span><ion-icon class="chev" name="chevron-forward"></ion-icon></a>
          </nav>
        } @else { <nx-empty-state icon="person-outline" title="Nothing to set yet" /> }
      </main>
    </ion-content>
  `,
  styles: `
    .col { display: flex; flex-direction: column; gap: 12px; }
    h2 { font: 600 16px var(--nx-font-display); margin: 0; }
    p { margin: 0; font-size: 12.5px; }
  `,
})
export class PortalSettingsPage {
  readonly svc = inject(PortalService);
  private readonly toast = inject(ToastService);
  readonly busy = signal(false);
  readonly prefs = computed(() => this.svc.customers()[0]?.prefs ?? null);
  readonly digits = phoneDigits;
  readonly phone = formatPhone;

  async set(key: Pref, on: boolean): Promise<void> {
    const now = this.prefs();
    if (!now || this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.setPrefs({ ...now, [key]: on });
      await this.toast.show('Saved', 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
