import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { longDate } from '../../shared/domain/dates';
import { ageConflict, DEFAULT_LEADS, REMINDER_LEADS } from '../../shared/domain/medicines';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { MedicineService } from './medicine.service';

/** Add or edit a pack in the cabinet, with its expiry reminders. */
@Component({
  selector: 'nx-medicine-stock-form',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="stockId() ? 'Edit pack' : 'Add to cabinet'" fallback="/medicines/cabinet" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          <div class="nx-field"><label for="sf-med">Medicine *</label>
            <select id="sf-med" (change)="med.set($any($event.target).value)" [disabled]="!!stockId()"><option value="" [selected]="!med()">Choose a saved medicine</option>@for (m of svc.medicines(); track m.id) { <option [value]="m.id" [selected]="med() === m.id">{{ m.medicine_name }}</option> }</select></div>
          @if (!stockId()) { <a class="nx-btn sm ghost" routerLink="/medicines/new"><ion-icon name="add"></ion-icon> Add a new medicine</a> }
          <div class="nx-grid-2">
            <div class="nx-field"><label for="sf-qty">Available quantity</label><input id="sf-qty" type="number" min="0" step="any" inputmode="decimal" [value]="qty()" (input)="qty.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="sf-unit">Unit</label><input id="sf-unit" maxlength="20" [value]="unit()" (input)="unit.set($any($event.target).value)" placeholder="tablets, ml, strips" /></div>
            <div class="nx-field"><label for="sf-exp">Expiry date</label><input id="sf-exp" type="date" [value]="expiry()" (input)="expiry.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="sf-buy">Purchase date</label><input id="sf-buy" type="date" [value]="bought()" (input)="bought.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="sf-batch">Batch number</label><input id="sf-batch" maxlength="60" [value]="batch()" (input)="batch.set($any($event.target).value)" /></div>
            <div class="nx-field"><label for="sf-loc">Location</label><input id="sf-loc" maxlength="120" [value]="place()" (input)="place.set($any($event.target).value)" placeholder="Kitchen shelf" /></div>
          </div>
          <div class="nx-field"><label for="sf-who">Family member</label><select id="sf-who" (change)="who.set($any($event.target).value)"><option value="" [selected]="!who()">Everyone</option>@for (p of svc.persons(); track p.id) { <option [value]="p.id" [selected]="who() === p.id">{{ p.display_name }}</option> }</select></div>
          <p class="md-note"><ion-icon name="people-outline"></ion-icon><span>Family members come from your Personal Vault. <a routerLink="/vault/people">Manage people</a></span></p>
          @if (conflict(); as c) { <div class="md-warn bad" role="alert"><ion-icon name="warning-outline"></ion-icon><span><b>Age restriction</b>{{ c }} Ask a doctor first.</span></div> }

          <section class="nx-card md-in">
            <label class="md-check"><input type="checkbox" [checked]="remind()" (change)="remind.set($any($event.target).checked)" /> <span><b>Remind me before it expires</b></span></label>
            @if (remind()) {
              <div class="md-chips wrap" role="group" aria-label="Days before the expiry date">@for (d of leads; track d) { <button type="button" [class.on]="days().includes(d)" [attr.aria-pressed]="days().includes(d)" (click)="toggle(d)">{{ d === 0 ? 'On the day' : d === 1 ? '1 day' : d + ' days' }}</button> }</div>
              @if (!expiry()) { <p class="md-note"><ion-icon name="alarm-outline"></ion-icon><span>Add the expiry date to get reminders.</span></p> }
            }
            <div class="nx-field"><label for="sf-refill">Remind me to check the stock on (optional)</label><input id="sf-refill" type="date" [min]="svc.today()" [value]="refill()" (input)="refill.set($any($event.target).value)" /></div>
            <p class="md-note"><ion-icon name="lock-closed-outline"></ion-icon><span>Notifications come at 9 in the morning and never show the medicine's name.</span></p>
          </section>
          <div class="nx-field"><label for="sf-notes">Personal notes</label><textarea id="sf-notes" rows="2" maxlength="1000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea></div>
          @if (error(); as e) { <p class="md-err" role="alert">{{ e }}</p> }
          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
          @if (stockId()) {
            @if (asking()) {
              <div class="nx-grid-2"><button class="nx-btn outline" type="button" (click)="asking.set(false)">Keep</button><button class="nx-btn danger" style="height: 44px" type="button" (click)="remove()" [disabled]="busy()">Remove pack</button></div>
            } @else { <button class="nx-btn danger" type="button" (click)="asking.set(true)"><ion-icon name="trash-outline"></ion-icon> Remove from cabinet</button> }
          }
        </form>
      </main>
    </ion-content>
  `,
})
export class StockFormPage {
  readonly svc = inject(MedicineService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);
  readonly stockId = input<string>();
  /** ?medicine=<id> when opened from a medicine. */
  readonly medicine = input<string>();
  readonly leads = REMINDER_LEADS;
  readonly med = signal('');
  readonly qty = signal('1');
  readonly unit = signal('');
  readonly expiry = signal('');
  readonly bought = signal('');
  readonly batch = signal('');
  readonly place = signal('');
  readonly who = signal('');
  readonly remind = signal(true);
  readonly days = signal<number[]>([...DEFAULT_LEADS]);
  readonly refill = signal('');
  readonly notes = signal('');
  readonly asking = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  private filled = false;

  readonly conflict = computed(() => {
    const m = this.svc.medicine(this.med());
    return m ? ageConflict(m, this.svc.persons().find((p) => p.id === this.who()), this.svc.today()) : null;
  });

  constructor() {
    void this.svc.load();
    effect(() => {
      if (this.filled) return;
      if (!this.stockId()) {
        if (this.medicine()) this.med.set(this.medicine()!);
        this.filled = true;
        return;
      }
      const s = this.svc.stock().find((x) => x.stock.id === this.stockId())?.stock;
      if (!s) return;
      this.filled = true;
      this.med.set(s.medicine_id);
      this.qty.set(String(s.quantity));
      this.unit.set(s.unit);
      this.expiry.set(s.expiry_date ?? '');
      this.bought.set(s.purchase_date ?? '');
      this.batch.set(s.batch_number);
      this.place.set(s.storage_location);
      this.who.set(s.family_member_id ?? '');
      this.remind.set(s.reminders_on);
      this.days.set([...s.reminder_days]);
      this.refill.set(this.svc.refillDate(s.id) ?? '');
      this.notes.set(s.personal_notes);
    });
  }

  toggle(d: number): void {
    this.days.update((l) => (l.includes(d) ? l.filter((x) => x !== d) : l.length < 6 ? [...l, d].sort((a, b) => b - a) : l));
  }

  async save(): Promise<void> {
    const qty = Number(this.qty());
    if (!this.med()) return this.error.set('Choose a medicine.');
    if (this.qty().trim() === '' || !Number.isFinite(qty) || qty < 0) return this.error.set('Enter a valid quantity.');
    if (this.expiry() && this.bought() && this.expiry() < this.bought()) return this.error.set(`It expired (${longDate(this.expiry())}) before the purchase date. Check both dates.`);
    this.error.set(null);
    this.busy.set(true);
    try {
      const { remindersOk } = await this.svc.saveStock(
        this.stockId() ?? null,
        { medicine_id: this.med(), quantity: qty, unit: this.unit().trim(), purchase_date: this.bought() || null, expiry_date: this.expiry() || null, batch_number: this.batch().trim(), storage_location: this.place().trim(), family_member_id: this.who() || null, personal_notes: this.notes().trim(), reminders_on: this.remind(), reminder_days: this.days() },
        this.refill() || null,
      );
      void this.toast.show(remindersOk ? 'Saved' : 'Saved, but the reminders could not be set. Open the pack and save again.', remindersOk ? 'success' : 'error');
      void this.nav.navigateBack('/medicines/cabinet');
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.deleteStock(this.stockId()!);
      void this.toast.show('Removed from cabinet', 'success');
      void this.nav.navigateBack('/medicines/cabinet');
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
