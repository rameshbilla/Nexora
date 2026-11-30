import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { currencyDecimals, parseAmount } from '../../../shared/domain/trip/money';
import { TRIP_CATEGORIES, TripCategory } from '../../../shared/models/trips';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { TripStore } from '../state/trip.store';
import { TripsService } from '../state/trips.service';
import { tripErrorMessage } from '../ui/errors';
import { dateRange, dateTime, toInput } from '../ui/format';

@Component({
  selector: 'nx-trip-settings',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Trip settings" [fallback]="'/trips/' + id()" />
      <main class="nx-page">
        @if (s.trip(); as t) {
          <section class="nx-card">
            <dl class="nx-kv">
              <dt>Name</dt><dd>{{ t.name }}</dd>
              <dt>Dates</dt><dd>{{ range(t.start_date, t.end_date) }}</dd>
              <dt>Currency</dt><dd>{{ t.base_currency }}</dd>
              <dt>Budget</dt><dd>{{ t.budget ? s.money(t.budget) : 'Not set' }}</dd>
              <dt>Created</dt><dd>{{ when(t.created_at) }}</dd>
              <dt>Your role</dt><dd>{{ roleLabel() }}</dd>
            </dl>
            @if (s.isAdmin() && t.status !== 'archived') { <a class="nx-btn sm outline edit" [routerLink]="['/trips', id(), 'edit']"><ion-icon name="create-outline"></ion-icon> Edit trip details</a> }
          </section>

          <section class="nx-card">
            <h2>Category budgets</h2>
            <p class="nx-muted small">Optional limits per category. Overview and Reports compare them with actual spending.</p>
            <div class="budgets">
              @for (c of categories; track c.value) {
                <div class="brow">
                  <span [class]="'nx-tile ' + c.color"><ion-icon [name]="c.icon"></ion-icon></span>
                  <label [for]="'bg-' + c.value">{{ c.label }}</label>
                  <input [id]="'bg-' + c.value" inputmode="decimal" [value]="budgetText(c.value)" (change)="setBudget(c.value, $any($event.target).value)" placeholder="—" [disabled]="!s.isAdmin() || t.status === 'archived'" />
                </div>
              }
            </div>
          </section>

          <section class="nx-card">
            <h2>Currency conversion</h2>
            <p class="nx-muted small">Expenses in another currency are converted to {{ t.base_currency }} at the rate entered with each expense. The original amount, the rate and when it was set are stored; historical rates never change. Balances always use the converted {{ t.base_currency }} amounts.</p>
          </section>

          @if (s.isAdmin()) {
            <section class="nx-card actions">
              @if (t.status === 'archived') {
                <button class="nx-btn" type="button" (click)="restore()" [disabled]="busy()"><ion-icon name="refresh-outline"></ion-icon> Restore trip</button>
                <p class="nx-muted small">Restoring makes the trip editable again.</p>
              } @else {
                <button class="nx-btn outline" type="button" (click)="archive()" [disabled]="busy()"><ion-icon name="archive-outline"></ion-icon> Archive trip</button>
                <p class="nx-muted small">Archived trips are read-only for everyone: no new expenses or payments. You can restore it any time.</p>
              }
              @if (confirmDelete()) {
                <div class="warnbox" role="alertdialog" aria-label="Confirm delete">
                  <p>Delete “{{ t.name }}” for everyone? Its expenses and payments are kept on the server for the audit trail but nobody can open the trip again. Type the trip name to confirm.</p>
                  <input [value]="typed()" (input)="typed.set($any($event.target).value)" aria-label="Trip name" />
                  <div class="nx-grid-2">
                    <button class="nx-btn danger" type="button" (click)="remove()" [disabled]="busy() || typed().trim() !== t.name">Delete trip</button>
                    <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
                  </div>
                </div>
              } @else {
                <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete trip</button>
              }
            </section>
          }
          @if (s.me(); as me) {
            <a class="nx-btn ghost" [routerLink]="['/trips', id(), 'members', me.id]">Leave this trip</a>
          }
        }
      </main>
    </ion-content>
  `,
  styles: `
    h2 { font: 600 15px var(--nx-font-display); margin: 0 0 6px; }
    .small { font-size: 12px; margin: 0 0 10px; }
    .edit { margin-top: 12px; }
    .budgets { display: flex; flex-direction: column; gap: 8px; }
    .brow { display: grid; grid-template-columns: 32px 1fr 110px; gap: 10px; align-items: center; font-size: 13.5px; }
    .brow .nx-tile { width: 32px; height: 32px; font-size: 16px; }
    .brow input { border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 8px 10px; text-align: right; font: 14px var(--nx-font-body); background: var(--nx-surface); color: var(--nx-ink); width: 100%; box-sizing: border-box; }
    .actions { display: flex; flex-direction: column; gap: 8px; }
    .warnbox { display: flex; flex-direction: column; gap: 10px; }
    .warnbox p { margin: 0; font-size: 13.5px; }
    .warnbox input { border: 1.5px solid var(--nx-line); border-radius: 10px; padding: 10px; font: 14px var(--nx-font-body); }
  `,
})
export class TripSettingsPage implements OnInit {
  readonly s = inject(TripStore);
  private readonly trips = inject(TripsService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  readonly categories = TRIP_CATEGORIES;
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly typed = signal('');
  readonly roleLabel = computed(() => ({ admin: 'Trip admin', member: 'Member', guest: 'Guest' })[this.s.myRole() ?? 'guest'] ?? '—');

  ngOnInit(): void {
    void this.s.open(this.id());
  }

  range(a: string, b: string) {
    return dateRange(a, b);
  }

  when(iso: string) {
    return dateTime(iso);
  }

  budgetText(c: TripCategory) {
    const b = this.s.budgets().find((x) => x.category === c);
    return b ? toInput(b.amount, currencyDecimals(this.s.currency())) : '';
  }

  async setBudget(c: TripCategory, v: string) {
    const amount = v.trim() ? parseAmount(v, this.s.currency()) : null;
    if (v.trim() && amount === null) {
      await this.toast.show('Enter a valid amount.', 'error');
      return;
    }
    try {
      await this.s.saveBudget(c, amount);
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    }
  }

  private async setStatus(status: 'archived' | 'completed', done: string) {
    this.busy.set(true);
    try {
      await this.s.updateTrip({ status });
      await this.toast.show(done, 'success');
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    } finally {
      this.busy.set(false);
    }
  }

  archive() {
    return this.setStatus('archived', 'Trip archived');
  }

  restore() {
    return this.setStatus('completed', 'Trip restored');
  }

  async remove() {
    this.busy.set(true);
    try {
      await this.s.updateTrip({ deleted_at: new Date().toISOString() });
      this.s.reset();
      await this.trips.load();
      await this.toast.show('Trip deleted', 'success');
      await this.router.navigate(['/trips'], { replaceUrl: true });
    } catch (e) {
      await this.toast.show(tripErrorMessage(e), 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
