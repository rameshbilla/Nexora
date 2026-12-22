/**
 * Smart Links: rules for saved references to Drive files, Gmail emails, SMS and WhatsApp
 * messages, websites and other documents. Pure (no Angular), so it is easy to test.
 */
import { IsoDate, SmartLink, SmartLinkCategory, SmartLinkSource, TileColor } from '../models/domain';
import { addDays, daysBetween, fromIsoDate, toIsoDate } from './dates';
import { reminderDedupeKey } from './dedupe';
import { looksLikeOtp } from './otp';
import type { DueEvent } from './calendar-events';
import type { ReminderDraft } from './reminders';

// ---------------------------------------------------------------- sources and categories

export interface SourceMeta {
  label: string;
  /** Section title on the dashboard. */
  plural: string;
  icon: string;
  color: TileColor;
  hint: string;
}

export const LINK_SOURCES: Record<SmartLinkSource, SourceMeta> = {
  drive: { label: 'Google Drive', plural: 'Google Drive documents', icon: 'logo-google', color: 'green', hint: 'Docs, Sheets, Slides, PDFs and folders' },
  gmail: { label: 'Gmail email', plural: 'Important emails', icon: 'mail-outline', color: 'red', hint: 'Statements, policies, tickets' },
  sms: { label: 'SMS message', plural: 'Important SMS', icon: 'chatbox-ellipses-outline', color: 'blue', hint: 'Payment and application updates' },
  whatsapp: { label: 'WhatsApp reference', plural: 'WhatsApp references', icon: 'logo-whatsapp', color: 'teal', hint: 'Messages you copied or summarised' },
  website: { label: 'Website link', plural: 'Website links', icon: 'globe-outline', color: 'violet', hint: 'Banking, government and office sites' },
  document: { label: 'Other document', plural: 'Other documents', icon: 'document-text-outline', color: 'orange', hint: 'Policies, property, vehicle papers' },
};

export const LINK_SOURCE_KEYS = Object.keys(LINK_SOURCES) as SmartLinkSource[];

export function isLinkSource(v: unknown): v is SmartLinkSource {
  return typeof v === 'string' && v in LINK_SOURCES;
}

/** Created for each user the first time Smart Links opens. They can be renamed or removed. */
export const DEFAULT_LINK_CATEGORIES: ReadonlyArray<{ name: string; icon: string; color: TileColor }> = [
  { name: 'Banking', icon: 'business-outline', color: 'blue' },
  { name: 'Finance', icon: 'wallet-outline', color: 'green' },
  { name: 'Insurance', icon: 'shield-checkmark-outline', color: 'teal' },
  { name: 'Government', icon: 'library-outline', color: 'violet' },
  { name: 'Office', icon: 'briefcase-outline', color: 'orange' },
  { name: 'Education', icon: 'school-outline', color: 'amber' },
  { name: 'Travel', icon: 'airplane-outline', color: 'blue' },
  { name: 'Family', icon: 'people-outline', color: 'red' },
  { name: 'Personal', icon: 'person-outline', color: 'violet' },
  { name: 'Property', icon: 'home-outline', color: 'green' },
  { name: 'Vehicle', icon: 'car-outline', color: 'orange' },
  { name: 'Other', icon: 'ellipsis-horizontal-circle-outline', color: 'teal' },
];

/** Icons a website / document link can show instead of its source icon. */
export const LINK_ICONS = [
  'globe-outline', 'business-outline', 'card-outline', 'wallet-outline', 'shield-checkmark-outline', 'library-outline',
  'briefcase-outline', 'school-outline', 'airplane-outline', 'train-outline', 'car-outline', 'home-outline',
  'medkit-outline', 'cart-outline', 'receipt-outline', 'document-text-outline', 'folder-outline', 'star-outline',
] as const;

// ---------------------------------------------------------------- URLs

/**
 * Cleans a URL the user typed or pasted. Adds https:// to a bare domain ("irctc.co.in").
 * Only http(s) is accepted: javascript:, data:, file: and the like return null.
 */
export function normalizeUrl(input: string | null | undefined): string | null {
  let v = (input ?? '').trim();
  if (!v) return null;
  if (/\s/.test(v)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) {
    if (!/^[\w-]+(\.[\w-]+)+([/:?#]|$)/.test(v)) return null;
    v = `https://${v}`;
  }
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
  if (u.username || u.password) return null; // "https://bank.com@evil.example" tricks
  return u.toString();
}

export function hostOf(url: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export type DriveKind = 'doc' | 'sheet' | 'slide' | 'form' | 'folder' | 'file';

export const DRIVE_KINDS: Record<DriveKind, { label: string; icon: string; mime: string | null }> = {
  doc: { label: 'Google Doc', icon: 'document-text-outline', mime: 'application/vnd.google-apps.document' },
  sheet: { label: 'Google Sheet', icon: 'grid-outline', mime: 'application/vnd.google-apps.spreadsheet' },
  slide: { label: 'Google Slides', icon: 'easel-outline', mime: 'application/vnd.google-apps.presentation' },
  form: { label: 'Google Form', icon: 'list-outline', mime: 'application/vnd.google-apps.form' },
  folder: { label: 'Drive folder', icon: 'folder-outline', mime: 'application/vnd.google-apps.folder' },
  file: { label: 'Drive file', icon: 'document-outline', mime: null },
};

/** File / folder id and kind from a Google Drive, Docs, Sheets or Slides link. Null if it is not one. */
export function parseDriveUrl(url: string): { id: string; kind: DriveKind } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (host !== 'drive.google.com' && host !== 'docs.google.com') return null;
  const path = u.pathname;
  const doc = /^\/(document|spreadsheets|presentation|forms)\/(?:u\/\d+\/)?d\/(?:e\/)?([\w-]{10,})/.exec(path);
  if (doc) {
    const kind: DriveKind = doc[1] === 'document' ? 'doc' : doc[1] === 'spreadsheets' ? 'sheet' : doc[1] === 'presentation' ? 'slide' : 'form';
    return { id: doc[2], kind };
  }
  const folder = /\/folders\/([\w-]{10,})/.exec(path);
  if (folder) return { id: folder[1], kind: 'folder' };
  const file = /\/file\/(?:u\/\d+\/)?d\/([\w-]{10,})/.exec(path);
  if (file) return { id: file[1], kind: 'file' };
  const qid = u.searchParams.get('id');
  if (qid && /^[\w-]{10,}$/.test(qid)) return { id: qid, kind: 'file' };
  return null;
}

export function driveKindOf(mime: string | null): DriveKind {
  const hit = (Object.keys(DRIVE_KINDS) as DriveKind[]).find((k) => DRIVE_KINDS[k].mime && DRIVE_KINDS[k].mime === mime);
  return hit ?? 'file';
}

/** Gmail message / thread id from a mail.google.com link ("#inbox/FMfcgz…", "#all/18c2…"). */
export function parseGmailUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.toLowerCase() !== 'mail.google.com') return null;
    const m = /(?:^|\/)([A-Za-z0-9_-]{16,})$/.exec(u.hash.replace(/^#/, ''));
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/** Opens one email in Gmail (the app, when installed, or the website) for the right Google account. */
export function gmailUrlFor(messageId: string, accountEmail?: string | null): string {
  const who = accountEmail ? `?authuser=${encodeURIComponent(accountEmail)}` : '';
  return `https://mail.google.com/mail/${who}#all/${encodeURIComponent(messageId)}`;
}

/** Which form a link belongs in: Drive, Gmail or a website. */
export function sourceForUrl(url: string): SmartLinkSource {
  if (parseDriveUrl(url)) return 'drive';
  if (hostOf(url) === 'mail.google.com') return 'gmail';
  return 'website';
}

/** The URL when shared text is only a link (what browsers and Drive share), else null. */
export function sharedUrlOnly(text: string): string | null {
  const t = text.trim();
  if (!t || /\s/.test(t) || !/^https?:\/\//i.test(t)) return null;
  return normalizeUrl(t);
}

/** First web address in a text (a link inside a shared message), else null. */
export function firstUrlIn(text: string): string | null {
  const m = /https?:\/\/[^\s<>"']+/i.exec(text);
  return m ? normalizeUrl(m[0].replace(/[.,;:)]+$/, '')) : null;
}

/** wa.me chat link when the contact is a phone number (it opens the chat, not one message). */
export function whatsappChatUrl(contact: string | null): string | null {
  const digits = (contact ?? '').replace(/[\s()+-]/g, '');
  if (!/^\d{10,13}$/.test(digits)) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

/** Messages that must not be saved: OTPs and verification codes. */
export function isOtpText(text: string | null | undefined): boolean {
  return !!text && looksLikeOtp(text);
}

/** "fees, school ,Fees" → ["fees", "school"]: trimmed, lower case, unique, 1–30 characters. */
export function parseTags(input: string | readonly string[]): string[] {
  const parts = typeof input === 'string' ? input.split(/[,#\n]/) : input;
  const out: string[] = [];
  for (const p of parts) {
    const t = p.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 30);
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 20);
}

// ---------------------------------------------------------------- search, filters and sorting

export type LinkSort = 'added' | 'accessed' | 'title' | 'oldest';

export const LINK_SORTS: Record<LinkSort, string> = {
  added: 'Recently added',
  accessed: 'Recently opened',
  title: 'A to Z',
  oldest: 'Oldest first',
};

export interface LinkFilters {
  query: string;
  source: SmartLinkSource | 'all';
  categoryId: string | 'all';
  favorite: boolean;
  important: boolean;
  pinned: boolean;
  /** Only links added within this many days. */
  addedWithinDays: number | null;
  /** Only links opened at least once. */
  accessed: boolean;
}

export const NO_LINK_FILTERS: LinkFilters = { query: '', source: 'all', categoryId: 'all', favorite: false, important: false, pinned: false, addedWithinDays: null, accessed: false };

/** One lower-case string with everything a search looks at. Built once per link and cached. */
export function searchText(l: SmartLink, categoryName: string): string {
  return [
    l.title,
    l.description,
    categoryName,
    l.tags.join(' '),
    l.sender_name,
    l.contact_name,
    l.original_url,
    hostOf(l.original_url),
    l.message_content,
    l.notes,
    LINK_SOURCES[l.source_type]?.label,
  ]
    .filter(Boolean)
    .join('\n')
    .toLowerCase();
}

/** Every word of the query must appear somewhere (title, tags, sender, URL…). */
export function matchesQuery(text: string, query: string): boolean {
  const words = query.toLowerCase().replace(/^#/, '').split(/\s+/).filter(Boolean);
  return words.every((w) => text.includes(w.replace(/^#/, '')));
}

export function applyLinkFilters(links: readonly SmartLink[], f: LinkFilters, text: (l: SmartLink) => string, now: Date = new Date()): SmartLink[] {
  const since = f.addedWithinDays ? now.getTime() - f.addedWithinDays * 86_400_000 : null;
  return links.filter(
    (l) =>
      (f.source === 'all' || l.source_type === f.source) &&
      (f.categoryId === 'all' || l.category_id === f.categoryId) &&
      (!f.favorite || l.is_favorite) &&
      (!f.important || l.is_important) &&
      (!f.pinned || l.is_pinned) &&
      (!f.accessed || !!l.last_accessed_at) &&
      (since === null || new Date(l.created_at).getTime() >= since) &&
      (!f.query.trim() || matchesQuery(text(l), f.query)),
  );
}

/** Pinned first, then by the chosen order. */
export function sortLinks(links: readonly SmartLink[], sort: LinkSort): SmartLink[] {
  const by: Record<LinkSort, (a: SmartLink, b: SmartLink) => number> = {
    added: (a, b) => b.created_at.localeCompare(a.created_at),
    oldest: (a, b) => a.created_at.localeCompare(b.created_at),
    title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
    accessed: (a, b) => (b.last_accessed_at ?? '').localeCompare(a.last_accessed_at ?? '') || b.created_at.localeCompare(a.created_at),
  };
  return [...links].sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || by[sort](a, b));
}

// ---------------------------------------------------------------- expiry

export type ExpiryState = 'expired' | 'today' | 'soon' | 'later';

/** Days left until the expiry date (negative when it has passed), and how urgent that is. */
export function expiryInfo(l: Pick<SmartLink, 'expiry_date'>, today: Date = new Date()): { days: number; state: ExpiryState; label: string } | null {
  if (!l.expiry_date) return null;
  const days = daysBetween(fromIsoDate(toIsoDate(today)), fromIsoDate(l.expiry_date));
  const state: ExpiryState = days < 0 ? 'expired' : days === 0 ? 'today' : days <= 30 ? 'soon' : 'later';
  const label = days < 0 ? `Expired ${-days} day${days === -1 ? '' : 's'} ago` : days === 0 ? 'Expires today' : `Expires in ${days} day${days === 1 ? '' : 's'}`;
  return { days, state, label };
}

/** Links with an expiry date, soonest first (expired ones on top). */
export function expiringLinks(links: readonly SmartLink[]): SmartLink[] {
  return links.filter((l) => l.expiry_date).sort((a, b) => a.expiry_date!.localeCompare(b.expiry_date!));
}

export const REMINDER_DAY_CHOICES = [60, 30, 15, 7, 3, 1, 0] as const;

/** Phone notifications before each expiry date (9 am, at the chosen lead days). */
export function linkReminderDrafts(links: readonly SmartLink[], today: Date = new Date(), remindHour = 9): ReminderDraft[] {
  const todayIso = toIsoDate(today);
  const out: ReminderDraft[] = [];
  for (const l of links) {
    if (l.deleted_at || !l.expiry_date || !l.reminders_on) continue;
    for (const lead of new Set(l.reminder_days)) {
      const at = addDays(fromIsoDate(l.expiry_date), -lead);
      if (toIsoDate(at) < todayIso) continue;
      at.setHours(remindHour, 0, 0, 0);
      out.push({
        entity_type: 'link',
        entity_id: l.id,
        title: lead === 0 ? `${l.title} expires today` : `${l.title} expires in ${lead} day${lead === 1 ? '' : 's'}`,
        subtitle: `Smart Links · ${l.expiry_date.split('-').reverse().join('-')}`,
        amount: null,
        remind_at: at.toISOString(),
        due_date: l.expiry_date,
        done: false,
        dedupe_key: reminderDedupeKey('link', l.id, l.expiry_date, lead),
      });
    }
  }
  return out;
}

/**
 * Expiry dates for the calendar, past ones included (renewed documents keep their earlier
 * dates, so history stays visible). Shown like Personal Vault expiry dates.
 */
export function linkDueEvents(links: readonly SmartLink[], from: IsoDate, to: IsoDate, todayIso: IsoDate): DueEvent[] {
  const out: DueEvent[] = [];
  for (const l of links) {
    if (l.deleted_at) continue;
    const dates = [...l.expiry_history.map((d) => ({ d, renewed: true })), ...(l.expiry_date ? [{ d: l.expiry_date, renewed: false }] : [])];
    for (const { d, renewed } of dates) {
      if (d < from || d > to) continue;
      out.push({
        id: `l-${l.id}-${d}`,
        date: d,
        kind: 'document',
        entityId: l.id,
        title: `${l.title} expires`,
        subtitle: renewed ? 'Renewed · Smart Links' : 'Smart Links',
        amount: null,
        status: renewed ? 'paid' : d === todayIso ? 'due' : d > todayIso ? 'upcoming' : 'overdue',
        paidOn: null,
        icon: 'link-outline',
        color: 'violet',
        link: `/links/${l.id}`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- display helpers

export function categoryById(categories: readonly SmartLinkCategory[]): Map<string, SmartLinkCategory> {
  return new Map(categories.map((c) => [c.id, c]));
}

/** Icon for a link row: the chosen icon, the Drive file type, else the source icon. */
export function linkIcon(l: Pick<SmartLink, 'icon' | 'source_type' | 'mime_type'>): string {
  if (l.icon) return l.icon;
  if (l.source_type === 'drive') return DRIVE_KINDS[driveKindOf(l.mime_type)].icon;
  return LINK_SOURCES[l.source_type].icon;
}

/**
 * Text sent when an item is shared: title, then the link or the saved message, then the
 * description. Personal notes, tags and the category stay private.
 */
export function linkShareText(l: Pick<SmartLink, 'title' | 'source_type' | 'original_url' | 'message_content' | 'description' | 'sender_name' | 'contact_name' | 'expiry_date'>): string {
  const lines = [l.title];
  const url = openUrlOf(l as SmartLink);
  if (l.message_content) {
    const who = l.sender_name ?? l.contact_name;
    if (who) lines.push(`From: ${who}`);
    lines.push('', l.message_content);
  }
  if (l.original_url) lines.push(l.original_url);
  else if (url && l.source_type !== 'whatsapp') lines.push(url);
  if (l.description && l.description !== l.message_content) lines.push('', l.description);
  if (l.expiry_date) lines.push('', `Expires on ${l.expiry_date.split('-').reverse().join('-')}`);
  return lines.join('\n').trim();
}

/** What "Open" does for this link, or null when there is nothing to open (saved text only). */
export function openUrlOf(l: Pick<SmartLink, 'original_url' | 'source_type' | 'contact_name'>): string | null {
  if (l.original_url) return l.original_url;
  if (l.source_type === 'whatsapp') return whatsappChatUrl(l.contact_name);
  return null;
}
