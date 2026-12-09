import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { longDate } from '../../../shared/domain/dates';
import { ENTITY_TYPES, expiryText, FieldDef } from '../../../shared/domain/personal-vault';
import { VaultCategoryKey } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { VaultDocRowComponent } from '../components/vault-doc-row.component';
import { VaultService } from '../vault.service';

const CATEGORY_OF: Record<string, VaultCategoryKey> = { property: 'property', vehicle: 'vehicle', qualification: 'education', other: 'other' };

/** A property, vehicle or qualification with all its documents. */
@Component({
  selector: 'nx-vault-group',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, VaultDocRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="g()?.title ?? 'Group'" fallback="/vault">
        @if (g(); as g) { <a class="nx-icon-btn" [routerLink]="['/vault/group', g.id, 'edit']" aria-label="Edit"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (g(); as g) {
          <section class="nx-card">
            <div class="top"><span class="nx-tile violet"><ion-icon [name]="meta().icon"></ion-icon></span><span class="who"><b>{{ g.title }}</b><small>{{ meta().label }}{{ person() ? ' · ' + person() : '' }}</small></span></div>
            @if (rows().length) {
              <dl class="nx-kv">@for (r of rows(); track r.key) { <dt>{{ r.label }}</dt><dd [class.warn]="r.soon">{{ r.value }}</dd> }</dl>
            }
            @if (g.notes) { <p class="txt">{{ g.notes }}</p> }
          </section>
          <div class="nx-section-head"><h2>Documents</h2><a [routerLink]="['/vault/doc/new']" [queryParams]="{ category: category(), entity: g.id }">+ Add</a></div>
          <div class="nx-list">
            @for (d of docs(); track d.id) { <nx-vault-doc-row [doc]="d" /> }
            @empty { <nx-empty-state icon="documents-outline" [title]="'No documents for this ' + meta().label.toLowerCase()" text="Add its documents so they are all in one place." /> }
          </div>
          @if (confirmDelete()) {
            <div class="nx-card" role="alertdialog"><p>Delete this {{ meta().label.toLowerCase() }}? Its documents stay in your vault, and no files are deleted.</p>
              <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()" [disabled]="busy()">Delete</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div></div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete {{ meta().label.toLowerCase() }}</button>
          }
        } @else if (loaded()) {
          <nx-empty-state icon="albums-outline" title="Not found" text="It may have been deleted." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .top { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; }
    .who { display: flex; flex-direction: column; min-width: 0; }
    .who b { font-size: 16px; }
    .who small { color: var(--nx-muted); font-size: 13px; }
    .warn { color: var(--nx-warning); }
    .txt { margin: 12px 0 0; font-size: 14px; white-space: pre-line; }
  `,
})
export class VaultGroupPage implements OnInit {
  private readonly svc = inject(VaultService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly confirmDelete = signal(false);
  readonly g = computed(() => this.svc.entityMap().get(this.id()));
  readonly meta = computed(() => ENTITY_TYPES[this.g()?.entity_type ?? 'other']);
  readonly category = computed(() => CATEGORY_OF[this.g()?.entity_type ?? 'other']);
  readonly person = computed(() => (this.g()?.person_id ? (this.svc.personMap().get(this.g()!.person_id!)?.display_name ?? '') : ''));
  readonly docs = computed(() => this.svc.docsOfEntity(this.id()));
  readonly rows = computed(() => {
    const g = this.g();
    if (!g) return [];
    return this.meta()
      .fields.filter((f) => g.details?.[f.key])
      .map((f: FieldDef) => {
        const raw = g.details[f.key];
        const value = f.type === 'date' ? longDate(raw) + (f.expiry ? ` · ${expiryText(raw)}` : '') : f.type === 'select' ? (f.options?.find((o) => o[0] === raw)?.[1] ?? raw) : raw;
        const soon = !!f.expiry && /left|today|tomorrow|Expired/.test(expiryText(raw)) && !/months/.test(expiryText(raw));
        return { key: f.key, label: f.label, value, soon };
      });
  });

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    this.loaded.set(true);
  }

  async remove(): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.deleteEntity(this.id());
      await this.toast.show('Deleted. Its documents are still in your vault.', 'success');
      await this.nav.navigateBack('/vault');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
