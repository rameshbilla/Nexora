import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../core/ui/toast.service';
import { ageLabel, DOSAGE_FORMS, isOtc, missingInfo, rxState, SOURCE_TYPES, warningsFor } from '../../shared/domain/medicines';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { LongDatePipe } from '../../shared/ui/pipes';
import { MedicineService } from './medicine.service';
import { MedicineDisclaimerComponent } from './medicine-ui';

/** Everything saved about one medicine, warnings first. Missing facts are shown as "Not recorded". */
@Component({
  selector: 'nx-medicine-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, LongDatePipe, MedicineDisclaimerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="m()?.medicine_name ?? 'Medicine'" fallback="/medicines">
        @if (m()) { <a class="nx-icon-btn" [routerLink]="['/medicines', id(), 'edit']" aria-label="Edit medicine"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (m(); as x) {
          @if (x.archived_at) { <div class="nx-banner info"><ion-icon name="archive-outline"></ion-icon><span style="flex:1">Archived: hidden from lists, reminders and the assistant.</span><button class="nx-btn sm" type="button" (click)="archive(false)" [disabled]="busy()">Restore</button></div> }

          <a class="md-warn" [class.info]="ver()!.state === 'verified'" [routerLink]="['/medicines', x.id, 'sources']" style="color: inherit; text-decoration: none">
            <ion-icon [name]="ver()!.state === 'verified' ? 'shield-checkmark-outline' : 'shield-outline'" aria-hidden="true"></ion-icon>
            <span><b>{{ ver()!.label }}</b>
              @if (ver()!.source; as s) { {{ s.source_name }} · {{ s.verified_date | longDate }} · by {{ s.reviewer }} } @else { Nobody has checked this against an official source. Tap to add one. }</span>
          </a>
          @for (w of warnings(); track w.label) {
            <div class="md-warn" [class.bad]="w.tone === 'bad'" [class.info]="w.tone === 'info'" role="note"><ion-icon [name]="w.tone === 'info' ? 'information-circle-outline' : 'warning-outline'" aria-hidden="true"></ion-icon><span><b>{{ w.label }}</b>{{ w.text }}</span></div>
          }
          @if (missing().length) { <p class="md-note"><ion-icon name="help-circle-outline"></ion-icon><span>Not recorded: {{ missing().join(', ') }}. Missing information does not mean there is no risk.</span></p> }
          @if (photo(); as p) { <img class="md-photo" [src]="p" [alt]="x.medicine_name + ' photo'" /> }

          <section class="nx-card md-fact"><h2><ion-icon name="information-circle-outline"></ion-icon>Basic information</h2>
            <dl class="nx-kv" style="margin: 0">
              @for (r of basics(); track r[0]) { <dt>{{ r[0] }}</dt><dd [class.none]="!r[1]">{{ r[1] || 'Not recorded' }}</dd> }
            </dl></section>
          @for (c of cards(); track c.title) {
            <section class="nx-card md-fact"><h2><ion-icon [name]="c.icon"></ion-icon>{{ c.title }}</h2>
              @for (t of c.text; track $index) { <p>{{ t }}</p> } @empty { <p class="none">Not recorded</p> }</section>
          }

          <section class="nx-card md-fact"><h2><ion-icon name="alarm-outline"></ion-icon>Expiry information</h2>
            @if (packs().length) {
              <div class="nx-list">@for (p of packs(); track p.stock.id) {
                <div>
                  <p><b>{{ p.stock.expiry_date ? (p.stock.expiry_date | longDate) : 'No expiry date' }}</b> · {{ p.stock.quantity }} {{ p.stock.unit }} @if (p.person) { · for {{ p.person.display_name }} }</p>
                  @if (p.status === 'expired') { <p class="nx-due">Expired. Do not use it.</p> } @else if (p.status === 'expiring') { <p style="color: var(--nx-warning)">Expiring soon</p> }
                  @if (p.conflict) { <p class="nx-due">{{ p.conflict }}</p> }
                  @if (p.stock.batch_number || p.stock.storage_location) { <p class="nx-muted">{{ p.stock.batch_number ? 'Batch ' + p.stock.batch_number : '' }} {{ p.stock.storage_location }}</p> }
                  <div class="md-row-acts"><a class="nx-btn sm outline" [routerLink]="['/medicines/cabinet', p.stock.id]">Edit pack</a></div>
                </div> }</div>
            } @else { <p class="none">Not in your cabinet</p> }
            <div class="md-row-acts"><a class="nx-btn sm" routerLink="/medicines/cabinet/new" [queryParams]="{ medicine: x.id }"><ion-icon name="add"></ion-icon> Add to cabinet</a></div>
          </section>

          <section class="nx-card md-fact"><h2><ion-icon name="shield-checkmark-outline"></ion-icon>Source and verification</h2>
            @for (s of svc.sourcesOf(x.id); track s.id) {
              <p><b>{{ s.source_name }}</b> · {{ types[s.source_type].label }}<br /><span class="nx-muted">{{ s.verification_status === 'verified' ? 'Checked ' : 'Not checked' }}{{ s.verified_date ? (s.verified_date | longDate) : '' }}{{ s.version ? ' · version ' + s.version : '' }}</span></p>
            } @empty { <p class="none">No source. Everything here was entered by you.</p> }
            <div class="md-row-acts"><a class="nx-btn sm outline" [routerLink]="['/medicines', x.id, 'sources']">Manage sources</a></div></section>

          @if (x.personal_notes) { <section class="nx-card md-fact"><h2><ion-icon name="create-outline"></ion-icon>Personal notes</h2><p>{{ x.personal_notes }}</p></section> }

          <nx-med-disclaimer />
          @if (!x.archived_at) { <button class="nx-btn outline" type="button" (click)="archive(true)" [disabled]="busy()"><ion-icon name="archive-outline"></ion-icon> Archive</button> }
          @if (asking()) {
            <div class="nx-card"><p style="margin: 0 0 12px; font-size: 14px">Delete {{ x.medicine_name }} with its {{ packs().length }} cabinet pack(s), sources, reminders and photo? This cannot be undone.</p>
              <div class="nx-grid-2"><button class="nx-btn outline" type="button" (click)="asking.set(false)">Keep</button><button class="nx-btn danger" style="height: 44px" type="button" (click)="remove()" [disabled]="busy()">{{ busy() ? 'Deleting…' : 'Delete' }}</button></div></div>
          } @else { <button class="nx-btn danger" type="button" (click)="asking.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete medicine</button> }
        } @else if (!svc.loading()) {
          <nx-empty-state icon="medkit-outline" title="Medicine not found" text="It may have been deleted."><a class="nx-btn sm" routerLink="/medicines">Medicine Manager</a></nx-empty-state>
        }
      </main>
    </ion-content>
  `,
})
export class MedicineDetailPage {
  readonly svc = inject(MedicineService);
  private readonly nav = inject(NavController);
  private readonly toast = inject(ToastService);
  readonly id = input.required<string>();
  readonly types = SOURCE_TYPES;
  readonly m = computed(() => this.svc.medicine(this.id()));
  readonly ver = computed(() => (this.m() ? this.svc.verification(this.m()!) : null));
  readonly packs = computed(() => this.svc.stockOf(this.id()));
  readonly missing = computed(() => (this.m() ? missingInfo(this.m()!) : []));
  readonly asking = signal(false);
  readonly busy = signal(false);
  readonly photo = signal<string | null>(null);

  // The long warnings (contraindications, interactions…) have their own cards below; on top they stay short.
  readonly warnings = computed(() => {
    const own = new Set(['Allergy warning', 'Interactions', 'Pregnancy']);
    return this.m() ? warningsFor(this.m()!).filter((w) => !own.has(w.label)) : [];
  });
  readonly basics = computed<[string, string][]>(() => {
    const x = this.m()!;
    return [
      ['Generic name', x.generic_name], ['Brand', x.brand_name], ['Manufacturer', x.manufacturer], ['Category', this.svc.categoryName(x.category_id)],
      ['Strength', x.strength], ['Form', DOSAGE_FORMS.find(([k]) => k === x.dosage_form)?.[1] ?? ''],
    ];
  });
  readonly cards = computed(() => {
    const x = this.m()!;
    const list = (...t: string[]) => t.map((s) => s.trim()).filter(Boolean);
    const rx = rxState(x);
    const rxText = rx === 'required' ? 'A prescription is required.' : rx === 'not_required' ? 'Recorded as not needing a prescription.' : '';
    return [
      { title: 'Medicine uses', icon: 'clipboard-outline', text: list(x.uses) },
      { title: 'Active ingredients', icon: 'flask-outline', text: list(x.active_ingredients) },
      { title: 'Age restrictions', icon: 'people-outline', text: list(x.min_age || x.max_age !== null ? (ageLabel(x) ?? '') : '', x.age_restrictions) },
      { title: 'Side effects', icon: 'pulse-outline', text: list(x.side_effects) },
      { title: 'Contraindications', icon: 'ban-outline', text: list(x.contraindications) },
      { title: 'Allergies and warnings', icon: 'warning-outline', text: list(x.allergy_warnings) },
      { title: 'Drug interactions', icon: 'swap-horizontal-outline', text: list(x.drug_interactions) },
      { title: 'Pregnancy and breastfeeding', icon: 'heart-outline', text: list(x.pregnancy_warnings) },
      { title: 'Prescription information', icon: 'document-text-outline', text: list(rxText, x.drug_schedule ? `Schedule ${x.drug_schedule} (India)` : '', isOtc(x) ? 'Sold over the counter (OTC). That is not proof that it is safe for you.' : '') },
      { title: 'Storage instructions', icon: 'snow-outline', text: list(x.storage_instructions) },
    ];
  });

  constructor() {
    void this.svc.load();
    effect((onCleanup) => {
      const doc = this.m() ? this.svc.photoDoc(this.m()!) : null;
      let live = true;
      onCleanup(() => (live = false));
      if (!doc) this.photo.set(null);
      else void this.svc.photoUrl(doc).then((u) => live && this.photo.set(u), () => undefined);
    });
  }

  async archive(on: boolean): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.setArchived(this.id(), on);
      void this.toast.show(on ? 'Archived' : 'Restored', 'success');
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.delete(this.id());
      void this.toast.show('Medicine deleted', 'success');
      void this.nav.navigateBack('/medicines');
    } catch (e) {
      void this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
