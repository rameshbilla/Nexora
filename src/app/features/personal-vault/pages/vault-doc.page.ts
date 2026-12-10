import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { isShareCancel } from '../../../core/native/file-export';
import { ToastService } from '../../../core/ui/toast.service';
import { docTypeMeta, EXPIRY_LABEL, expiryState, expiryText, maskedNumber, PROVIDERS, suggestedRenewal, VAULT_CATEGORIES } from '../../../shared/domain/personal-vault';
import { VaultSource } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { LongDatePipe } from '../../../shared/ui/pipes';
import { PickedSource, SourcePickerComponent } from '../components/source-picker.component';
import { FileLocationComponent } from '../components/file-location.component';
import { OpenResult, VaultService } from '../vault.service';

const OPEN_MESSAGE: Record<Exclude<OpenResult, 'opened'>, string> = {
  permission_required: 'Nexora no longer has access to this file. Relink it to choose the file again.',
  unavailable: "This file can't be found. It may have been moved, renamed or deleted, or its app removed. Relink it to choose the file again.",
  no_viewer: 'No app on this phone can open this type of file.',
  elsewhere: 'This file is on another phone. Open it there, or relink it on this phone.',
  phone_only: 'This file is on your phone. Open it from the Nexora Android app.',
  lost: "This phone no longer has the link to this file (for example after reinstalling Nexora). Relink it to choose the file again.",
  invalid: 'This link is not valid. Relink it with a correct https:// link.',
};

@Component({
  selector: 'nx-vault-doc',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent, LongDatePipe, SourcePickerComponent, FileLocationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="d()?.title ?? 'Document'" fallback="/vault">
        @if (d(); as d) {
          <button class="nx-icon-btn" type="button" (click)="fav()" [attr.aria-pressed]="d.is_favourite" [attr.aria-label]="d.is_favourite ? 'Remove from favourites' : 'Add to favourites'"><ion-icon [name]="d.is_favourite ? 'star' : 'star-outline'" [class.star]="d.is_favourite"></ion-icon></button>
          @if (sources().length) { <button class="nx-icon-btn" type="button" (click)="share()" [disabled]="busy()" aria-label="Share files"><ion-icon name="share-social-outline"></ion-icon></button> }
          <a class="nx-icon-btn" [routerLink]="['/vault/doc', d.id, 'edit']" aria-label="Edit document"><ion-icon name="create-outline"></ion-icon></a>
        }
      </nx-back-header>
      <main class="nx-page">
        @if (d(); as d) {
          <section class="nx-card hero" [class]="'nx-card hero ' + state()">
            <div class="top">
              <span [class]="'nx-tile ' + cat().color"><ion-icon [name]="cat().icon"></ion-icon></span>
              <span class="who"><b>{{ d.title }}</b><small>{{ typeLabel() }}{{ person() ? ' · ' + person() : '' }}</small></span>
              @if (state() !== 'none') { <span class="nx-pill" [class.ok]="state() === 'valid'" [class.warn]="state() === 'expiring'" [class.bad]="state() === 'expired'">{{ expiryLabel[state()] }}</span> }
            </div>
            @if (d.expiry_date) { <div class="exp">Expires <b>{{ d.expiry_date | longDate }}</b> · {{ left() }}</div> }
          </section>

          @if (renewal(); as r) {
            <div class="nx-banner info renew">
              <ion-icon name="refresh-outline"></ion-icon>
              <span>Renewed it? It usually renews every {{ d.renewal_months }} months. <b>New expiry {{ r | longDate }}</b>. Check the date on the new document first.</span>
              <button class="nx-btn sm" type="button" (click)="applyRenewal(r)" [disabled]="busy()">Update</button>
            </div>
          }

          <div class="nx-section-head"><h2>Files</h2></div>
          <div class="nx-list">
            @for (s of sources(); track s.id) {
              <div class="nx-card src">
                <div class="sline">
                  <span class="nx-tile" [class]="'nx-tile ' + (bad(s) ? 'red' : 'blue')"><ion-icon [name]="prov(s).icon"></ion-icon></span>
                  <span class="body"><b>{{ s.label || s.file_name || prov(s).label }}</b><small>{{ where(s) }}</small></span>
                  <span class="nx-pill" [class]="'nx-pill ' + statusTone(s)">{{ statusLabel(s) }}</span>
                </div>
                <div class="acts">
                  <button type="button" class="primary" (click)="open(s)" [disabled]="busy()"><ion-icon name="open-outline"></ion-icon> Open</button>
                  <nx-file-location [uri]="svc.access(s) === 'here' ? svc.refs.get(s.id) : null" [fallback]="locationFallback(s)" [label]="true" />
                  <button type="button" (click)="relinkId.set(relinkId() === s.id ? null : s.id); confirmId.set(null)"><ion-icon name="link-outline"></ion-icon> Relink</button>
                  @if (confirmId() === s.id) {
                    <span class="confirm" role="alertdialog">Remove this link? Your file stays where it is.
                      <button type="button" class="danger" (click)="removeSource(s)" [disabled]="busy()">Remove</button>
                      <button type="button" (click)="confirmId.set(null)">Cancel</button></span>
                  } @else {
                    <button type="button" class="danger" (click)="confirmId.set(s.id); relinkId.set(null)"><ion-icon name="unlink-outline"></ion-icon> Remove</button>
                  }
                </div>
                @if (relinkId() === s.id) {
                  <div class="relink"><p class="nx-muted small">Choose the file again. Only this link changes; no file is moved or copied.</p><nx-source-picker [relink]="true" (picked)="relink(s, $event)" /></div>
                }
              </div>
            } @empty {
              <p class="nx-muted small">No file linked. Only the details are saved.</p>
            }
          </div>
          @if (adding()) {
            <section class="nx-card"><nx-source-picker (picked)="add($event)" /></section>
          } @else {
            <button class="nx-btn outline" type="button" (click)="adding.set(true)"><ion-icon name="attach-outline"></ion-icon> Link a file</button>
          }

          <div class="nx-section-head"><h2>Details</h2></div>
          <section class="nx-card">
            <dl class="nx-kv">
              <dt>Category</dt><dd>{{ cat().label }}{{ folder() ? ' · ' + folder() : '' }}</dd>
              @if (d.number_last4) { <dt>Number</dt><dd>{{ masked(d.number_last4) }}</dd> }
              @if (group(); as g) { <dt>{{ groupLabel() }}</dt><dd><a [routerLink]="['/vault/group', g.id]">{{ g.title }}</a></dd> }
              @if (d.issuing_authority) { <dt>Issued by</dt><dd>{{ d.issuing_authority }}</dd> }
              @if (d.issue_date) { <dt>Issued</dt><dd>{{ d.issue_date | longDate }}</dd> }
              @if (d.expiry_date) { <dt>Expires</dt><dd>{{ d.expiry_date | longDate }}</dd> }
              @if (d.renewal_months) { <dt>Renews</dt><dd>Every {{ d.renewal_months }} months</dd> }
              @if (d.expiry_date) { <dt>Reminders</dt><dd>{{ d.reminders_on ? reminderText() : 'Off' }}</dd> }
              @if (d.last_accessed_at) { <dt>Last opened</dt><dd>{{ d.last_accessed_at | longDate }}</dd> }
            </dl>
            @if (tags().length) { <div class="tags">@for (t of tags(); track t) { <span class="nx-pill info">{{ t }}</span> }</div> }
            @if (d.description) { <h3>Description</h3><p class="txt">{{ d.description }}</p> }
            @if (d.notes) { <h3>Notes</h3><p class="txt">{{ d.notes }}</p> }
          </section>

          @if (confirmDelete()) {
            <div class="nx-card" role="alertdialog"><p>Delete this document from your vault? Its links are removed too. <b>Your original files are not deleted</b> and stay on your phone or in Drive.</p>
              <div class="nx-grid-2"><button class="nx-btn danger" type="button" (click)="remove()" [disabled]="busy()">Delete</button><button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button></div></div>
          } @else {
            <button class="nx-btn danger" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete from vault</button>
          }
        } @else if (loaded()) {
          <nx-empty-state icon="document-lock-outline" title="Document not found" text="It may have been deleted." />
        } @else {
          <div class="nx-skel" style="height:120px"></div>
        }
      </main>
    </ion-content>
  `,
  styles: `
    .star { color: var(--nx-warning); }
    .hero { display: flex; flex-direction: column; gap: 8px; border-left: 4px solid var(--nx-line); }
    .hero.valid { border-left-color: var(--nx-success); } .hero.expiring { border-left-color: var(--nx-warning); } .hero.expired { border-left-color: var(--nx-danger); }
    .top { display: flex; gap: 12px; align-items: center; }
    .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .who b { font-size: 16px; }
    .who small, .exp { color: var(--nx-muted); font-size: 13px; }
    .renew { align-items: center; }
    .renew span { flex: 1; font-size: 13px; }
    .src { display: flex; flex-direction: column; gap: 10px; }
    .sline { display: flex; gap: 12px; align-items: center; }
    .sline .body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .sline b { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sline small { font-size: 12px; color: var(--nx-muted); }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .acts button { display: inline-flex; gap: 5px; align-items: center; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .acts .primary { background: var(--nx-primary); border-color: var(--nx-primary); color: var(--nx-primary-contrast); }
    .acts .danger { color: var(--nx-danger); border-color: var(--nx-danger); }
    .acts button:disabled { opacity: .5; }
    .confirm { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12.5px; }
    .relink { border-top: 1px solid var(--nx-line); padding-top: 10px; }
    .small { font-size: 12.5px; margin: 0 0 8px; }
    h3 { font-size: 13px; margin: 14px 0 4px; color: var(--nx-muted); }
    .txt { margin: 0; font-size: 14px; white-space: pre-line; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
  `,
})
export class VaultDocPage implements OnInit {
  readonly svc = inject(VaultService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly expiryLabel = EXPIRY_LABEL;
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly adding = signal(false);
  readonly relinkId = signal<string | null>(null);
  readonly confirmId = signal<string | null>(null);
  readonly confirmDelete = signal(false);

  readonly d = computed(() => this.svc.doc(this.id()));
  readonly cat = computed(() => VAULT_CATEGORIES[this.d()?.category ?? 'other']);
  readonly typeLabel = computed(() => (this.d() ? docTypeMeta(this.d()!.category, this.d()!.doc_type).label : ''));
  readonly person = computed(() => (this.d()?.person_id ? (this.svc.personMap().get(this.d()!.person_id!)?.display_name ?? '') : ''));
  readonly group = computed(() => (this.d()?.entity_id ? this.svc.entityMap().get(this.d()!.entity_id!) : undefined));
  readonly groupLabel = computed(() => ({ property: 'Property', vehicle: 'Vehicle', qualification: 'Qualification', other: 'Group' })[this.group()?.entity_type ?? 'other']);
  readonly folder = computed(() => (this.d()?.custom_category_id ? (this.svc.categories().find((c) => c.id === this.d()!.custom_category_id)?.name ?? '') : ''));
  readonly tags = computed(() => {
    const names = new Map(this.svc.tags().map((t) => [t.id, t.name] as const));
    return this.svc.tagIdsOf(this.id()).map((t) => names.get(t) ?? '').filter(Boolean);
  });
  readonly sources = computed(() => this.svc.sourcesOf(this.id()));
  readonly state = computed(() => expiryState(this.d()?.expiry_date ?? null));
  readonly left = computed(() => expiryText(this.d()?.expiry_date ?? null));
  readonly renewal = computed(() => (this.d() ? suggestedRenewal(this.d()!) : null));
  readonly reminderText = computed(() => {
    const days = [...(this.d()?.reminder_days ?? [])].sort((a, b) => b - a);
    return days.length ? days.map((x) => (x === 0 ? 'on the day' : `${x}d`)).join(', ') : 'None chosen';
  });

  async ngOnInit(): Promise<void> {
    await this.svc.load();
    this.loaded.set(true);
    // Reminder links for dates entered on a vehicle carry the vehicle's id.
    if (!this.d() && this.svc.entityMap().has(this.id())) await this.nav.navigateRoot(['/vault/group', this.id()], { animated: false });
    // Check files on this phone quietly, so the status shown is current.
    for (const s of this.sources()) if (this.svc.access(s) === 'here') await this.svc.check(s).catch(() => null);
  }

  masked(v: string | null) {
    return maskedNumber(v);
  }

  prov(s: VaultSource) {
    return PROVIDERS[s.provider] ?? PROVIDERS.other_provider;
  }

  where(s: VaultSource): string {
    const a = this.svc.access(s);
    const p = this.prov(s).label;
    if (a === 'link') return `${p} link`;
    if (a === 'here' || a === 'lost') return `${p} · this phone`;
    return `${p} · on ${s.device_label || 'another phone'}`;
  }

  /** What to say when the phone cannot tell the folder (other phone, web link, or the file is gone). */
  locationFallback(s: VaultSource): string {
    const a = this.svc.access(s);
    if (a === 'link') return s.web_url || 'Web link';
    if (a === 'elsewhere' || a === 'phone_only') return `Saved on ${s.device_label || 'another phone'}. Open it there to see the folder.`;
    return 'The file is no longer reachable. Use Relink to choose it again.';
  }

  bad(s: VaultSource): boolean {
    const a = this.svc.access(s);
    return a === 'lost' || (a === 'here' && ['permission_required', 'unavailable', 'provider_disconnected', 'invalid'].includes(s.permission_status));
  }

  /** Whether the file can be opened from here right now. */
  available(s: VaultSource): boolean {
    const a = this.svc.access(s);
    return a === 'link' || (a === 'here' && s.permission_status === 'available');
  }

  statusLabel(s: VaultSource): string {
    return this.available(s) ? 'Available' : 'Not Available';
  }

  statusTone(s: VaultSource): string {
    return this.available(s) ? 'ok' : 'bad';
  }

  private async run(fn: () => Promise<unknown>, done?: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await fn();
      if (done) await this.toast.show(done, 'success');
      return true;
    } catch (e) {
      await this.toast.error(e);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async open(s: VaultSource): Promise<void> {
    await this.run(async () => {
      const r = await this.svc.open(s);
      if (r !== 'opened') {
        await this.toast.show(OPEN_MESSAGE[r], r === 'elsewhere' || r === 'phone_only' ? 'info' : 'error');
        if (r !== 'elsewhere' && r !== 'phone_only' && r !== 'no_viewer') this.relinkId.set(s.id);
      }
    });
  }

  /** Shares one file, or all of the document's files. Only the title goes along, never the number. */
  async share(s?: VaultSource): Promise<void> {
    await this.run(async () => {
      const r = await this.svc.share(this.d()!, s).catch((e: unknown) => {
        if (isShareCancel(e)) return null;
        throw e;
      });
      if (!r) return;
      if (r.result === 'copied') await this.toast.show('Link copied', 'success');
      else if (r.result === 'nothing') await this.toast.show(s ? OPEN_MESSAGE[this.svc.access(s) === 'here' ? 'unavailable' : 'elsewhere'] : 'None of these files can be shared from this device. Files on another phone can be shared from that phone.', 'info');
      else if (r.skipped) await this.toast.show(`${r.skipped} file${r.skipped === 1 ? " wasn't" : "s weren't"} included (on another phone or no longer reachable).`, 'info');
    });
  }

  async relink(s: VaultSource, p: PickedSource): Promise<void> {
    const ok = await this.run(() => (p.kind === 'device' ? this.svc.relink(s, p.items[0]) : this.svc.relinkLink(s, p.link)), 'Relinked');
    if (ok) this.relinkId.set(null);
  }

  async add(p: PickedSource): Promise<void> {
    const ok = await this.run(() => (p.kind === 'device' ? this.svc.addDeviceSources(this.id(), p.items) : this.svc.addLinkSource(this.id(), p.link, p.label)), 'File linked');
    if (ok) this.adding.set(false);
  }

  removeSource(s: VaultSource) {
    return this.run(() => this.svc.removeSource(s), 'Link removed. Your file was not touched.');
  }

  fav() {
    return this.run(() => this.svc.toggleFavourite(this.d()!));
  }

  /** Only on the user's tap: the suggested date is shown first so they can check it. */
  applyRenewal(date: string) {
    const d = this.d()!;
    return this.run(() => this.svc.saveDocument(d.id, { ...this.rowOf(d), expiry_date: date }), 'Expiry date updated');
  }

  private rowOf(d: NonNullable<ReturnType<typeof this.d>>) {
    const { id: _i, user_id: _u, created_at: _c, updated_at: _up, deleted_at: _d, ...row } = d;
    return row;
  }

  async remove(): Promise<void> {
    if (await this.run(() => this.svc.deleteDocument(this.id()), 'Deleted from your vault. Your files were not touched.')) await this.nav.navigateBack('/vault');
  }
}
