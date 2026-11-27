import { computed, inject, Injectable, signal } from '@angular/core';
import { DataStore } from '../../core/state/data-store';
import { MESSAGE_CATEGORIES, MESSAGE_CATEGORY_ORDER } from '../../shared/domain/catalog';
import { isOtpExpired } from '../../shared/domain/otp';
import { Message, MessageCategorySlug, MessageChannel } from '../../shared/models/domain';

export type ChannelFilter = 'all' | 'email' | 'sms';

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

  readonly channel = signal<ChannelFilter>('all');
  /** Per-mailbox inbox filter; null shows every connected account. */
  readonly account = signal<string | null>(null);
  readonly accounts = computed(() => this.store.accounts.items().filter((a) => a.status !== 'disconnected'));
  readonly loading = computed(() => this.store.messages.loading());
  readonly error = this.store.messages.error;

  readonly visible = computed(() => {
    const ch = this.channel();
    const acc = this.account();
    return this.store.messages
      .items()
      .filter(
        (m) =>
          !m.is_archived &&
          (ch === 'all' || (ch === 'sms' ? m.channel !== 'email' : m.channel === 'email')) &&
          (acc === null || m.connected_account_id === acc),
      );
  });

  readonly activeOtps = computed(() => {
    const now = new Date();
    return this.store.otpCodes.items().filter((o) => !isOtpExpired(o.expires_at, now));
  });

  /** Rows for the Messages screen: one per category that has messages, unread count first. */
  readonly categories = computed<CategorySummary[]>(() => {
    const msgs = this.visible();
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

  readonly unreadTotal = computed(() => this.visible().filter((m) => !m.is_read && m.category !== 'spam').length);

  load(force = false) {
    return Promise.all([this.store.messages.load(force), this.store.otpCodes.load(force), this.store.accounts.load(force)]);
  }

  inCategory(slug: MessageCategorySlug): Message[] {
    return this.visible().filter((m) => m.category === slug);
  }

  search(term: string): Message[] {
    const t = term.trim().toLowerCase();
    if (t.length < 2) return [];
    return this.store.messages.items().filter((m) => `${m.sender} ${m.subject} ${m.snippet}`.toLowerCase().includes(t)).slice(0, 50);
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

  channelLabel(c: MessageChannel): string {
    return c === 'email' ? 'Email' : c === 'sms' ? 'SMS' : 'Shared';
  }
}
