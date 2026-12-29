import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { MEDICINE_STOP } from '../../shared/domain/medicine-assistant';
import { parseTerms, searchMedicines } from '../../shared/domain/medicine-search';
import { isAgeRestricted, isOtc, rxState } from '../../shared/domain/medicines';
import { Medicine } from '../../shared/models/domain';
import { BackHeaderComponent } from '../../shared/ui/back-header.component';
import { EmptyStateComponent, SkeletonListComponent } from '../../shared/ui/empty-state.component';
import { MedicineService } from './medicine.service';
import { MedicineDisclaimerComponent, MedicineRowComponent } from './medicine-ui';

type Filter = 'all' | 'otc' | 'rx' | 'age' | 'unverified' | 'archived';
const FILTERS: [Filter, string][] = [['all', 'All'], ['otc', 'OTC'], ['rx', 'Prescription'], ['age', 'Age restricted'], ['unverified', 'Unverified'], ['archived', 'Archived']];

/** All saved medicines with search (English and Telugu, offline) and filters. */
@Component({
  selector: 'nx-medicine-search',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, SkeletonListComponent, MedicineDisclaimerComponent, MedicineRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Search medicines" fallback="/medicines">
        <a class="nx-icon-btn" routerLink="/medicines/new" aria-label="Add medicine"><ion-icon name="add"></ion-icon></a>
      </nx-back-header>
      <main class="nx-page">
        <label class="md-search"><ion-icon name="search-outline" aria-hidden="true"></ion-icon>
          <input type="search" [value]="query()" (input)="query.set($any($event.target).value)" placeholder="Name, ingredient, use, జ్వరం…" aria-label="Search medicines" /></label>
        <div class="md-chips" role="group" aria-label="Filter">
          @for (x of filters; track x[0]) { <button type="button" [class.on]="filter() === x[0]" [attr.aria-pressed]="filter() === x[0]" (click)="filter.set(x[0])">{{ x[1] }}</button> }
        </div>
        <div class="nx-field"><select [value]="category()" (change)="category.set($any($event.target).value)" aria-label="Category">
          <option value="">All categories</option>
          @for (c of svc.categories(); track c.id) { <option [value]="c.id" [selected]="category() === c.id">{{ c.name }}</option> }
        </select></div>

        @if (filter() === 'otc') { <p class="md-note"><ion-icon name="warning-outline"></ion-icon><span>Sold without a prescription does not mean safe for everyone. Check the age limits and warnings.</span></p> }
        @if (topics() || category()) { <p class="md-note"><ion-icon name="warning-outline"></ion-icon><span>These records mention it. That does not mean they suit every person with that problem.</span></p> }
        @if (similar()) { <div class="md-warn"><ion-icon name="warning-outline"></ion-icon><span><b>No exact match</b>These names are only spelled alike and may be completely different medicines. Check carefully.</span></div> }

        @if (svc.loading()) {
          <nx-skeleton-list />
        } @else {
          <div class="nx-list" aria-live="polite">
            @for (r of rows(); track r.medicine.id) {
              <nx-med-row [medicine]="r.medicine" [note]="r.note" />
            } @empty {
              <nx-empty-state icon="search-outline" [title]="query().trim() ? 'No matching saved medicine found' : 'Nothing here'" text="Search looks only in the medicines you saved.">
                <a class="nx-btn sm" routerLink="/medicines/new"><ion-icon name="add"></ion-icon> Add medicine</a>
              </nx-empty-state>
            }
          </div>
        }
        <nx-med-disclaimer />
      </main>
    </ion-content>
  `,
})
export class MedicineSearchPage {
  readonly svc = inject(MedicineService);
  readonly f = input<Filter | undefined>();
  readonly cat = input<string | undefined>();
  readonly filters = FILTERS;
  readonly query = signal('');
  readonly filter = linkedSignal<Filter>(() => (FILTERS.some(([k]) => k === this.f()) ? this.f()! : 'all'));
  readonly category = linkedSignal(() => this.cat() ?? '');

  private readonly terms = computed(() => {
    const t = parseTerms(this.query(), MEDICINE_STOP);
    // Only common words typed ("relief"): use them as they are.
    return t.words.length + t.topics.length + t.ingredients.length ? t : parseTerms(this.query());
  });
  readonly topics = computed(() => this.terms().topics.length > 0);
  private readonly hits = computed(() => (this.query().trim() ? searchMedicines(this.svc.index(), this.terms()) : null));
  readonly similar = computed(() => this.rows().some((r) => r.similar));
  readonly rows = computed(() => {
    const hits = this.hits() ?? [...this.svc.medicines(), ...this.svc.archived()].sort((a, b) => a.medicine_name.localeCompare(b.medicine_name)).map((medicine) => ({ medicine, matched: [] as string[], similar: false }));
    return hits.filter((h) => this.keep(h.medicine)).map((h) => ({ medicine: h.medicine, similar: h.similar, note: h.matched.length ? `Matches ${h.matched.join(', ')}` : '' }));
  });

  private keep(m: Medicine): boolean {
    if (this.category() && m.category_id !== this.category()) return false;
    const f = this.filter();
    if (f === 'archived') return !!m.archived_at;
    if (m.archived_at) return false;
    return f === 'all' || (f === 'otc' && isOtc(m)) || (f === 'rx' && rxState(m) === 'required') || (f === 'age' && isAgeRestricted(m)) || (f === 'unverified' && this.svc.verification(m).state !== 'verified');
  }

  ionViewWillEnter(): void {
    void this.svc.load();
  }
}
