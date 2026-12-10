import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { docTypeMeta, EXPIRY_LABEL, expiryState, expiryText, maskedNumber, PROVIDERS, VAULT_CATEGORIES } from '../../../shared/domain/personal-vault';
import { isShareCancel } from '../../../core/native/file-export';
import { ToastService } from '../../../core/ui/toast.service';
import { VaultDocument } from '../../../shared/models/domain';
import { VaultService } from '../vault.service';

/** One document in a list: type, holder, masked number, expiry and where its files are. */
@Component({
  selector: 'nx-vault-doc-row',
  imports: [IonIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="nx-thumb-wrap">
    @if (shareable()) {
      <button class="nx-thumb-share" type="button" (click)="share()" [disabled]="sharing()" [attr.aria-label]="'Share ' + doc().title"><ion-icon [name]="sharing() ? 'hourglass-outline' : 'share-social'"></ion-icon></button>
    }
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
    </div>
  `,
  styles: `
    :host { display: block; }
    .fav { color: var(--nx-warning); font-size: 13px; margin-right: 4px; vertical-align: -1px; }
    .src { display: inline-flex; gap: 6px; margin-top: 3px; color: var(--nx-muted); font-size: 13px; }
    .st { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
    .st small { font-size: 11px; }
  `,
})
export class VaultDocRowComponent {
  private readonly svc = inject(VaultService);
  private readonly toast = inject(ToastService);
  readonly sharing = signal(false);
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

  /** Only files that can be shared from this phone: its own files, or web links. */
  readonly shareable = computed(() => this.svc.sourcesOf(this.doc().id).some((s) => ['here', 'link'].includes(this.svc.access(s))));

  /** Shares the document's files (never its number), like the share button on the document page. */
  async share(): Promise<void> {
    if (this.sharing()) return;
    this.sharing.set(true);
    try {
      const r = await this.svc.share(this.doc()).catch((e: unknown) => {
        if (isShareCancel(e)) return null;
        throw e;
      });
      if (!r) return;
      if (r.result === 'copied') await this.toast.show('Link copied', 'success');
      else if (r.result === 'nothing') await this.toast.show('None of these files can be shared from this phone.', 'info');
      else if (r.skipped) await this.toast.show(`${r.skipped} file${r.skipped === 1 ? " wasn't" : "s weren't"} included (on another phone or no longer reachable).`, 'info');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.sharing.set(false);
    }
  }
}
