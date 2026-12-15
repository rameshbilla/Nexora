import { IsoDateTime, Note, NoteColor, NoteFolder, TileColor } from '../models/domain';
import { toIsoDate } from './dates';
import { ReminderDraft } from './reminders';

/**
 * Notes: pure rules shared by the service and the screens. Note text is rich HTML that is
 * cleaned with an allow-list (`sanitizeNoteHtml`) before it is saved and again before it is shown.
 */

export const NOTE_TITLE_MAX = 200;
/** Characters of stored HTML (about 200 KB). */
export const NOTE_CONTENT_MAX = 200_000;
export const NOTE_TAG_MAX = 30;
export const NOTE_TAGS_MAX = 20;
export const NOTE_FOLDER_NAME_MAX = 40;
/** Notes in Trash are deleted for good after this many days. */
export const NOTE_TRASH_DAYS = 30;

export const NOTE_COLORS: ReadonlyArray<{ key: NoteColor; label: string }> = [
  { key: 'default', label: 'Default' },
  { key: 'blue', label: 'Blue' },
  { key: 'green', label: 'Green' },
  { key: 'teal', label: 'Teal' },
  { key: 'amber', label: 'Yellow' },
  { key: 'orange', label: 'Orange' },
  { key: 'red', label: 'Red' },
  { key: 'violet', label: 'Purple' },
];

export const FOLDER_COLORS: readonly TileColor[] = ['violet', 'blue', 'green', 'teal', 'amber', 'orange', 'red'];

/** Text colours and highlight colours offered by the editor (they work in light and dark mode). */
export const TEXT_COLORS: readonly string[] = ['#e5383b', '#f97316', '#d97706', '#16a34a', '#0d9488', '#2f6bff', '#7c3aed', '#db2777', '#6b7280'];
export const HIGHLIGHT_COLORS: readonly string[] = ['#fff59d', '#c8f7c5', '#bde0fe', '#ffd6e7', '#ffe0b2', '#e9d5ff'];

export type NoteViewKey = 'all' | 'pinned' | 'favorites' | 'archived' | 'trash';
export type NoteSort = 'edited' | 'created' | 'title';

export const NOTE_VIEWS: Record<NoteViewKey, { label: string; icon: string; empty: string; emptyText: string }> = {
  all: { label: 'All notes', icon: 'document-text-outline', empty: 'No notes yet', emptyText: 'Capture ideas, lists and plans. Tap + to write your first note.' },
  pinned: { label: 'Pinned', icon: 'pin-outline', empty: 'Nothing pinned', emptyText: 'Pin important notes to keep them at the top.' },
  favorites: { label: 'Favorites', icon: 'star-outline', empty: 'No favorites', emptyText: 'Tap the star on notes you open often.' },
  archived: { label: 'Archived', icon: 'archive-outline', empty: 'Archive is empty', emptyText: 'Archive finished or old notes to keep the list tidy.' },
  trash: { label: 'Trash', icon: 'trash-outline', empty: 'Trash is empty', emptyText: `Deleted notes stay here for ${NOTE_TRASH_DAYS} days.` },
};

export const NOTE_SORTS: Record<NoteSort, string> = {
  edited: 'Recently updated',
  created: 'Date created',
  title: 'Title (A–Z)',
};

// ---------------------------------------------------------------- HTML allow-list

const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE']);
const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'A', 'SPAN', 'MARK', 'BR', 'FONT']);
/** Removed with everything inside them. Any other unknown element is unwrapped (its text is kept). */
const DROP = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'LINK', 'META', 'BASE',
  'TITLE', 'HEAD', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION', 'IMG', 'PICTURE', 'VIDEO', 'AUDIO', 'SOURCE', 'TRACK', 'CANVAS', 'APPLET',
]);
const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)|[a-z]{3,20})$/i;
const STYLE_RULES: Record<string, (v: string) => boolean> = {
  color: (v) => COLOR_RE.test(v),
  'background-color': (v) => COLOR_RE.test(v),
  'text-align': (v) => /^(left|right|center|justify|start|end)$/.test(v),
  'font-weight': (v) => /^(bold|bolder|normal|[1-9]00)$/.test(v),
  'font-style': (v) => /^(italic|normal)$/.test(v),
  'text-decoration': (v) => /^(none|underline|line-through)( (underline|line-through))?$/.test(v),
  'text-decoration-line': (v) => /^(none|underline|line-through)( (underline|line-through))?$/.test(v),
};

/** True for links a note may hold: web, mail and phone only (never `javascript:` or `data:`). */
export function safeHref(href: string): string | null {
  const v = href.trim();
  if (/^https?:\/\/[^\s<>"]+$/i.test(v)) return v;
  if (/^mailto:[^\s<>"]+$/i.test(v)) return v;
  if (/^tel:[0-9+\-() ]{3,30}$/i.test(v)) return v;
  return null;
}

/** Normalises what the user typed in the link box: adds https:// when the scheme is missing. */
export function normaliseLink(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return safeHref(v);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return safeHref(`mailto:${v}`);
  return safeHref(`https://${v}`);
}

function cleanStyle(style: string): string {
  const out: string[] = [];
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const val = decl.slice(i + 1).trim().toLowerCase().replace(/\s*!important$/, '');
    if (/url\(|expression|javascript:|[<>]/i.test(val)) continue;
    if (STYLE_RULES[prop]?.(val)) out.push(`${prop}: ${val}`);
  }
  return out.join('; ');
}

/**
 * Cleans note HTML with an allow-list: formatting, headings, lists, checklists, links and
 * colours stay; scripts, event handlers, embedded content, images and unknown attributes go.
 * The same function runs before saving and before showing a note.
 */
export function sanitizeNoteHtml(html: string): string {
  if (!html) return '';
  const src = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html');
  const out = document.implementation.createHTMLDocument('');
  const root = out.createElement('div');

  const walk = (from: Node, to: Node) => {
    for (const child of Array.from(from.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        to.appendChild(out.createTextNode(child.textContent ?? ''));
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toUpperCase();
      if (DROP.has(tag)) continue;
      if (!BLOCK.has(tag) && !INLINE.has(tag)) {
        walk(el, to);
        continue;
      }
      // <font color> (older editors) becomes a coloured span.
      const copy = out.createElement(tag === 'FONT' ? 'span' : tag.toLowerCase());
      let style = cleanStyle(el.getAttribute('style') ?? '');
      if (tag === 'FONT') {
        const c = el.getAttribute('color') ?? '';
        if (COLOR_RE.test(c)) style = [style, `color: ${c.toLowerCase()}`].filter(Boolean).join('; ');
      }
      if (style) copy.setAttribute('style', style);
      if (tag === 'A') {
        const href = safeHref(el.getAttribute('href') ?? '');
        if (!href) {
          walk(el, to);
          continue;
        }
        copy.setAttribute('href', href);
        copy.setAttribute('target', '_blank');
        copy.setAttribute('rel', 'noopener noreferrer nofollow');
      }
      if (tag === 'UL' && el.hasAttribute('data-check')) copy.setAttribute('data-check', '1');
      if (tag === 'LI' && el.getAttribute('data-done') === '1') copy.setAttribute('data-done', '1');
      walk(el, copy);
      to.appendChild(copy);
    }
  };
  walk(src.body, root);
  return root.innerHTML.slice(0, NOTE_CONTENT_MAX);
}

// ---------------------------------------------------------------- plain text

/**
 * Plain text of a note's HTML, for search, previews, word counts, copy and share. Lists keep
 * their markers (•, 1., [ ] / [x]) so shared text still reads like the note.
 */
export function htmlToText(html: string): string {
  if (!html) return '';
  if (!/[<&]/.test(html)) return html;
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html');
  const lines: string[] = [];
  let line = '';
  const flush = () => {
    lines.push(line.replace(/[ \t ]+/g, ' ').trim());
    line = '';
  };
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        line += child.textContent ?? '';
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName;
      if (DROP.has(tag)) continue;
      if (tag === 'BR') {
        flush();
        continue;
      }
      if (tag === 'LI') {
        if (line.trim()) flush();
        const list = el.parentElement;
        if (list?.tagName === 'OL') line = `${Array.from(list.children).indexOf(el) + 1}. `;
        else if (list?.hasAttribute('data-check')) line = el.getAttribute('data-done') === '1' ? '[x] ' : '[ ] ';
        else line = '• ';
        walk(el);
        flush();
        continue;
      }
      const block = BLOCK.has(tag);
      if (block && line.trim()) flush();
      walk(el);
      if (block && line.trim()) flush();
    }
  };
  walk(doc.body);
  if (line.trim()) flush();
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface TextStats {
  words: number;
  characters: number;
}

export function textStats(text: string): TextStats {
  const body = text.replace(/^(\[[ x]\]|•|\d+\.) /gm, '');
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  return { words, characters: body.replace(/\n/g, '').length };
}

/** Title + text, as shared or copied. */
export function noteShareText(title: string, text: string): string {
  return [title.trim(), text.trim()].filter(Boolean).join('\n\n');
}

export function previewOf(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

export function displayTitle(n: Pick<Note, 'title'>): string {
  return n.title.trim() || 'Untitled note';
}

// ---------------------------------------------------------------- validation

export function noteError(v: { title: string; content: string }): string | null {
  if (v.title.length > NOTE_TITLE_MAX) return `The title can be up to ${NOTE_TITLE_MAX} characters.`;
  if (v.content.length > NOTE_CONTENT_MAX) return 'This note is too long. Split it into two notes.';
  return null;
}

/** Cleans tags: trimmed, no leading #, unique (ignoring case), at most 20 of up to 30 characters. */
export function normaliseTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, NOTE_TAG_MAX);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length === NOTE_TAGS_MAX) break;
  }
  return out;
}

export function folderNameError(name: string, kind: NoteFolder['kind'], existing: readonly NoteFolder[], selfId: string | null = null): string | null {
  const n = name.trim();
  const what = kind === 'folder' ? 'folder' : 'category';
  if (!n) return `Enter a ${what} name.`;
  if (n.length > NOTE_FOLDER_NAME_MAX) return `Use up to ${NOTE_FOLDER_NAME_MAX} characters.`;
  if (existing.some((f) => f.kind === kind && f.id !== selfId && !f.deleted_at && f.name.trim().toLowerCase() === n.toLowerCase())) return `You already have a ${what} called "${n}".`;
  return null;
}

// ---------------------------------------------------------------- lists

export interface NoteFilters {
  view: NoteViewKey;
  query?: string;
  folderId?: string | null;
  categoryId?: string | null;
  tag?: string | null;
  color?: NoteColor | null;
}

export function inView(n: Note, view: NoteViewKey): boolean {
  if (n.deleted_at) return false;
  if (view === 'trash') return !!n.trashed_at;
  if (n.trashed_at) return false;
  switch (view) {
    case 'archived':
      return n.is_archived;
    case 'pinned':
      return n.is_pinned && !n.is_archived;
    case 'favorites':
      return n.is_favorite;
    default:
      return !n.is_archived;
  }
}

function fold(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Filters notes for a list. `textOf` gives each note's plain text (cached by the caller, so a
 * search does not re-parse every note's HTML on each key press). Every word of the query must
 * appear in the title, text or tags.
 */
export function filterNotes(notes: readonly Note[], f: NoteFilters, textOf: (n: Note) => string): Note[] {
  const words = fold(f.query ?? '').split(/\s+/).filter(Boolean);
  return notes.filter((n) => {
    if (!inView(n, f.view)) return false;
    if (f.folderId && n.folder_id !== f.folderId) return false;
    if (f.categoryId && n.category_id !== f.categoryId) return false;
    if (f.tag && !n.tags.some((t) => t.toLowerCase() === f.tag!.toLowerCase())) return false;
    if (f.color && n.color !== f.color) return false;
    if (!words.length) return true;
    const hay = fold(`${n.title}\n${n.tags.join(' ')}\n${textOf(n)}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Sorts a list. Pinned notes stay on top, except in Trash (newest deletion first there). */
export function sortNotes(notes: readonly Note[], sort: NoteSort, view: NoteViewKey): Note[] {
  const by = (a: Note, b: Note): number => {
    if (sort === 'title') return displayTitle(a).localeCompare(displayTitle(b), undefined, { sensitivity: 'base' }) || b.edited_at.localeCompare(a.edited_at);
    if (sort === 'created') return b.created_at.localeCompare(a.created_at);
    return b.edited_at.localeCompare(a.edited_at);
  };
  if (view === 'trash') return [...notes].sort((a, b) => (b.trashed_at ?? '').localeCompare(a.trashed_at ?? '') || by(a, b));
  return [...notes].sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || by(a, b));
}

export type NoteCounts = Record<NoteViewKey, number> & { reminders: number };

export function countNotes(notes: readonly Note[], now: Date = new Date()): NoteCounts {
  const c: NoteCounts = { all: 0, pinned: 0, favorites: 0, archived: 0, trash: 0, reminders: 0 };
  const nowIso = now.toISOString();
  for (const n of notes) {
    for (const v of Object.keys(NOTE_VIEWS) as NoteViewKey[]) if (inView(n, v)) c[v]++;
    if (!n.deleted_at && !n.trashed_at && n.reminder_at && n.reminder_at > nowIso) c.reminders++;
  }
  return c;
}

/** Notes opened most recently (not in Trash). */
export function recentlyViewed(notes: readonly Note[], limit = 6): Note[] {
  return notes
    .filter((n) => !n.deleted_at && !n.trashed_at && n.last_viewed_at)
    .sort((a, b) => b.last_viewed_at!.localeCompare(a.last_viewed_at!))
    .slice(0, limit);
}

/** Every tag in use (not counting Trash), with how many notes have it, most used first. */
export function tagCounts(notes: readonly Note[]): Array<{ tag: string; count: number }> {
  const m = new Map<string, { tag: string; count: number }>();
  for (const n of notes) {
    if (n.deleted_at || n.trashed_at) continue;
    for (const t of n.tags) {
      const k = t.toLowerCase();
      const e = m.get(k);
      if (e) e.count++;
      else m.set(k, { tag: t, count: 1 });
    }
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Ids of notes that have been in Trash longer than the keep period. */
export function expiredTrash(notes: readonly Note[], now: Date = new Date(), days = NOTE_TRASH_DAYS): string[] {
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
  return notes.filter((n) => n.trashed_at && n.trashed_at < cutoff).map((n) => n.id);
}

export function copyTitle(title: string): string {
  const base = title.trim() || 'Untitled note';
  const t = `${base} (copy)`;
  return t.length > NOTE_TITLE_MAX ? `${base.slice(0, NOTE_TITLE_MAX - 8)}… (copy)` : t;
}

// ---------------------------------------------------------------- reminders

/** Local `<input type="datetime-local">` value for an ISO time. */
export function toLocalInput(iso: IsoDateTime | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** ISO time from a `datetime-local` value (local time), or null when empty / invalid. */
export function fromLocalInput(v: string): IsoDateTime | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function reminderError(iso: IsoDateTime | null, now: Date = new Date()): string | null {
  if (!iso) return 'Pick a date and time.';
  if (new Date(iso).getTime() <= now.getTime()) return 'Pick a time in the future.';
  return null;
}

/**
 * Phone notifications for note reminders still ahead. The note's title is shown (the user wrote
 * it as a reminder); its text never is. The key changes with the time, so a moved reminder
 * replaces the old one.
 */
export function noteReminderDrafts(notes: readonly Note[], now: Date = new Date()): ReminderDraft[] {
  const nowIso = now.toISOString();
  return notes
    .filter((n) => !n.deleted_at && !n.trashed_at && n.reminder_at && n.reminder_at > nowIso)
    .map((n) => ({
      entity_type: 'note' as const,
      entity_id: n.id,
      title: 'Note reminder',
      subtitle: previewOf(displayTitle(n), 60),
      amount: null,
      remind_at: n.reminder_at!,
      due_date: toIsoDate(new Date(n.reminder_at!)),
      done: false,
      dedupe_key: `note:${n.id}:${n.reminder_at}`,
    }));
}
