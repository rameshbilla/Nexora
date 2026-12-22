import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonIcon, NavController } from '@ionic/angular';
import { ToastService } from '../../../core/ui/toast.service';
import { shortDate, toIsoDate } from '../../../shared/domain/dates';
import {
  DRIVE_KINDS,
  hostOf,
  isLinkSource,
  isOtpText,
  LINK_ICONS,
  LINK_SOURCE_KEYS,
  LINK_SOURCES,
  normalizeUrl,
  parseDriveUrl,
  parseGmailUrl,
  parseTags,
  REMINDER_DAY_CHOICES,
} from '../../../shared/domain/smart-links';
import { IsoDate, Message, SmartLinkSource } from '../../../shared/models/domain';
import { BackHeaderComponent } from '../../../shared/ui/back-header.component';
import { NewSmartLink, SmartLinksService } from '../smart-links.service';

/** Everything shared into Nexora or passed from another screen to prefill the form. */
interface Prefill {
  text?: string;
  url?: string;
}

/**
 * Add or edit a saved item. The fields follow the source: a Drive or website URL, an email's
 * subject and sender, an SMS / WhatsApp text, or a document reference with an expiry date.
 */
@Component({
  selector: 'nx-link-form',
  imports: [IonContent, IonIcon, BackHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <nx-back-header [title]="id() ? 'Edit ' + meta().label.toLowerCase() : 'Add ' + meta().label.toLowerCase()" fallback="/links" />
      <main class="nx-page">
        <form class="nx-form" (submit)="$event.preventDefault(); save()" novalidate>
          @if (!id()) {
            <div class="sources" role="radiogroup" aria-label="What are you saving?">
              @for (k of sourceKeys; track k) {
                <button type="button" role="radio" class="chip" [class.on]="source() === k" [attr.aria-checked]="source() === k" (click)="source.set(k)">
                  <ion-icon [name]="sources[k].icon" aria-hidden="true"></ion-icon>{{ sources[k].label }}</button>
              }
            </div>
          }

          @if (source() === 'gmail' || source() === 'sms') {
            <button type="button" class="pick" (click)="openPicker()">
              <ion-icon [name]="source() === 'gmail' ? 'mail-open-outline' : 'chatbox-outline'"></ion-icon>
              {{ source() === 'gmail' ? 'Pick from your synced Gmail' : 'Pick from your imported SMS' }}
            </button>
          }

          <!-- URL -->
          @if (source() !== 'sms' && source() !== 'whatsapp') {
            <div class="nx-field">
              <label for="lf-url">{{ urlLabel() }}@if (urlRequired()) { <span class="req">*</span> }</label>
              <input id="lf-url" type="url" inputmode="url" autocomplete="off" [value]="url()" (input)="url.set($any($event.target).value)" (blur)="touch('url'); autoTitle()" [placeholder]="urlPlaceholder()" />
              @if (show('url') && urlError(); as m) { <span class="err">{{ m }}</span> }
              @if (drive(); as d) { <span class="ok"><ion-icon [name]="driveKinds[d.kind].icon"></ion-icon> {{ driveKinds[d.kind].label }} detected</span> }
            </div>
          }

          <!-- Message text -->
          @if (source() === 'sms' || source() === 'whatsapp') {
            <div class="nx-field">
              <label for="lf-msg">{{ source() === 'sms' ? 'Message text' : 'Message text or a short summary' }}<span class="req">*</span></label>
              <textarea id="lf-msg" rows="5" maxlength="5000" [value]="message()" (input)="message.set($any($event.target).value)" (blur)="touch('message')"></textarea>
              @if (show('message') && messageError(); as m) { <span class="err">{{ m }}</span> }
              <span class="hint"><ion-icon name="lock-closed-outline"></ion-icon> OTPs and verification codes are never saved.</span>
            </div>
          }

          <div class="nx-field">
            <label for="lf-title">{{ source() === 'gmail' ? 'Email subject' : 'Title' }}<span class="req">*</span></label>
            <input id="lf-title" maxlength="200" [value]="title()" (input)="title.set($any($event.target).value)" (blur)="touch('title')" />
            @if (show('title') && titleError(); as m) { <span class="err">{{ m }}</span> }
          </div>

          @if (source() === 'gmail' || source() === 'sms') {
            <div class="nx-grid-2">
              <div class="nx-field"><label for="lf-sender">{{ source() === 'gmail' ? 'Sender name or email' : 'Sender name or number' }}</label>
                <input id="lf-sender" maxlength="200" [value]="sender()" (input)="sender.set($any($event.target).value)" /></div>
              <div class="nx-field"><label for="lf-date">{{ source() === 'gmail' ? 'Email date' : 'Received on' }}</label>
                <input id="lf-date" type="date" [value]="docDate()" (input)="docDate.set($any($event.target).value)" /></div>
            </div>
          }
          @if (source() === 'whatsapp') {
            <div class="nx-grid-2">
              <div class="nx-field"><label for="lf-contact">Contact or group</label>
                <input id="lf-contact" maxlength="200" [value]="contact()" (input)="contact.set($any($event.target).value)" placeholder="Name or phone number" /></div>
              <div class="nx-field"><label for="lf-wdate">Message date</label>
                <input id="lf-wdate" type="date" [value]="docDate()" (input)="docDate.set($any($event.target).value)" /></div>
            </div>
          }
          @if (source() === 'document') {
            <div class="nx-grid-2">
              <div class="nx-field"><label for="lf-ref">File reference</label>
                <input id="lf-ref" maxlength="200" [value]="reference()" (input)="reference.set($any($event.target).value)" placeholder="e.g. Policy no. / cupboard file" /></div>
              <div class="nx-field"><label for="lf-ddate">Document date</label>
                <input id="lf-ddate" type="date" [value]="docDate()" (input)="docDate.set($any($event.target).value)" /></div>
            </div>
          }

          <div class="nx-field">
            <label for="lf-desc">Description</label>
            <textarea id="lf-desc" rows="2" maxlength="2000" [value]="description()" (input)="description.set($any($event.target).value)"></textarea>
          </div>

          <div class="nx-grid-2">
            <div class="nx-field"><label for="lf-cat">Category</label>
              <select id="lf-cat" [value]="categoryId()" (change)="categoryId.set($any($event.target).value)">
                <option value="">No category</option>
                @for (c of svc.categories(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }
              </select></div>
            <div class="nx-field"><label for="lf-tags">Tags</label>
              <input id="lf-tags" [value]="tags()" (input)="tags.set($any($event.target).value)" placeholder="tax, 2026" /></div>
          </div>

          @if (source() === 'website' || source() === 'document') {
            <div class="nx-field">
              <span class="lbl">Icon</span>
              <div class="icons" role="radiogroup" aria-label="Icon">
                <button type="button" role="radio" class="ico" [class.on]="!icon()" [attr.aria-checked]="!icon()" (click)="icon.set('')" aria-label="Default icon"><ion-icon [name]="meta().icon"></ion-icon></button>
                @for (i of icons; track i) {
                  <button type="button" role="radio" class="ico" [class.on]="icon() === i" [attr.aria-checked]="icon() === i" (click)="icon.set(i)" [attr.aria-label]="i.replace('-outline', '').replace('-', ' ')"><ion-icon [name]="i"></ion-icon></button>
                }
              </div>
            </div>
          }

          <!-- Expiry -->
          <section class="nx-card exp">
            <label class="sw"><input type="checkbox" [checked]="hasExpiry()" (change)="hasExpiry.set($any($event.target).checked)" /> <span><b>Expiry date</b><small>Policies, licences, subscriptions: get reminded before it ends</small></span></label>
            @if (hasExpiry()) {
              <div class="nx-field"><label for="lf-exp">Expires on</label>
                <input id="lf-exp" type="date" [value]="expiry()" (input)="expiry.set($any($event.target).value)" (blur)="touch('expiry')" />
                @if (show('expiry') && expiryError(); as m) { <span class="err">{{ m }}</span> }</div>
              <label class="sw"><input type="checkbox" [checked]="remindersOn()" (change)="remindersOn.set($any($event.target).checked)" /> <span>Remind me</span></label>
              @if (remindersOn()) {
                <div class="days" role="group" aria-label="Remind before the expiry date">
                  @for (d of reminderChoices; track d) {
                    <button type="button" class="chip" [class.on]="reminderDays().includes(d)" [attr.aria-pressed]="reminderDays().includes(d)" (click)="toggleDay(d)">{{ d === 0 ? 'On the day' : d + ' days before' }}</button>
                  }
                </div>
              }
            }
          </section>

          <div class="flags">
            <label><input type="checkbox" [checked]="favorite()" (change)="favorite.set($any($event.target).checked)" /> <ion-icon name="star-outline"></ion-icon> Favorite</label>
            <label><input type="checkbox" [checked]="important()" (change)="important.set($any($event.target).checked)" /> <ion-icon name="alert-circle-outline"></ion-icon> Important</label>
            <label><input type="checkbox" [checked]="pinned()" (change)="pinned.set($any($event.target).checked)" /> <ion-icon name="pin-outline"></ion-icon> Pin to top</label>
            @if (!id()) { <label><input type="checkbox" [checked]="quick()" (change)="quick.set($any($event.target).checked)" /> <ion-icon name="home-outline"></ion-icon> Show on Home</label> }
          </div>

          <div class="nx-field">
            <label for="lf-notes">Personal notes</label>
            <textarea id="lf-notes" rows="2" maxlength="2000" [value]="notes()" (input)="notes.set($any($event.target).value)"></textarea>
          </div>

          <button class="nx-btn" type="submit" [disabled]="busy()">{{ busy() ? 'Saving…' : id() ? 'Save changes' : 'Save' }}</button>
        </form>
      </main>

      @if (picking()) {
        <div class="back" slot="fixed" (click)="picking.set(false)" aria-hidden="true"></div>
        <section class="sheet" slot="fixed" role="dialog" aria-modal="true" [attr.aria-label]="source() === 'gmail' ? 'Pick an email' : 'Pick an SMS'">
          <header><b>{{ source() === 'gmail' ? 'Your synced emails' : 'Your imported SMS' }}</b>
            <button class="nx-icon-btn" type="button" (click)="picking.set(false)" aria-label="Close"><ion-icon name="close"></ion-icon></button></header>
          <div class="nx-field q"><input type="search" placeholder="Search" [value]="pickQuery()" (input)="pickQuery.set($any($event.target).value)" aria-label="Search messages" /></div>
          <div class="plist">
            @for (m of pickList(); track m.id) {
              <button type="button" class="pm" (click)="pick(m)">
                <b>{{ m.subject || m.sender }}</b>
                <small>{{ m.sender }} · {{ date(m.received_at) }}</small>
                <span>{{ m.snippet }}</span>
              </button>
            } @empty {
              <p class="nx-muted empty">{{ source() === 'gmail' ? 'No synced emails. Connect Gmail in Settings → Connected accounts (read-only), or paste the Gmail link above.' : 'No imported SMS. Paste the message text above instead.' }}</p>
            }
          </div>
        </section>
      }
    </ion-content>
  `,
  styles: `
    .sources, .days { display: flex; gap: 8px; flex-wrap: wrap; }
    .chip { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); border-radius: 999px; padding: 6px 12px; font: 500 12.5px var(--nx-font-body); cursor: pointer; }
    .chip.on { border-color: var(--nx-primary); background: var(--nx-primary-soft); color: var(--nx-primary); }
    .pick { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 10px; border: 1.5px dashed var(--nx-primary); border-radius: 14px; background: var(--nx-primary-soft); color: var(--nx-primary); font: 600 13.5px var(--nx-font-body); cursor: pointer; }
    .req { color: var(--nx-danger); margin-left: 2px; }
    .ok { display: inline-flex; gap: 6px; align-items: center; font-size: 12px; color: var(--nx-success); }
    .hint { display: inline-flex; gap: 6px; align-items: center; font-size: 11.5px; color: var(--nx-muted); }
    .lbl { font-size: 13px; font-weight: 600; color: var(--nx-muted); }
    .icons { display: flex; flex-wrap: wrap; gap: 6px; }
    .ico { width: 40px; height: 40px; border-radius: 12px; border: 1.5px solid var(--nx-line); background: var(--nx-surface); color: var(--nx-ink); display: grid; place-items: center; font-size: 19px; cursor: pointer; }
    .ico.on { border-color: var(--nx-primary); color: var(--nx-primary); background: var(--nx-primary-soft); }
    .exp { display: flex; flex-direction: column; gap: 10px; }
    .sw { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; }
    .sw input { margin-top: 3px; }
    .sw span { display: flex; flex-direction: column; }
    .sw small { font-size: 12px; color: var(--nx-muted); }
    .flags { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 14px; }
    .flags label { display: inline-flex; gap: 6px; align-items: center; }
    .flags ion-icon { color: var(--nx-primary); }
    .back { position: fixed; inset: 0; z-index: 900; background: rgba(12, 10, 30, .45); }
    .sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 901; max-height: 80vh; display: flex; flex-direction: column; gap: 10px; background: var(--nx-surface); color: var(--nx-ink); border-radius: 22px 22px 0 0; padding: 14px 16px calc(16px + env(safe-area-inset-bottom, 0px)); max-width: 640px; margin: 0 auto; }
    .sheet header { display: flex; align-items: center; gap: 8px; }
    .sheet header b { flex: 1; font: 600 16px var(--nx-font-display); }
    .q input { padding: 9px 12px; font-size: 14px; }
    .plist { overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
    .pm { display: flex; flex-direction: column; gap: 2px; text-align: left; padding: 10px 12px; border: 1px solid var(--nx-line); border-radius: 14px; background: var(--nx-surface); color: var(--nx-ink); font: inherit; cursor: pointer; }
    .pm b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pm small { font-size: 11.5px; color: var(--nx-muted); }
    .pm span { font-size: 12.5px; opacity: .8; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .empty { font-size: 13px; padding: 8px 2px; }
  `,
})
export class LinkFormPage implements OnInit {
  readonly svc = inject(SmartLinksService);
  private readonly toast = inject(ToastService);
  private readonly nav = inject(NavController);
  private readonly router = inject(Router);

  /** Route param when editing. */
  readonly id = input<string>();
  /** Query params when adding (?source=drive&url=…). */
  readonly sourceParam = input<string | undefined>(undefined, { alias: 'source' });
  readonly urlParam = input<string | undefined>(undefined, { alias: 'url' });

  readonly sources = LINK_SOURCES;
  readonly sourceKeys = LINK_SOURCE_KEYS;
  readonly driveKinds = DRIVE_KINDS;
  readonly icons = LINK_ICONS;
  readonly reminderChoices = REMINDER_DAY_CHOICES;

  readonly source = signal<SmartLinkSource>('website');
  readonly url = signal('');
  readonly title = signal('');
  readonly message = signal('');
  readonly sender = signal('');
  readonly contact = signal('');
  readonly docDate = signal('');
  readonly reference = signal('');
  readonly externalId = signal<string | null>(null);
  readonly description = signal('');
  readonly categoryId = signal('');
  readonly tags = signal('');
  readonly icon = signal('');
  readonly hasExpiry = signal(false);
  readonly expiry = signal('');
  readonly remindersOn = signal(true);
  readonly reminderDays = signal<number[]>([30, 7, 1]);
  readonly favorite = signal(false);
  readonly important = signal(false);
  readonly pinned = signal(false);
  readonly quick = signal(false);
  readonly notes = signal('');
  readonly busy = signal(false);
  private readonly touched = signal<ReadonlySet<string>>(new Set());
  private readonly submitted = signal(false);
  private originalExpiry: IsoDate | null = null;

  readonly picking = signal(false);
  readonly pickQuery = signal('');

  readonly meta = computed(() => LINK_SOURCES[this.source()]);
  readonly normalized = computed(() => normalizeUrl(this.url()));
  readonly drive = computed(() => (this.source() === 'drive' && this.normalized() ? parseDriveUrl(this.normalized()!) : null));
  readonly urlRequired = computed(() => this.source() === 'drive' || this.source() === 'website');
  readonly urlLabel = computed(() => ({ drive: 'Google Drive link', gmail: 'Gmail link', website: 'Website address', document: 'Document link' })[this.source() as 'drive'] ?? 'Link');
  readonly urlPlaceholder = computed(
    () => ({ drive: 'https://drive.google.com/file/d/…', gmail: 'https://mail.google.com/mail/u/0/#inbox/…', website: 'https://www.onlinesbi.sbi', document: 'https://… (optional)' })[this.source() as 'drive'] ?? '',
  );

  readonly urlError = computed(() => {
    const raw = this.url().trim();
    if (!raw) return this.urlRequired() ? 'Enter the link' : null;
    const u = this.normalized();
    if (!u) return 'Enter a valid web address starting with https://';
    if (this.source() === 'drive' && !parseDriveUrl(u)) return 'This is not a Google Drive, Docs, Sheets or Slides link';
    if (this.source() === 'gmail' && hostOf(u) !== 'mail.google.com') return 'Paste a link that starts with https://mail.google.com';
    if (this.svc.duplicateOf(this.source(), u, this.id())) return 'This link is already saved';
    return null;
  });
  readonly titleError = computed(() => (!this.title().trim() ? 'Enter a title' : isOtpText(this.title()) ? 'OTPs and verification codes are not saved' : null));
  readonly messageError = computed(() => {
    if (this.source() !== 'sms' && this.source() !== 'whatsapp') return null;
    if (!this.message().trim()) return 'Enter the message text';
    if (isOtpText(this.message())) return 'This looks like an OTP or verification code. For your safety, it is not saved.';
    return null;
  });
  readonly expiryError = computed(() => (this.hasExpiry() && !/^\d{4}-\d{2}-\d{2}$/.test(this.expiry()) ? 'Pick the expiry date' : null));
  readonly valid = computed(() => !this.urlError() && !this.titleError() && !this.messageError() && !this.expiryError());

  readonly pickList = computed(() => {
    const list = this.source() === 'gmail' ? this.svc.syncedEmails() : this.svc.syncedSms();
    const q = this.pickQuery().trim().toLowerCase();
    return (q ? list.filter((m) => `${m.subject} ${m.sender} ${m.snippet}`.toLowerCase().includes(q)) : list).slice(0, 80);
  });

  ngOnInit(): void {
    void this.svc.load().then(() => this.fill());
    if (!this.id()) {
      if (isLinkSource(this.sourceParam())) this.source.set(this.sourceParam() as SmartLinkSource);
      const prefill = (this.router.getCurrentNavigation()?.extras.state ?? history.state) as Prefill | null;
      if (this.urlParam()) this.url.set(this.urlParam()!);
      if (prefill?.url) this.url.set(prefill.url);
      if (prefill?.text) {
        this.message.set(prefill.text.slice(0, 5000));
        if (this.source() !== 'whatsapp') this.source.set('sms');
      }
      if (this.url()) this.autoTitle();
    }
  }

  /** Editing: load the saved values once the links are loaded. */
  private fill(): void {
    const l = this.id() ? this.svc.link(this.id()!) : null;
    if (!l) return;
    this.source.set(l.source_type);
    this.url.set(l.original_url ?? '');
    this.title.set(l.title);
    this.message.set(l.message_content ?? '');
    this.sender.set(l.sender_name ?? '');
    this.contact.set(l.contact_name ?? '');
    this.docDate.set(l.document_date ?? '');
    this.reference.set(l.source_type === 'document' ? (l.external_reference_id ?? '') : '');
    this.externalId.set(l.external_reference_id);
    this.description.set(l.description);
    this.categoryId.set(l.category_id ?? '');
    this.tags.set(l.tags.join(', '));
    this.icon.set(l.icon ?? '');
    this.hasExpiry.set(!!l.expiry_date);
    this.expiry.set(l.expiry_date ?? '');
    this.originalExpiry = l.expiry_date;
    this.remindersOn.set(l.reminders_on);
    this.reminderDays.set([...l.reminder_days]);
    this.favorite.set(l.is_favorite);
    this.important.set(l.is_important);
    this.pinned.set(l.is_pinned);
    this.notes.set(l.notes);
  }

  touch(f: string): void {
    this.touched.update((s) => new Set([...s, f]));
  }
  show(f: string): boolean {
    return this.submitted() || this.touched().has(f);
  }

  /** Suggests a title from the link (website name / Drive file type) when none is typed yet. */
  autoTitle(): void {
    if (this.title().trim()) return;
    const u = this.normalized();
    if (!u) return;
    const d = this.source() === 'drive' ? parseDriveUrl(u) : null;
    if (d) this.title.set(DRIVE_KINDS[d.kind].label);
    else if (this.source() === 'website') this.title.set(hostOf(u));
  }

  toggleDay(d: number): void {
    this.reminderDays.update((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort((a, b) => b - a)));
  }

  async openPicker(): Promise<void> {
    this.pickQuery.set('');
    this.picking.set(true);
    await this.svc.loadMessages().catch(() => undefined);
  }

  pick(m: Message): void {
    if (this.source() === 'gmail') {
      this.url.set(this.svc.gmailLinkFor(m) ?? '');
      this.title.set(m.subject || `Email from ${m.sender}`);
      this.description.set(m.snippet.slice(0, 300));
      this.externalId.set(m.external_id);
    } else {
      this.message.set(m.snippet);
      if (!this.title().trim()) this.title.set(m.subject || `SMS from ${m.sender}`);
    }
    this.sender.set(m.sender);
    this.docDate.set(m.received_at.slice(0, 10));
    this.picking.set(false);
  }

  async save(): Promise<void> {
    this.submitted.set(true);
    if (!this.valid()) {
      await this.toast.show('Please check the highlighted fields', 'error');
      return;
    }
    const s = this.source();
    const u = this.normalized();
    const drive = s === 'drive' && u ? parseDriveUrl(u) : null;
    const withText = s === 'sms' || s === 'whatsapp';
    const row: NewSmartLink = {
      title: this.title().trim().slice(0, 200),
      source_type: s,
      original_url: withText ? null : u,
      external_reference_id: drive?.id ?? (s === 'gmail' ? (u ? parseGmailUrl(u) : null) ?? this.externalId() : s === 'document' ? this.reference().trim() || null : null),
      mime_type: drive ? DRIVE_KINDS[drive.kind].mime : null,
      description: this.description().trim(),
      category_id: this.categoryId() || null,
      tags: parseTags(this.tags()),
      sender_name: s === 'gmail' || s === 'sms' ? this.sender().trim() || null : null,
      contact_name: s === 'whatsapp' ? this.contact().trim() || null : null,
      message_content: withText ? this.message().trim() : null,
      notes: this.notes().trim(),
      icon: (s === 'website' || s === 'document') && this.icon() ? this.icon() : null,
      document_date: this.docDate() || null,
      expiry_date: this.hasExpiry() ? this.expiry() : null,
      reminder_days: this.reminderDays(),
      reminders_on: this.remindersOn(),
      is_favorite: this.favorite(),
      is_important: this.important(),
      is_pinned: this.pinned(),
    };
    this.busy.set(true);
    try {
      if (this.id()) {
        const cur = this.svc.link(this.id()!);
        // Changing the expiry date of a dated item keeps the old date in its history.
        if (cur && this.originalExpiry && row.expiry_date && row.expiry_date !== this.originalExpiry && row.expiry_date > this.originalExpiry) {
          await this.svc.renew(cur, row.expiry_date);
        }
        await this.svc.update(this.id()!, row);
        await this.toast.show('Saved', 'success');
        this.nav.back();
      } else {
        const saved = await this.svc.add({ ...row, quick_access_order: null });
        if (this.quick()) await this.svc.setQuickAccess(saved, true);
        await this.toast.show(`${LINK_SOURCES[s].label} saved`, 'success');
        await this.nav.navigateForward(['/links', saved.id], { replaceUrl: true });
      }
    } catch (e) {
      await this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  date(iso: string): string {
    return shortDate(iso);
  }

  today(): IsoDate {
    return toIsoDate(new Date());
  }
}
