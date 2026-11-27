import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { POLICY_TYPES } from '../../shared/domain/catalog';
import { relativeDue } from '../../shared/domain/dates';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { InrPipe, LongDatePipe } from '../../shared/ui/pipes';
import { PoliciesService } from './policies.service';

@Component({
  selector: 'nx-policy-detail',
  imports: [IonContent, IonIcon, BackHeaderComponent, EmptyStateComponent, InrPipe, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Policy" fallback="/finance/policies" />
      <main class="nx-page">
        @if (policy(); as p) {
          <section class="nx-hero head">
            <ion-icon [name]="meta().icon"></ion-icon>
            <b class="name">{{ p.plan_name }}</b>
            <span>{{ p.insurer }}{{ p.policy_no_last4 ? ' · ••' + p.policy_no_last4 : '' }}</span>
            <span class="nx-amount big">{{ p.sum_insured | inr }}</span>
            <span class="small">{{ p.policy_type === 'vehicle' ? 'Sum insured' : 'Sum assured' }}</span>
          </section>
          @if (p.status === 'suggested') {
            <div class="nx-banner warn"><ion-icon name="sparkles"></ion-icon><span style="flex:1">Found automatically. Check the details, then confirm.</span>
              <button class="nx-btn sm" type="button" (click)="confirm()">Confirm</button></div>
          }
          <dl class="nx-card nx-kv">
            <dt>Type</dt><dd>{{ meta().label }}</dd>
            <dt>Premium</dt><dd>{{ p.premium | inr }} / {{ p.premium_frequency.replace('_', '-') }}</dd>
            <dt>Renewal</dt><dd>{{ p.renewal_date | longDate }}</dd>
            @if (p.renewal_date) { <dt></dt><dd class="nx-muted">{{ due(p.renewal_date) }}</dd> }
            <dt>Expiry</dt><dd>{{ p.expiry_date | longDate }}</dd>
            @if (p.maturity_date) { <dt>Maturity</dt><dd>{{ p.maturity_date | longDate }}</dd> }
            <dt>Nominee</dt><dd>{{ p.nominee_name ?? '—' }}</dd>
          </dl>
          @if (confirmDelete()) {
            <div class="nx-card" role="alertdialog"><p>Delete this policy and its renewal reminders?</p>
              <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()">Delete</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div></div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete policy</button>
          }
        } @else {
          <nx-empty-state icon="shield-outline" title="Policy not found" />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .head { display: flex; flex-direction: column; gap: 2px; }
    .head ion-icon { font-size: 30px; margin-bottom: 6px; }
    .name { font-family: var(--nx-font-display); font-size: 18px; }
    .big { font-size: 28px; margin-top: 10px; }
    .small { font-size: 12px; opacity: .85; }
  `,
})
export class PolicyDetailPage implements OnInit {
  private readonly svc = inject(PoliciesService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly policy = computed(() => this.svc.policies().find((p) => p.id === this.id()));
  readonly meta = computed(() => POLICY_TYPES[this.policy()?.policy_type ?? 'general']);
  readonly confirmDelete = signal(false);

  ngOnInit(): void {
    void this.svc.load();
  }

  due(iso: string) {
    return relativeDue(iso).replace('Due', 'Renews');
  }

  async confirm() {
    try {
      await this.svc.updatePolicy(this.id(), { status: 'confirmed' });
      await this.toast.show('Policy confirmed', 'success');
    } catch (e) {
      await this.toast.error(e);
    }
  }

  async remove() {
    try {
      await this.svc.removePolicy(this.id());
      await this.toast.show('Policy deleted', 'success');
      await this.nav.navigateBack('/finance/policies');
    } catch (e) {
      await this.toast.error(e);
    }
  }
}
