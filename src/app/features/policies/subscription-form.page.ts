import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonContent, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { addDays, toIsoDate } from '../../shared/domain/dates';
import { parseRupees } from '../../shared/domain/money';
import { SubscriptionCycle } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { errorText, rupeeAmount } from '../../shared/validators/validators';
import { PoliciesService } from './policies.service';

@Component({
  selector: 'nx-subscription-form',
  imports: [IonContent, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Add subscription" fallback="/finance/policies" />
      <main class="nx-page">
        <form class="nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-field"><label for="sf-svc">Service</label><input id="sf-svc" formControlName="service" placeholder="Netflix, Spotify…" />
            @if (e('service', 'Service'); as m) { <span class="err">{{ m }}</span> }</div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="sf-amt">Amount (₹)</label><input id="sf-amt" formControlName="amount" inputmode="decimal" />
              @if (e('amount', 'Amount'); as m) { <span class="err">{{ m }}</span> }</div>
            <div class="nx-field"><label for="sf-cyc">Billed</label>
              <select id="sf-cyc" formControlName="cycle"><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option><option value="weekly">Weekly</option></select></div>
          </div>
          <div class="nx-field"><label for="sf-next">Next renewal</label><input id="sf-next" type="date" formControlName="next_renewal" /></div>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save subscription' }}</button>
        </form>
      </main>
    </ion-content>
  `,
})
export class SubscriptionFormPage {
  private readonly svc = inject(PoliciesService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly busy = signal(false);
  readonly form = inject(NonNullableFormBuilder).group({
    service: ['', [Validators.required, Validators.maxLength(60)]],
    amount: ['', [Validators.required, rupeeAmount]],
    cycle: ['monthly' as SubscriptionCycle],
    next_renewal: [toIsoDate(addDays(new Date(), 30)), Validators.required],
  });

  e(name: 'service' | 'amount', label: string) {
    return errorText(this.form.controls[name], label);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    this.busy.set(true);
    try {
      await this.svc.addSubscription({ service: v.service.trim(), amount: parseRupees(v.amount)!, cycle: v.cycle, next_renewal: v.next_renewal, active: true, status: 'confirmed' });
      await this.toast.show('Subscription saved', 'success');
      await this.nav.navigateBack('/finance/policies');
    } catch (err) {
      await this.toast.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
