import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { currencyDecimals, parseAmount } from '../../../shared/domain/trip/money';
import { TripStatus } from '../../../shared/models/trips';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { TripStore } from '../state/trip.store';
import { TripsService } from '../state/trips.service';
import { toInput } from '../ui/format';

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'THB', 'MYR', 'JPY', 'AUD', 'CAD', 'LKR', 'NPR', 'IDR', 'VND', 'CHF'];

const dateOrder = (g: AbstractControl): ValidationErrors | null => {
  const s = g.get('start_date')?.value as string;
  const e = g.get('end_date')?.value as string;
  return s && e && e < s ? { order: true } : null;
};

@Component({
  selector: 'nx-trip-form',
  imports: [IonContent, IonIcon, ReactiveFormsModule, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="editing() ? 'Edit trip' : 'Create trip'" [fallback]="editing() ? '/trips/' + id() : '/trips'" />
      <main class="nx-page">
        <form class="nx-card nx-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="nx-field">
            <label for="tf-name">Trip name</label>
            <input id="tf-name" formControlName="name" placeholder="Goa Trip 2026" maxlength="80" />
            @if (err('name')) { <span class="err">Enter a trip name.</span> }
          </div>
          <div class="nx-field"><label for="tf-dest">Destination</label><input id="tf-dest" formControlName="destination" placeholder="Goa, India" maxlength="120" /></div>
          <div class="nx-field"><label for="tf-desc">Description (optional)</label><textarea id="tf-desc" formControlName="description" rows="2" maxlength="1000" placeholder="Long weekend with college friends"></textarea></div>
          <div class="nx-grid-2">
            <div class="nx-field"><label for="tf-start">Start date</label><input id="tf-start" type="date" formControlName="start_date" />
              @if (err('start_date')) { <span class="err">Choose a start date.</span> }</div>
            <div class="nx-field"><label for="tf-end">End date</label><input id="tf-end" type="date" formControlName="end_date" />
              @if (form.hasError('order')) { <span class="err">End date is before the start date.</span> }</div>
          </div>
          <div class="nx-grid-2">
            <div class="nx-field">
              <label for="tf-cur">Trip currency</label>
              <select id="tf-cur" formControlName="base_currency" [attr.aria-describedby]="hasExpenses() ? 'tf-cur-note' : null">
                @for (c of currencies; track c) { <option [value]="c">{{ c }}</option> }
              </select>
            </div>
            <div class="nx-field">
              <label for="tf-budget">Budget (optional)</label>
              <input id="tf-budget" formControlName="budget" inputmode="decimal" placeholder="20,000" />
              @if (form.controls.budget.value && budget() === null) { <span class="err">Enter a valid amount.</span> }
            </div>
          </div>
          @if (hasExpenses()) { <p id="tf-cur-note" class="nx-muted small">The trip currency can't change once expenses exist: their converted amounts were recorded at fixed rates.</p> }
          @if (editing()) {
            <div class="nx-field">
              <label for="tf-status">Status</label>
              <select id="tf-status" formControlName="status">
                <option value="upcoming">Upcoming</option><option value="ongoing">Ongoing</option><option value="completed">Completed</option>
              </select>
            </div>
          }
          <label class="cover" for="tf-cover">
            <ion-icon name="image-outline"></ion-icon>
            <span><b>{{ cover() ? cover()!.name : 'Cover photo (optional)' }}</b><span class="nx-muted">JPG, PNG or WebP, up to 10 MB</span></span>
            <input id="tf-cover" type="file" accept="image/jpeg,image/png,image/webp" hidden (change)="pick($event)" />
          </label>
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : editing() ? 'Save changes' : 'Create trip' }}</button>
          @if (!editing()) { <p class="nx-muted small center">You'll be the trip admin. Add people on the next screen.</p> }
        </form>
      </main>
    </ion-content>
  `,
  styles: `
    textarea { resize: vertical; }
    .small { font-size: 12px; margin: 0; }
    .center { text-align: center; }
    .cover { display: flex; gap: 12px; align-items: center; padding: 12px; border: 1.5px dashed color-mix(in srgb, var(--nx-primary) 40%, transparent); border-radius: 14px; cursor: pointer; }
    .cover ion-icon { font-size: 26px; color: var(--nx-primary); }
    .cover span { display: flex; flex-direction: column; font-size: 13.5px; min-width: 0; }
    .cover .nx-muted { font-size: 12px; }
  `,
})
export class TripFormPage implements OnInit {
  private readonly trips = inject(TripsService);
  private readonly store = inject(TripStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  /** Present when editing (`/trips/:id/edit`). */
  readonly id = input<string>();
  readonly editing = computed(() => !!this.id());
  readonly currencies = CURRENCIES;
  readonly busy = signal(false);
  readonly cover = signal<File | null>(null);
  readonly hasExpenses = computed(() => this.editing() && this.store.expenses().length > 0);
  readonly form = inject(NonNullableFormBuilder).group(
    {
      name: ['', [Validators.required, Validators.maxLength(80)]],
      destination: [''],
      description: [''],
      start_date: [new Date().toISOString().slice(0, 10), Validators.required],
      end_date: [new Date().toISOString().slice(0, 10), Validators.required],
      base_currency: ['INR'],
      budget: [''],
      status: ['upcoming' as TripStatus],
    },
    { validators: dateOrder },
  );

  async ngOnInit(): Promise<void> {
    const id = this.id();
    if (!id) return;
    await this.store.open(id);
    const t = this.store.trip();
    if (!t) return;
    this.form.patchValue({
      name: t.name,
      destination: t.destination,
      description: t.description,
      start_date: t.start_date,
      end_date: t.end_date,
      base_currency: t.base_currency,
      budget: toInput(t.budget, currencyDecimals(t.base_currency)),
      status: t.status === 'archived' ? 'completed' : t.status,
    });
    if (this.hasExpenses()) this.form.controls.base_currency.disable();
  }

  err(name: 'name' | 'start_date') {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

  budget() {
    const v = this.form.controls.budget.value.trim();
    return v ? parseAmount(v, this.form.getRawValue().base_currency) : null;
  }

  pick(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    if (f && f.size > 10 * 1024 * 1024) {
      void this.toast.show('Cover photo must be 10 MB or smaller.', 'error');
      return;
    }
    this.cover.set(f);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    if (v.budget.trim() && this.budget() === null) return;
    this.busy.set(true);
    try {
      const row = {
        name: v.name.trim(),
        destination: v.destination.trim(),
        description: v.description.trim(),
        start_date: v.start_date,
        end_date: v.end_date,
        base_currency: v.base_currency,
        budget: this.budget(),
      };
      if (this.editing()) {
        let coverPath: string | undefined;
        if (this.cover()) coverPath = (await this.store.uploadProof(this.cover()!)).path;
        await this.store.updateTrip({ ...row, status: v.status, ...(coverPath ? { cover_path: coverPath } : {}) });
        await this.toast.show('Trip updated', 'success');
        await this.router.navigate(['/trips', this.id()], { replaceUrl: true });
      } else {
        const start = new Date(`${v.start_date}T00:00:00`);
        const status: TripStatus = start > new Date() ? 'upcoming' : 'ongoing';
        const t = await this.trips.create({ ...row, status });
        if (this.cover()) {
          await this.store.open(t.id);
          const { path } = await this.store.uploadProof(this.cover()!);
          await this.store.updateTrip({ cover_path: path }).catch(() => undefined);
        }
        await this.toast.show('Trip created', 'success');
        await this.router.navigate(['/trips', t.id, 'members', 'add'], { replaceUrl: true });
      }
    } catch (e) {
      await this.toast.error(e, 'Could not save the trip.');
    } finally {
      this.busy.set(false);
    }
  }
}
