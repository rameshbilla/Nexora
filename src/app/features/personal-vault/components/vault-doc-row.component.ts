import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { docTypeMeta, EXPIRY_LABEL, expiryState, expiryText, maskedNumber, PROVIDERS, VAULT_CATEGORIES } from '../../../shared/domain/personal-vault';
import { VaultDocument } from '../../../shared/models/domain';
import { VaultService } from '../vault.service';

/** One document in a list: type, holder, masked number, expiry and where its files are. */
@Component({
  selector: 'nx-vault-doc-row',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="nx-row" [routerLink]="['/vault/doc', doc().id]">
      <span [class]="'nx-tile ' + cat().color"><ion-icon [name]="cat().icon"></ion-icon></span>
      <span class="body">
        <span class="title">@if (doc().is_favourite) { <ion-icon name="star" class="fav" aria-label="Favourite"></ion-icon> }{{ doc().title }}</span>
        <span class="sub">{{ sub() }}</span>
        @if (providers().length) {
          <span class="src">@for (p of providers(); track p) { <ion-icon [name]="p.icon" [attr.aria-label]="p.label"></ion-icon> }</span>
        }
      </span>
      @if (state() !== 'none') {
        <span class="trail st">
          <span class="nx-pill" [class.ok]="state() === 'valid'" [class.warn]="state() === 'expiring'" [class.bad]="state() === 'expired'">{{ label() }}</span>
          <small class="nx-muted">{{ left() }}</small>
        </span>
      }
    </a>
  `,
  styles: `
    .fav { color: var(--nx-warning); font-size: 13px; margin-right: 4px; vertical-align: -1px; }
    .src { display: inline-flex; gap: 6px; margin-top: 3px; color: var(--nx-muted); font-size: 13px; }
    .st { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
    .st small { font-size: 11px; }
  `,
})
export class VaultDocRowComponent {
  private readonly svc = inject(VaultService);
  readonly doc = input.required<VaultDocument>();
  readonly cat = computed(() => VAULT_CATEGORIES[this.doc().category] ?? VAULT_CATEGORIES.other);
  readonly state = computed(() => expiryState(this.doc().expiry_date));
  readonly label = computed(() => EXPIRY_LABEL[this.state()]);
  readonly left = computed(() => expiryText(this.doc().expiry_date));
  readonly sub = computed(() => {
    const d = this.doc();
    const person = d.person_id ? this.svc.personMap().get(d.person_id)?.display_name : '';
    const group = d.entity_id ? this.svc.entityMap().get(d.entity_id)?.title : '';
    return [docTypeMeta(d.category, d.doc_type).label, person, group, maskedNumber(d.number_last4)].filter(Boolean).join(' · ');
  });
  readonly providers = computed(() => {
    const seen = new Set(this.svc.sourcesOf(this.doc().id).map((s) => s.provider));
    return [...seen].map((p) => PROVIDERS[p]);
  });
}
