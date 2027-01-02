import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { normalizePhone } from '../../core/auth/identifier';
import { ToastService } from '../../core/ui/toast.service';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { ErrorStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { CustomersService, PortalSettings } from './customers.service';

const HOURS = Array.from({ length: 15 }, (_, i) => i + 7);

/** Owner only: what receipts show about the owner, and when reminders go out. */
@Component({
  selector: 'nx-customer-settings',
  imports: [IonContent, IonIcon, BackHeaderComponent, ErrorStateComponent, SkeletonListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nx-blue' },
  template: `
    <ion-content>
      <nx-back-header title="Receipts & reminders" fallback="/customers" />
      <main class="nx-page">
        @if (loadError(); as e) { <nx-error-state [message]="e"><button class="nx-btn sm" type="button" (click)="load()">Retry</button></nx-error-state> }
        @else if (s(); as v) {
          <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
            <section class="nx-card col">
              <h2>On receipts and statements</h2>
              <div class="nx-field"><label for="cs-name">Your name or business</label><input id="cs-name" maxlength="80" [value]="v.display_name" (input)="set({ display_name: $any($event.target).value })" /></div>
              <div class="nx-field"><label for="cs-phone">Phone for customers</label><input id="cs-phone" type="tel" maxlength="20" [value]="v.phone" (input)="set({ phone: $any($event.target).value })" /></div>
              <div class="nx-field"><label for="cs-addr">Address (optional)</label><textarea id="cs-addr" rows="2" maxlength="300" [value]="v.address" (input)="set({ address: $any($event.target).value })"></textarea></div>
              <div class="nx-field"><label for="cs-sign">Name under the signature line (optional)</label><input id="cs-sign" maxlength="80" [value]="v.signature_name" (input)="set({ signature_name: $any($event.target).value })" /></div>
              <label class="rn-check"><input type="checkbox" [checked]="v.show_payment_notes" (change)="set({ show_payment_notes: $any($event.target).checked })" /> Show my payment notes to customers</label>
            </section>
            <section class="nx-card col">
              <h2>Reminders</h2>
              <label class="rn-check"><input type="checkbox" [checked]="v.reminders_on" (change)="set({ reminders_on: $any($event.target).checked })" /> Remind customers about rent, loans and chits</label>
              @if (v.reminders_on) {
                <fieldset class="rn-group"><legend>Before the due date</legend>
                  <div class="rn-chips wrap">@for (d of days; track d) { <button type="button" [class.on]="v.days_before.includes(d)" [attr.aria-pressed]="v.days_before.includes(d)" (click)="toggle(d)">{{ d }} day{{ d === 1 ? '' : 's' }}</button> }</div></fieldset>
                <label class="rn-check"><input type="checkbox" [checked]="v.on_due_day" (change)="set({ on_due_day: $any($event.target).checked })" /> On the due date</label>
                <div class="nx-grid-2">
                  <div class="nx-field"><label for="cs-late">When overdue</label><select id="cs-late" (change)="set({ overdue_every: +$any($event.target).value })">
                    @for (o of late; track o.n) { <option [value]="o.n" [selected]="o.n === v.overdue_every">{{ o.label }}</option> }</select></div>
                  <div class="nx-field"><label for="cs-hour">Not before</label><select id="cs-hour" (change)="set({ send_hour: +$any($event.target).value })">
                    @for (h of hours; track h) { <option [value]="h" [selected]="h === v.send_hour">{{ h > 12 ? h - 12 : h }}:00 {{ h >= 12 ? 'pm' : 'am' }}</option> }</select></div>
                </div>
              }
              <p class="rn-note"><ion-icon name="information-circle-outline"></ion-icon><span>Reminders go to the Nexora app and as phone notifications. SMS and WhatsApp reminders need a paid provider and are not set up.</span></p>
            </section>
            @if (error(); as e) { <div class="nx-banner err" role="alert"><ion-icon name="alert-circle-outline"></ion-icon><span>{{ e }}</span></div> }
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
          </form>
        } @else { <nx-skeleton-list /> }
      </main>
    </ion-content>
  `,
  styles: `
    .col { display: flex; flex-direction: column; gap: 14px; }
    h2 { font: 600 16px var(--nx-font-display); margin: 0; }
    textarea { resize: vertical; }
  `,
})
export class CustomerSettingsPage {
  private readonly svc = inject(CustomersService);
  private readonly toast = inject(ToastService);
  readonly s = signal<PortalSettings | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly days = [1, 2, 3, 5, 7];
  readonly late = [{ n: 0, label: 'No reminder' }, { n: 1, label: 'Every day' }, { n: 3, label: 'Every 3 days' }, { n: 7, label: 'Every week' }];
  readonly hours = HOURS;

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loadError.set(null);
    await this.svc.settings().then((v) => this.s.set(v), (e) => this.loadError.set(e instanceof Error ? e.message : 'Could not load the settings.'));
  }

  set(patch: Partial<PortalSettings>): void {
    this.s.update((v) => (v ? { ...v, ...patch } : v));
  }

  toggle(d: number): void {
    const now = this.s()?.days_before ?? [];
    this.set({ days_before: now.includes(d) ? now.filter((x) => x !== d) : [...now, d].sort((a, b) => a - b) });
  }

  async save(): Promise<void> {
    const v = this.s();
    if (!v || this.busy()) return;
    const phone = v.phone.trim() ? normalizePhone(v.phone) : '';
    if (!v.display_name.trim()) return this.error.set('Enter your name. It appears on every receipt.');
    if (phone === null) return this.error.set('Enter a valid phone number, or leave it empty.');
    this.error.set(null);
    this.busy.set(true);
    try {
      await this.svc.saveSettings({ ...v, phone });
      this.set({ phone });
      await this.toast.show('Saved', 'success');
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not save. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
