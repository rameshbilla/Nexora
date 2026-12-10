import { computed, inject, Injectable, signal } from '@angular/core';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { SmsImportService } from './sms-import.service';
import { MESSAGE_CATEGORIES, MESSAGE_CATEGORY_ORDER } from '../../shared/domain/catalog';
import { newestFirst } from '../../shared/domain/dates';
import { isOtpExpired } from '../../shared/domain/otp';
import { isMoneyMessage } from '../../shared/domain/message-relevance';
import { amountsIn, searchAmount } from '../../shared/domain/amount-search';
import { Message, MessageCategorySlug, MessageChannel } from '../../shared/models/domain';

export type ChannelFilter = 'all' | 'email' | 'sms';

/** Route slug of the group that holds non-transaction messages (not a stored category). */
export const OTHER_GROUP = 'other';
export const OTHER_GROUP_META = { label: 'Other messages', icon: 'chatbubble-ellipses-outline', color: 'teal' } as const;
/** Every message (except spam), newest first: the place to find something that just arrived. */
export const ALL_GROUP = 'all';
export const ALL_GROUP_META = { label: 'All messages', icon: 'albums-outline', color: 'blue' } as const;
export type MessageGroup = MessageCategorySlug | typeof OTHER_GROUP | typeof ALL_GROUP;

export interface CategorySummary {
  slug: MessageCategorySlug;
  label: string;
  icon: string;
  color: string;
  total: number;
  unread: number;
  subtitle: string;
}

@Injectable({ providedIn: 'root' })
export class MessagesService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);

  readonly channel = signal<ChannelFilter>('all');
  /** Per-mailbox inbox filter; null shows every connected account. */
  readonly account = signal<string | null>(null);
  readonly accounts = computed(() => this.store.accounts.items().filter((a) => a.status !== 'disconnected'));
  readonly loading = computed(() => this.store.messages.loading());
  readonly error = this.store.messages.error;

  /** Every message for the chosen source / mailbox, newest first (money and other). */
  readonly all = computed(() => {
    const ch = this.channel();
    const acc = this.account();
    const list = this.store.messages
      .items()
      .filter(
        (m) =>
          !m.is_archived &&
          (ch === 'all' || (ch === 'sms' ? m.channel !== 'email' : m.channel === 'email')) &&
          (acc === null || m.connected_account_id === acc),
      );
    return newestFirst(list, (m) => m.received_at);
  });

  /** Transactions, reminders and account updates: shown in their categories. */
  readonly visible = computed(() => this.all().filter((m) => isMoneyMessage(m)));

  /** Promotions, service and other non-transaction messages: shown together in "Other messages". */
  readonly others = computed(() => this.all().filter((m) => m.category !== 'spam' && m.category !== 'personal' && !isMoneyMessage(m)));

  /** Spam (marked by the classifier or the user). */
  private readonly spam = computed(() => this.all().filter((m) => m.category === 'spam'));

  /** Messages from people (SMS from phone numbers): their own "Personal" group. */
  private readonly personal = computed(() => this.all().filter((m) => m.category === 'personal'));

  readonly activeOtps = computed(() => {
    const now = new Date();
    return newestFirst(
      this.store.otpCodes.items().filter((o) => !isOtpExpired(o.expires_at, now)),
      (o) => o.received_at,
    );
  });

  /** Rows for the Messages screen: one per category that has messages, unread count first. */
  readonly categories = computed<CategorySummary[]>(() => {
    const msgs = [...this.visible().filter((m) => m.category !== 'personal'), ...this.personal(), ...this.spam()];
    return MESSAGE_CATEGORY_ORDER.map((slug) => {
      const meta = MESSAGE_CATEGORIES[slug];
      const inCat = msgs.filter((m) => m.category === slug);
      const unread = inCat.filter((m) => !m.is_read).length;
      let subtitle = unread ? `${unread} new` : `${inCat.length} messages`;
      if (slug === 'important') subtitle = unread ? `${unread} unread` : 'All read';
      if (slug === 'otp') subtitle = '(Auto delete in 2 days)';
      if (slug === 'spam') subtitle = String(inCat.length);
      return { slug, label: meta.label, icon: meta.icon, color: meta.color, total: inCat.length, unread: slug === 'spam' ? 0 : unread, subtitle };
    }).filter((c) => c.total > 0 || c.slug === 'important' || c.slug === 'otp');
  });

  /** Everything except spam, newest first. */
  readonly everything = computed(() => this.all().filter((m) => m.category !== 'spam'));

  /** The "All messages" row. */
  readonly allSummary = computed(() => {
    const list = this.everything();
    const unread = list.filter((m) => !m.is_read).length;
    const latest = list[0];
    return { total: list.length, unread, latest };
  });

  /** The "Other messages" row: everything that is not a transaction, reminder or account update. */
  readonly otherSummary = computed(() => {
    const list = this.others();
    const unread = list.filter((m) => !m.is_read).length;
    return { total: list.length, unread, subtitle: unread ? `${unread} new · not transactions` : `${list.length} messages · not transactions` };
  });

  readonly unreadTotal = computed(() => this.visible().filter((m) => !m.is_read && m.category !== 'spam').length);

  load(force = false) {
    return Promise.all([this.store.messages.load(force), this.store.otpCodes.load(force), this.store.accounts.load(force)]);
  }

  private readonly sms = inject(SmsImportService);
  private readonly _refreshing = signal(false);
  readonly refreshing = this._refreshing.asReadonly();

  /** Refresh button: reads new SMS from the phone's inbox, then reloads the list from the server. Returns new SMS count. */
  async refresh(): Promise<number> {
    if (this._refreshing()) return 0;
    this._refreshing.set(true);
    try {
      const r = this.sms.available() ? await this.sms.importNew().catch(() => null) : null;
      await this.load(true);
      return r?.messages ?? 0;
    } finally {
      this._refreshing.set(false);
    }
  }

  inCategory(slug: MessageGroup): Message[] {
    if (slug === ALL_GROUP) return this.everything();
    if (slug === OTHER_GROUP) return this.others();
    if (slug === 'spam') return this.spam();
    if (slug === 'personal') return this.personal();
    return this.visible().filter((m) => m.category === slug);
  }

  search(term: string): Message[] {
    const t = term.trim().toLowerCase();
    const amt = searchAmount(t);
    if (amt !== null) return this.all().filter((m) => amountsIn(`${m.subject} ${m.snippet}`).includes(amt)).slice(0, 50);
    if (t.length < 2) return [];
    const hits = this.all().filter((m) => `${m.sender} ${m.subject} ${m.snippet}`.toLowerCase().includes(t));
    return newestFirst(hits, (m) => m.received_at).slice(0, 50);
  }

  byId(id: string) {
    return this.store.messages.byId(id);
  }

  markRead(m: Message) {
    return m.is_read ? Promise.resolve(m) : this.store.messages.patch(m.id, { is_read: true });
  }

  /** User correction of an AI classification. Stored with category_source 'user' so it is never overwritten. */
  reclassify(m: Message, category: MessageCategorySlug) {
    return this.store.messages.patch(m.id, { category, category_source: 'user', is_important: category === 'important' });
  }

  archive(m: Message) {
    return this.store.messages.patch(m.id, { is_archived: true });
  }

  // ------------------------------------------------------------ delete / recycle bin

  /** Messages in the recycle bin (deleted, kept 30 days, then removed by the server). */
  readonly deleted = signal<Message[]>([]);
  readonly binLoading = signal(false);

  /** Moves a message to the recycle bin. */
  async delete(m: Message): Promise<void> {
    await this.store.messages.remove(m.id);
    this.deleted.update((list) => [{ ...m, deleted_at: new Date().toISOString() }, ...list.filter((x) => x.id !== m.id)]);
  }

  async loadBin(): Promise<void> {
    this.binLoading.set(true);
    try {
      // A limit keeps this read out of the offline cache of live messages.
      const rows = await this.gateway.list('messages', { includeDeleted: true, orderBy: 'received_at', limit: 5000 });
      this.deleted.set(rows.filter((m) => !!m.deleted_at).sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? '')));
    } finally {
      this.binLoading.set(false);
    }
  }

  async restore(m: Message): Promise<void> {
    await this.gateway.updateRow('messages', m.id, { deleted_at: null });
    this.deleted.update((list) => list.filter((x) => x.id !== m.id));
    await this.store.messages.load(true);
  }

  /** Deletes for good (the message cannot be restored). */
  async deleteForever(m: Message): Promise<void> {
    await this.gateway.deleteRow('messages', m.id);
    this.deleted.update((list) => list.filter((x) => x.id !== m.id));
  }

  async emptyBin(): Promise<number> {
    const all = this.deleted();
    let n = 0;
    for (const m of all) {
      try {
        await this.gateway.deleteRow('messages', m.id);
        n++;
      } catch {
        /* keep the rest; try again later */
      }
    }
    await this.loadBin();
    return n;
  }

  // ------------------------------------------------------------ swipe to next / previous

  /** The list the user opened a message from, so the detail screen can swipe through it. */
  readonly navIds = signal<string[]>([]);
  /** Where the list came from, for the detail screen header ("Banking · 3 of 25"). */
  readonly navLabel = signal('');
  /** Side the next message card slides in from after a swipe (read once by the new screen). */
  readonly enterFrom = signal<'left' | 'right' | null>(null);

  setNav(ids: string[], label: string): void {
    this.navIds.set(ids);
    this.navLabel.set(label);
  }

  /** Text search within a list of messages (sender, subject, text). */
  filter(list: readonly Message[], term: string): Message[] {
    const amt = searchAmount(term);
    if (amt !== null) return list.filter((m) => amountsIn(`${m.subject} ${m.snippet}`).includes(amt));
    const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [...list];
    return list.filter((m) => {
      const hay = `${m.sender} ${m.subject} ${m.snippet}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  channelLabel(c: MessageChannel): string {
    return c === 'email' ? 'Email' : c === 'sms' ? 'SMS' : 'Shared';
  }
}
