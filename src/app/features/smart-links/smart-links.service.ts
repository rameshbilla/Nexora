import { computed, inject, Injectable, signal } from '@angular/core';
import { DataError } from '../../core/data/data-gateway';
import { shareText } from '../../core/native/file-export';
import { DataStore } from '../../core/state/data-store';
import { toIsoDate } from '../../shared/domain/dates';
import {
  categoryById,
  DEFAULT_LINK_CATEGORIES,
  expiringLinks,
  gmailUrlFor,
  isOtpText,
  LINK_SOURCE_KEYS,
  linkShareText,
  openUrlOf,
  searchText,
} from '../../shared/domain/smart-links';
import { IsoDate, Message, NewRow, SmartLink, SmartLinkCategory, SmartLinkSource, TileColor } from '../../shared/models/domain';
import { CalendarService } from '../calendar/calendar.service';

export type NewSmartLink = Omit<NewRow<'smart_links'>, 'last_accessed_at' | 'access_count' | 'expiry_history' | 'quick_access_order'> &
  Partial<Pick<NewRow<'smart_links'>, 'quick_access_order'>>;

/** What to do with a removed category's links. */
export type CategoryRemoval = { moveTo: string | null } | 'keep';

/**
 * Smart Links: saved references to Drive files, emails, messages, websites and documents.
 * Data lives in `smart_links` / `smart_link_categories` (RLS: owner only) and is cached in the
 * phone's encrypted database like every other table, so it opens offline.
 */
@Injectable({ providedIn: 'root' })
export class SmartLinksService {
  private readonly store = inject(DataStore);
  private readonly calendar = inject(CalendarService);

  readonly loading = computed(() => this.store.smartLinks.loading());
  readonly error = computed(() => this.store.smartLinks.error() ?? this.store.smartLinkCategories.error());

  readonly links = computed(() => this.store.smartLinks.items().filter((l) => !l.deleted_at));
  /** Live categories, in their order. */
  readonly categories = computed(() => this.store.smartLinkCategories.items().filter((c) => !c.deleted_at));
  /** Every category, removed ones too (a link may keep a removed category's name). */
  private readonly allCategories = computed(() => categoryById(this.store.smartLinkCategories.items()));

  /** Search text per link, built once per change so typing stays fast with many links. */
  private readonly index = computed(() => {
    const cats = this.allCategories();
    return new Map(this.links().map((l) => [l.id, searchText(l, cats.get(l.category_id ?? '')?.name ?? '')]));
  });
  readonly textOf = (l: SmartLink) => this.index().get(l.id) ?? '';

  readonly counts = computed(() => {
    const list = this.links();
    const bySource = Object.fromEntries(LINK_SOURCE_KEYS.map((k) => [k, 0])) as Record<SmartLinkSource, number>;
    for (const l of list) bySource[l.source_type]++;
    return {
      all: list.length,
      ...bySource,
      favorites: list.filter((l) => l.is_favorite).length,
      important: list.filter((l) => l.is_important).length,
      pinned: list.filter((l) => l.is_pinned).length,
      recent: list.filter((l) => l.last_accessed_at).length,
      expiring: list.filter((l) => l.expiry_date).length,
    };
  });

  readonly recent = computed(() =>
    this.links()
      .filter((l) => l.last_accessed_at)
      .sort((a, b) => b.last_accessed_at!.localeCompare(a.last_accessed_at!)),
  );
  readonly expiring = computed(() => expiringLinks(this.links()));
  /** Home → My Quick Access, in the user's order. */
  readonly quickAccess = computed(() =>
    this.links()
      .filter((l) => l.quick_access_order !== null)
      .sort((a, b) => a.quick_access_order! - b.quick_access_order!),
  );

  /** Tags in use, most used first. */
  readonly tags = computed(() => {
    const m = new Map<string, number>();
    for (const l of this.links()) for (const t of l.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => ({ tag, count }));
  });

  private seeding: Promise<void> | null = null;

  async load(force = false): Promise<void> {
    await Promise.all([this.store.smartLinks.load(force), this.store.smartLinkCategories.load(force)]);
    await this.ensureCategories();
  }

  link(id: string): SmartLink | undefined {
    return this.links().find((l) => l.id === id) ?? this.store.smartLinks.byId(id);
  }

  category(id: string | null): SmartLinkCategory | null {
    return id ? (this.allCategories().get(id) ?? null) : null;
  }

  categoryCount(id: string): number {
    return this.links().filter((l) => l.category_id === id).length;
  }

  /** Creates the default categories once (the first time Smart Links opens for this user). */
  private ensureCategories(): Promise<void> {
    const col = this.store.smartLinkCategories;
    if (col.status() !== 'ready' || col.items().length) return Promise.resolve();
    this.seeding ??= (async () => {
      let order = 10;
      for (const c of DEFAULT_LINK_CATEGORIES) {
        await col.add({ name: c.name, icon: c.icon, color: c.color, sort_order: order }).catch(() => undefined);
        order += 10;
      }
    })().finally(() => (this.seeding = null));
    return this.seeding;
  }

  // ---------------------------------------------------------------- links

  /** A saved link with the same source and URL (the database also refuses a second copy). */
  duplicateOf(source: SmartLinkSource, url: string | null, exceptId?: string): SmartLink | null {
    if (!url) return null;
    return this.links().find((l) => l.id !== exceptId && l.source_type === source && l.original_url === url) ?? null;
  }

  async add(row: NewSmartLink): Promise<SmartLink> {
    this.guard(row);
    if (this.duplicateOf(row.source_type, row.original_url)) throw new DataError('This link is already saved.', 'conflict');
    const saved = await this.store.smartLinks.add({ ...row, expiry_history: [], quick_access_order: row.quick_access_order ?? null, last_accessed_at: null, access_count: 0 });
    if (saved.expiry_date) await this.reschedule();
    return saved;
  }

  async update(id: string, patch: Partial<NewSmartLink>): Promise<SmartLink> {
    const cur = this.link(id);
    this.guard({ ...cur, ...patch } as NewSmartLink);
    if (cur && patch.original_url !== undefined && this.duplicateOf(patch.source_type ?? cur.source_type, patch.original_url, id)) {
      throw new DataError('This link is already saved.', 'conflict');
    }
    const saved = await this.store.smartLinks.patch(id, patch);
    if (patch.expiry_date !== undefined || patch.reminder_days !== undefined || patch.reminders_on !== undefined || patch.title !== undefined) await this.reschedule();
    return saved;
  }

  async remove(id: string): Promise<void> {
    const had = !!this.link(id)?.expiry_date;
    await this.store.smartLinks.remove(id);
    if (had) await this.reschedule();
  }

  toggle(l: SmartLink, flag: 'is_favorite' | 'is_important' | 'is_pinned'): Promise<SmartLink> {
    return this.store.smartLinks.patch(l.id, { [flag]: !l[flag] });
  }

  /**
   * Opens the original (Drive, Gmail, the website, a WhatsApp chat) in its app or the browser
   * and records the visit. Returns false when the link has only saved text.
   */
  async open(l: SmartLink): Promise<boolean> {
    const url = openUrlOf(l);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    await this.touch(l);
    return !!url;
  }

  /**
   * Shares an item through the phone's share sheet (WhatsApp, Gmail, SMS…): its title and link
   * or saved message. Returns 'copied' where there is no share sheet (the text is on the clipboard),
   * null when the user closed the sheet.
   */
  async share(l: SmartLink): Promise<'shared' | 'copied' | null> {
    try {
      return await shareText(l.title, linkShareText(l));
    } catch {
      return null; // share sheet closed
    }
  }

  /** Records a visit (also when the saved text is viewed). */
  touch(l: SmartLink): Promise<unknown> {
    return this.store.smartLinks.patch(l.id, { last_accessed_at: new Date().toISOString(), access_count: (l.access_count ?? 0) + 1 }).catch(() => undefined);
  }

  /** Forgets when links were opened. The links stay. */
  async clearHistory(): Promise<number> {
    const list = this.links().filter((l) => l.last_accessed_at || l.access_count);
    for (const l of list) await this.store.smartLinks.patch(l.id, { last_accessed_at: null, access_count: 0 });
    return list.length;
  }

  /** New expiry date after renewing; the old one is kept in the history (and on the calendar). */
  async renew(l: SmartLink, next: IsoDate): Promise<void> {
    const history = l.expiry_date && !l.expiry_history.includes(l.expiry_date) ? [...l.expiry_history, l.expiry_date].sort() : l.expiry_history;
    await this.store.smartLinks.patch(l.id, { expiry_date: next, expiry_history: history });
    await this.reschedule();
  }

  // ---------------------------------------------------------------- quick access

  async setQuickAccess(l: SmartLink, on: boolean): Promise<void> {
    if (!on) {
      await this.store.smartLinks.patch(l.id, { quick_access_order: null });
      return;
    }
    if (l.quick_access_order !== null) return;
    const last = Math.max(0, ...this.quickAccess().map((x) => x.quick_access_order ?? 0));
    await this.store.smartLinks.patch(l.id, { quick_access_order: last + 1 });
  }

  /** Moves a Quick Access item up (-1) or down (+1). */
  async moveQuick(l: SmartLink, dir: -1 | 1): Promise<void> {
    const list = this.quickAccess();
    const i = list.findIndex((x) => x.id === l.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const order = list.map((x) => x.id);
    [order[i], order[j]] = [order[j], order[i]];
    // Renumber 1..n so the order stays clean.
    for (const [n, id] of order.entries()) {
      const cur = list.find((x) => x.id === id)!;
      if (cur.quick_access_order !== n + 1) await this.store.smartLinks.patch(id, { quick_access_order: n + 1 });
    }
  }

  // ---------------------------------------------------------------- categories

  async addCategory(name: string, icon = 'folder-outline', color: TileColor = 'blue'): Promise<SmartLinkCategory> {
    const n = name.trim();
    if (!n) throw new DataError('Enter a category name.', 'validation');
    if (this.categories().some((c) => c.name.toLowerCase() === n.toLowerCase())) throw new DataError('A category with this name already exists.', 'conflict');
    const last = Math.max(0, ...this.categories().map((c) => c.sort_order));
    return this.store.smartLinkCategories.add({ name: n.slice(0, 40), icon, color, sort_order: last + 10 });
  }

  async updateCategory(id: string, patch: Partial<Pick<SmartLinkCategory, 'name' | 'icon' | 'color'>>): Promise<void> {
    if (patch.name !== undefined) {
      const n = patch.name.trim();
      if (!n) throw new DataError('Enter a category name.', 'validation');
      if (this.categories().some((c) => c.id !== id && c.name.toLowerCase() === n.toLowerCase())) throw new DataError('A category with this name already exists.', 'conflict');
      patch = { ...patch, name: n.slice(0, 40) };
    }
    await this.store.smartLinkCategories.patch(id, patch);
  }

  /**
   * Removes a category. Its links are never deleted: they move to another category (or to none),
   * or keep showing the removed category's name ('keep').
   */
  async removeCategory(id: string, how: CategoryRemoval): Promise<void> {
    if (how !== 'keep') {
      for (const l of this.links().filter((x) => x.category_id === id)) await this.store.smartLinks.patch(l.id, { category_id: how.moveTo });
    }
    await this.store.smartLinkCategories.patch(id, { deleted_at: new Date().toISOString() } as Partial<NewRow<'smart_link_categories'>>);
  }

  // ---------------------------------------------------------------- pick from synced messages

  /** Emails already synced from the user's connected Gmail (read-only), newest first, no OTPs. */
  readonly syncedEmails = computed(() =>
    this.store.messages
      .items()
      .filter((m) => m.channel === 'email' && !m.deleted_at && m.category !== 'otp' && !isOtpText(`${m.subject} ${m.snippet}`))
      .slice(0, 300),
  );

  /** SMS already imported by the Messages feature (no new permission), newest first, no OTPs. */
  readonly syncedSms = computed(() =>
    this.store.messages
      .items()
      .filter((m) => m.channel !== 'email' && !m.deleted_at && m.category !== 'otp' && !isOtpText(m.snippet))
      .slice(0, 300),
  );

  loadMessages(): Promise<unknown> {
    return Promise.all([this.store.messages.load(), this.store.accounts.load()]);
  }

  /** Gmail link for a synced email (opens in the right Google account). */
  gmailLinkFor(m: Message): string | null {
    const acct = this.store.accounts.items().find((a) => a.id === m.connected_account_id);
    if (acct && acct.provider !== 'gmail') return null;
    return gmailUrlFor(m.external_id, acct?.display_label ?? null);
  }

  // ---------------------------------------------------------------- helpers

  /** OTPs are never stored, whatever the source. */
  private guard(row: Partial<NewSmartLink>): void {
    if (isOtpText(row.message_content) || isOtpText(row.title)) {
      throw new DataError('This looks like an OTP or verification code. For your safety, Nexora does not save those.', 'validation');
    }
  }

  private reschedule(): Promise<unknown> {
    return this.calendar.scheduleNotifications().catch(() => 0);
  }

  today(): IsoDate {
    return toIsoDate(new Date());
  }
}
