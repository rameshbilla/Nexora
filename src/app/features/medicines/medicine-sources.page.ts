import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { todayIso } from '../../shared/domain/day-math';
import { SOURCE_TYPES } from '../../shared/domain/medicines';
import { MedicineSource, MedicineSourceType } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { LongDatePipe } from '../../shared/ui/pipes';
import { MedicineService } from './medicine.service';

/** Where one medicine's information came from, and when the user checked it. */
@Component({
  selector: 'nx-medicine-sources',
  imports: [IonContent, IonIcon, BackHeaderComponent, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Sources" [fallback]="'/medicines/' + id()" />
      <main class="nx-page">
        @if (m(); as x) {
          <div class="md-warn" [class.info]="svc.verification(x).state === 'verified'"><ion-icon name="shield-checkmark-outline"></ion-icon><span><b>{{ x.medicine_name }}</b>{{ svc.verification(x).label }}</span></div>
          @for (s of list(); track s.id) {
            <section class="nx-card md-fact"><h2>{{ s.source_name }}</h2>
              <p>{{ types[s.source_type].label }}@if (s.version) { · version {{ s.version }} }</p>
              <p class="nx-muted">{{ s.verification_status === 'verified' ? 'Checked by ' + s.reviewer + ' on ' : 'Not checked' }}{{ s.verified_date ? (s.verified_date | longDate) : '' }}</p>
              <div class="md-row-acts">
                @if (s.source_url) { <button class="nx-btn sm outline" type="button" (click)="open(s)"><ion-icon name="open-outline"></ion-icon> Open</button> }
                <button class="nx-btn sm danger" type="button" (click)="remove(s)" [disabled]="busy()">{{ asking() === s.id ? 'Tap again to remove' : 'Remove' }}</button>
              </div></section>
          }
          <form class="nx-card md-in" (submit)="$event.preventDefault(); save()" novalidate>
            <b>Add a source or a new check</b>
            <div class="nx-field"><label for="ms-type">Type</label><select id="ms-type" (change)="type.set($any($event.target).value)">@for (t of typeKeys; track t) { <option [value]="t" [selected]="type() === t">{{ types[t].label }}</option> }</select><span class="nx-muted" style="font-size: 12px">{{ types[type()].hint }}</span></div>
            <div class="nx-field"><label for="ms-name">Source name *</label><input id="ms-name" maxlength="160" [value]="name()" (input)="name.set($any($event.target).value)" placeholder="e.g. Leaflet in the pack" /></div>
            <div class="nx-field"><label for="ms-url">Web address</label><input id="ms-url" type="url" maxlength="1000" [value]="url()" (input)="url.set($any($event.target).value)" placeholder="https://" /></div>
            <div class="nx-field"><label for="ms-ver">Version or date of the document</label><input id="ms-ver" maxlength="40" [value]="version()" (input)="version.set($any($event.target).value)" /></div>
            @if (types[type()].trusted) {
              <label class="md-check"><input type="checkbox" [checked]="checked()" (change)="checked.set($any($event.target).checked)" /> <span>I compared every saved detail with this source and they match</span></label>
              @if (checked()) {
                <div class="nx-grid-2"><div class="nx-field"><label for="ms-by">Checked by *</label><input id="ms-by" maxlength="120" [value]="reviewer()" (input)="reviewer.set($any($event.target).value)" /></div>
                  <div class="nx-field"><label for="ms-on">Checked on *</label><input id="ms-on" type="date" [max]="today" [value]="date()" (input)="date.set($any($event.target).value)" /></div></div>
              }
            }
            @if (error(); as e) { <p class="md-err" role="alert">{{ e }}</p> }
            <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save source' }}</button>
          </form>
        }
      </main>
    </ion-content>
  `,
})
export class MedicineSourcesPage {
  readonly svc = inject(MedicineService);
  private readonly toast = inject(ToastService);
  readonly id = input.required<string>();
  readonly types = SOURCE_TYPES;
  readonly typeKeys = Object.keys(SOURCE_TYPES) as MedicineSourceType[];
  readonly today = todayIso();
  readonly m = computed(() => this.svc.medicine(this.id()));
  readonly list = computed(() => this.svc.sourcesOf(this.id()));
  readonly type = signal<MedicineSourceType>('label');
  readonly name = signal('');
  readonly url = signal('');
  readonly version = signal('');
  readonly checked = signal(false);
  readonly reviewer = signal('');
  readonly date = signal(todayIso());
  readonly asking = signal<string | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  ionViewWillEnter(): void {
    void this.svc.load();
  }

  open(s: MedicineSource): void {
    if (/^https?:\/\//i.test(s.source_url)) window.open(s.source_url, '_blank', 'noopener,noreferrer');
  }

  async save(): Promise<void> {
    const url = this.url().trim();
    const ok = this.checked() && SOURCE_TYPES[this.type()].trusted;
    if (!this.name().trim()) return this.error.set('Enter the source name.');
    if (url && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(url)) return this.error.set('The web address must start with https://');
    if (ok && !this.reviewer().trim()) return this.error.set('Enter who checked it.');
    if (ok && (!this.date() || this.date() > this.today)) return this.error.set('Pick the date it was checked (today or earlier).');
    this.error.set(null);
    this.busy.set(true);
    try {
      await this.svc.addSource({ medicine_id: this.id(), source_type: this.type(), source_name: this.name().trim(), source_url: url, verification_status: ok ? 'verified' : 'unverified', verified_date: ok ? this.date() : null, reviewer: ok ? this.reviewer().trim() : '', version: this.version().trim() });
      this.name.set('');
      this.url.set('');
      this.version.set('');
      this.checked.set(false);
      void this.toast.show(ok ? 'Marked as checked against this source' : 'Source saved', 'success');
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(s: MedicineSource): Promise<void> {
    if (this.asking() !== s.id) return this.asking.set(s.id);
    this.busy.set(true);
    try {
      await this.svc.deleteSource(s);
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.asking.set(null);
      this.busy.set(false);
    }
  }
}
