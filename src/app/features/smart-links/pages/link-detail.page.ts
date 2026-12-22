import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { shareText } from '../../../core/native/file-export';
import { ToastService } from '../../../core/ui/toast.service';
import { addDays, fromIsoDate, longDate, shortDate, toIsoDate } from '../../../shared/domain/dates';
import { DRIVE_KINDS, driveKindOf, expiryInfo, hostOf, LINK_SOURCES, linkIcon, openUrlOf, whatsappChatUrl } from '../../../shared/domain/smart-links';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { SmartLinksService } from '../smart-links.service';

/** One saved item: open the original, copy or share it, flags, expiry and renewal, delete. */
@Component({
  selector: 'nx-link-detail',
  imports: [IonContent, IonIcon, RouterLink, BackHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header title="Saved item" fallback="/links">
        @if (link()) { <button class="nx-icon-btn" type="button" (click)="shareItem()" aria-label="Share"><ion-icon name="share-social-outline"></ion-icon></button> }
        @if (link()) { <a class="nx-icon-btn" [routerLink]="['/links', id(), 'edit']" aria-label="Edit"><ion-icon name="create-outline"></ion-icon></a> }
      </nx-back-header>
      <main class="nx-page">
        @if (link(); as l) {
          <section class="nx-card hero">
            <span [class]="'nx-tile ' + meta().color" aria-hidden="true"><ion-icon [name]="icon()"></ion-icon></span>
            <div class="hb">
              <h1>{{ l.title }}</h1>
              <span class="nx-muted">{{ kindLabel() }}@if (category(); as c) { · {{ c }} }</span>
            </div>
          </section>

          <div class="flags" role="group" aria-label="Status">
            <button type="button" class="chip" [class.on]="l.is_favorite" [attr.aria-pressed]="l.is_favorite" (click)="svc.toggle(l, 'is_favorite')"><ion-icon [name]="l.is_favorite ? 'star' : 'star-outline'"></ion-icon> Favorite</button>
            <button type="button" class="chip" [class.on]="l.is_important" [attr.aria-pressed]="l.is_important" (click)="svc.toggle(l, 'is_important')"><ion-icon [name]="l.is_important ? 'alert-circle' : 'alert-circle-outline'"></ion-icon> Important</button>
            <button type="button" class="chip" [class.on]="l.is_pinned" [attr.aria-pressed]="l.is_pinned" (click)="svc.toggle(l, 'is_pinned')"><ion-icon [name]="l.is_pinned ? 'pin' : 'pin-outline'"></ion-icon> Pinned</button>
            <button type="button" class="chip" [class.on]="l.quick_access_order !== null" [attr.aria-pressed]="l.quick_access_order !== null" (click)="svc.setQuickAccess(l, l.quick_access_order === null)"><ion-icon [name]="l.quick_access_order !== null ? 'home' : 'home-outline'"></ion-icon> On Home</button>
          </div>

          @if (openUrl(); as u) {
            <div class="btns">
              <button class="nx-btn" type="button" (click)="open()"><ion-icon name="open-outline"></ion-icon> {{ openLabel() }}</button>
              @if (l.original_url) { <button class="nx-btn outline" type="button" (click)="copy(l.original_url)"><ion-icon name="copy-outline"></ion-icon> Copy link</button> }
              <button class="nx-btn outline" type="button" (click)="shareItem()"><ion-icon name="share-social-outline"></ion-icon> Share</button>
            </div>
          }

          @if (l.message_content) {
            <section class="nx-card msg">
              <div class="mh"><b>{{ l.source_type === 'whatsapp' ? 'Saved WhatsApp text' : 'Saved message' }}</b>
                <span class="acts">
                  <button type="button" class="nx-icon-btn" (click)="copy(l.message_content)" aria-label="Copy message"><ion-icon name="copy-outline"></ion-icon></button>
                  <button type="button" class="nx-icon-btn" (click)="share()" aria-label="Share message"><ion-icon name="share-social-outline"></ion-icon></button>
                </span></div>
              <p class="text">{{ l.message_content }}</p>
              <p class="nx-muted small">{{ l.source_type === 'whatsapp' ? 'WhatsApp does not let other apps open one message, so this is the copy you saved.' : 'This is the copy you saved. Find the original in your Messages app.' }}</p>
            </section>
          }

          @if (l.description) { <p class="desc">{{ l.description }}</p> }

          <dl class="nx-card nx-kv">
            @if (l.original_url) { <dt>Link</dt><dd class="url">{{ host() }}</dd> }
            @if (l.sender_name) { <dt>{{ l.source_type === 'gmail' ? 'From' : 'Sender' }}</dt><dd>{{ l.sender_name }}</dd> }
            @if (l.contact_name) { <dt>Contact</dt><dd>{{ l.contact_name }}</dd> }
            @if (l.document_date) { <dt>{{ l.source_type === 'gmail' ? 'Email date' : l.source_type === 'document' ? 'Document date' : 'Date' }}</dt><dd>{{ long(l.document_date) }}</dd> }
            @if (l.source_type === 'document' && l.external_reference_id) { <dt>Reference</dt><dd>{{ l.external_reference_id }}</dd> }
            @if (l.tags.length) { <dt>Tags</dt><dd>@for (t of l.tags; track t) { <span class="tag">#{{ t }}</span> }</dd> }
            <dt>Added</dt><dd>{{ date(l.created_at) }}</dd>
            <dt>Opened</dt><dd>{{ l.last_accessed_at ? date(l.last_accessed_at) + ' · ' + l.access_count + (l.access_count === 1 ? ' time' : ' times') : 'Not yet' }}</dd>
          </dl>

          @if (l.notes) { <section class="nx-card"><b class="lbl">Personal notes</b><p class="text">{{ l.notes }}</p></section> }

          @if (expiry(); as x) {
            <section class="nx-card exp" [class]="'nx-card exp ' + x.state">
              <div class="mh"><b><ion-icon name="hourglass-outline"></ion-icon> {{ x.label }}</b><span>{{ long(l.expiry_date!) }}</span></div>
              <p class="nx-muted small">{{ l.reminders_on && l.reminder_days.length ? 'Reminders ' + reminderText() + ', also on the Calendar.' : 'Reminders are off. Shown on the Calendar.' }}</p>
              @if (renewing()) {
                <div class="renew">
                  <label class="nx-field"><span class="lbl">New expiry date</span><input type="date" [min]="minRenew()" [value]="renewDate()" (input)="renewDate.set($any($event.target).value)" /></label>
                  <div class="btns">
                    <button class="nx-btn sm" type="button" [disabled]="!renewValid() || busy()" (click)="renew()">Save renewal</button>
                    <button class="nx-btn sm outline" type="button" (click)="renewing.set(false)">Cancel</button>
                  </div>
                </div>
              } @else {
                <button class="nx-btn sm outline" type="button" (click)="startRenew()"><ion-icon name="refresh-outline"></ion-icon> Mark as renewed</button>
              }
              @if (l.expiry_history.length) {
                <p class="nx-muted small">Earlier expiry dates: {{ history() }}</p>
              }
            </section>
          }

          @if (confirmDelete()) {
            <div class="nx-card warnbox" role="alertdialog" aria-label="Confirm delete">
              <p>Delete this saved item? Only the reference in Nexora is removed; the original file, email or website is not touched.</p>
              <div class="nx-grid-2">
                <button class="nx-btn danger" type="button" (click)="remove()" [disabled]="busy()">Delete</button>
                <button class="nx-btn outline" type="button" (click)="confirmDelete.set(false)">Cancel</button>
              </div>
            </div>
          } @else {
            <button class="nx-btn danger outline" type="button" (click)="confirmDelete.set(true)"><ion-icon name="trash-outline"></ion-icon> Delete</button>
          }
        } @else if (!svc.loading()) {
          <nx-empty-state icon="link-outline" title="Item not found" text="It may have been deleted." />
        }
      </main>
    </ion-content>
  `,
  styles: `
    .hero { display: flex; gap: 14px; align-items: center; }
    .hb { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .hb h1 { margin: 0; font: 600 18px var(--nx-font-display); overflow-wrap: anywhere; }
    .hb span { font-size: 13px; }
    .flags { display: flex; gap: 8px; flex-wrap: wrap; }
    .chip { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .chip.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .btns { display: flex; gap: 8px; flex-wrap: wrap; }
    .btns .nx-btn { display: inline-flex; gap: 6px; align-items: center; }
    .msg, .exp { display: flex; flex-direction: column; gap: 8px; }
    .mh { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .mh b { display: inline-flex; gap: 6px; align-items: center; }
    .acts { display: flex; gap: 2px; }
    .text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; }
    .desc { margin: 0; white-space: pre-wrap; font-size: 14px; }
    .small { font-size: 12px; margin: 0; }
    .lbl { font-size: 12.5px; color: var(--nx-muted); }
    .url { overflow-wrap: anywhere; }
    .tag { display: inline-block; margin: 0 6px 2px 0; color: var(--nx-primary); }
    .exp.expired, .exp.today { border-left: 3px solid var(--nx-danger); }
    .exp.soon { border-left: 3px solid var(--nx-warning); }
    .exp .nx-btn { align-self: flex-start; display: inline-flex; gap: 6px; align-items: center; }
    .renew { display: flex; flex-direction: column; gap: 8px; }
    .renew input { padding: 9px 12px; }
    .warnbox p { margin: 0 0 12px; }
  `,
})
export class LinkDetailPage {
  readonly svc = inject(SmartLinksService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  readonly id = input.required<string>();
  readonly confirmDelete = signal(false);
  readonly busy = signal(false);
  readonly renewing = signal(false);
  readonly renewDate = signal('');

  readonly link = computed(() => this.svc.link(this.id()) ?? null);
  readonly meta = computed(() => LINK_SOURCES[this.link()?.source_type ?? 'website']);
  readonly icon = computed(() => (this.link() ? linkIcon(this.link()!) : 'link-outline'));
  readonly category = computed(() => this.svc.category(this.link()?.category_id ?? null)?.name ?? null);
  readonly openUrl = computed(() => (this.link() ? openUrlOf(this.link()!) : null));
  readonly host = computed(() => hostOf(this.link()?.original_url ?? null));
  readonly expiry = computed(() => (this.link() ? expiryInfo(this.link()!) : null));
  readonly kindLabel = computed(() => {
    const l = this.link();
    if (!l) return '';
    return l.source_type === 'drive' ? DRIVE_KINDS[driveKindOf(l.mime_type)].label : LINK_SOURCES[l.source_type].label;
  });
  readonly openLabel = computed(() => {
    const l = this.link();
    if (!l) return 'Open';
    if (l.source_type === 'drive') return 'Open in Drive';
    if (l.source_type === 'gmail') return 'Open in Gmail';
    if (l.source_type === 'whatsapp' && !l.original_url && whatsappChatUrl(l.contact_name)) return 'Open WhatsApp chat';
    return 'Open';
  });
  readonly reminderText = computed(() => {
    const days = [...(this.link()?.reminder_days ?? [])].sort((a, b) => b - a);
    return days.map((d) => (d === 0 ? 'on the day' : `${d} day${d === 1 ? '' : 's'} before`)).join(', ');
  });
  readonly history = computed(() => (this.link()?.expiry_history ?? []).map((d) => longDate(d)).join(', '));
  readonly minRenew = computed(() => {
    const e = this.link()?.expiry_date;
    return e ? toIsoDate(addDays(fromIsoDate(e), 1)) : toIsoDate(new Date());
  });
  readonly renewValid = computed(() => /^\d{4}-\d{2}-\d{2}$/.test(this.renewDate()) && this.renewDate() >= this.minRenew());

  private viewed = false;

  constructor() {
    void this.svc.load();
    // Viewing an item that has only saved text counts as opening it.
    effect(() => {
      const l = this.link();
      if (l && !this.viewed && !openUrlOf(l)) {
        this.viewed = true;
        void this.svc.touch(l);
      }
    });
  }

  async open(): Promise<void> {
    const l = this.link();
    if (l) await this.svc.open(l);
  }

  async copy(text: string): Promise<void> {
    await navigator.clipboard.writeText(text);
    await this.toast.show('Copied', 'success');
  }

  async share(): Promise<void> {
    const l = this.link();
    if (!l?.message_content) return;
    try {
      if ((await shareText(l.title, l.message_content)) === 'copied') await this.toast.show('Copied', 'success');
    } catch {
      // Share sheet closed.
    }
  }

  /** Title and link / saved message through the share sheet (personal notes are not included). */
  async shareItem(): Promise<void> {
    const l = this.link();
    if (l && (await this.svc.share(l)) === 'copied') await this.toast.show('Copied to share', 'success');
  }

  startRenew(): void {
    const e = this.link()?.expiry_date;
    // Suggest one year later.
    this.renewDate.set(e ? toIsoDate(new Date(fromIsoDate(e).setFullYear(fromIsoDate(e).getFullYear() + 1))) : '');
    this.renewing.set(true);
  }

  async renew(): Promise<void> {
    const l = this.link();
    if (!l || !this.renewValid()) return;
    this.busy.set(true);
    try {
      await this.svc.renew(l, this.renewDate());
      this.renewing.set(false);
      await this.toast.show(`Renewed until ${longDate(this.renewDate())}. Reminders updated.`, 'success');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    this.busy.set(true);
    try {
      await this.svc.remove(this.id());
      await this.toast.show('Deleted', 'success');
      await this.nav.navigateBack('/links');
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  date(iso: string): string {
    return shortDate(iso);
  }

  /** With the year: expiry and document dates can be years away. */
  long(iso: string): string {
    return longDate(iso);
  }
}
