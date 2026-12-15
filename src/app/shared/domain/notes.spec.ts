import { Note } from '../models/domain';
import {
  copyTitle,
  countNotes,
  expiredTrash,
  filterNotes,
  folderNameError,
  fromLocalInput,
  htmlToText,
  normaliseLink,
  normaliseTags,
  noteError,
  noteReminderDrafts,
  reminderError,
  sanitizeNoteHtml,
  sortNotes,
  tagCounts,
  textStats,
  toLocalInput,
} from './notes';

let seq = 0;
const note = (p: Partial<Note> = {}): Note => ({
  id: `n${++seq}`,
  user_id: 'u',
  title: 'Note',
  content: '',
  folder_id: null,
  category_id: null,
  tags: [],
  color: 'default',
  is_pinned: false,
  is_favorite: false,
  is_archived: false,
  trashed_at: null,
  reminder_at: null,
  last_viewed_at: null,
  edited_at: '2026-12-01T10:00:00.000Z',
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
  deleted_at: null,
  ...p,
});

describe('sanitizeNoteHtml', () => {
  it('keeps formatting, headings, lists, checklists and colours', () => {
    const html =
      '<h1>Plan</h1><p style="text-align: center">Hi <b>bold</b> <i>it</i> <u>u</u> <s>s</s></p>' +
      '<ul data-check="1"><li data-done="1">Done</li><li>Todo</li></ul><ol><li>One</li></ol>' +
      '<span style="color: #e5383b; background-color: rgb(255, 245, 157)">red</span>';
    const out = sanitizeNoteHtml(html);
    expect(out).toContain('<h1>Plan</h1>');
    expect(out).toContain('style="text-align: center"');
    expect(out).toContain('<b>bold</b>');
    expect(out).toContain('<ul data-check="1"><li data-done="1">Done</li><li>Todo</li></ul>');
    expect(out).toContain('<ol><li>One</li></ol>');
    expect(out).toContain('color: #e5383b');
    expect(out).toContain('background-color: rgb(255, 245, 157)');
  });

  it('removes scripts, event handlers, embeds and images', () => {
    const out = sanitizeNoteHtml(
      '<p onclick="alert(1)">a</p><script>alert(2)</script><img src=x onerror="alert(3)"><iframe src="https://evil.test"></iframe><svg><script>alert(4)</script></svg><style>body{}</style>',
    );
    expect(out).toBe('<p>a</p>');
  });

  it('drops unsafe links but keeps their text, and forces safe link attributes', () => {
    expect(sanitizeNoteHtml('<a href="javascript:alert(1)">x</a>')).toBe('x');
    expect(sanitizeNoteHtml('<a href="data:text/html;base64,AAA">y</a>')).toBe('y');
    const ok = sanitizeNoteHtml('<a href="https://example.com/a?b=1" target="_self" onclick="x()">site</a>');
    expect(ok).toBe('<a href="https://example.com/a?b=1" target="_blank" rel="noopener noreferrer nofollow">site</a>');
  });

  it('filters style properties and values', () => {
    const out = sanitizeNoteHtml('<span style="color: red; position: fixed; background-color: url(x); background-image: url(https://t.test/a.png); text-decoration: underline">a</span>');
    expect(out).toBe('<span style="color: red; text-decoration: underline">a</span>');
  });

  it('unwraps unknown elements and converts <font color>', () => {
    expect(sanitizeNoteHtml('<section><article>Text</article></section>')).toBe('Text');
    expect(sanitizeNoteHtml('<font color="#2f6bff">blue</font>')).toBe('<span style="color: #2f6bff">blue</span>');
  });

  it('drops attributes that are not allowed (ids, classes, data-*)', () => {
    expect(sanitizeNoteHtml('<p id="x" class="y" data-evil="1">t</p>')).toBe('<p>t</p>');
  });
});

describe('htmlToText and textStats', () => {
  it('keeps list markers and line breaks', () => {
    const text = htmlToText('<h2>Shop</h2><ul data-check="1"><li data-done="1">Milk</li><li>Rice</li></ul><ol><li>A</li><li>B</li></ol><ul><li>Dot</li></ul><p>Line<br>two</p>');
    expect(text).toBe('Shop\n[x] Milk\n[ ] Rice\n1. A\n2. B\n• Dot\nLine\ntwo');
  });

  it('returns plain text as is', () => {
    expect(htmlToText('just text')).toBe('just text');
    expect(htmlToText('')).toBe('');
  });

  it('counts words and characters without list markers', () => {
    expect(textStats('[x] Buy milk\n1. Call mom')).toEqual({ words: 4, characters: 'Buy milkCall mom'.length });
    expect(textStats('')).toEqual({ words: 0, characters: 0 });
  });
});

describe('validation', () => {
  it('limits title and content size', () => {
    expect(noteError({ title: 'x'.repeat(201), content: '' })).toMatch(/title/);
    expect(noteError({ title: '', content: 'x'.repeat(200_001) })).toMatch(/too long/);
    expect(noteError({ title: 'ok', content: 'ok' })).toBeNull();
  });

  it('normalises tags', () => {
    expect(normaliseTags(['#Work', 'work', '  home  ', '', 'x'.repeat(40)])).toEqual(['Work', 'home', 'x'.repeat(30)]);
    expect(normaliseTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length).toBe(20);
  });

  it('rejects empty and duplicate folder names (ignoring case), per kind', () => {
    const existing = [{ id: 'f1', user_id: 'u', kind: 'folder' as const, name: 'Work', color: 'blue' as const, created_at: '', updated_at: '', deleted_at: null }];
    expect(folderNameError('  ', 'folder', existing)).toMatch(/Enter/);
    expect(folderNameError('work', 'folder', existing)).toMatch(/already/);
    expect(folderNameError('work', 'category', existing)).toBeNull();
    expect(folderNameError('WORK', 'folder', existing, 'f1')).toBeNull();
  });

  it('normalises links and refuses unsafe ones', () => {
    expect(normaliseLink('example.com')).toBe('https://example.com');
    expect(normaliseLink('me@example.com')).toBe('mailto:me@example.com');
    expect(normaliseLink('javascript:alert(1)')).toBeNull();
    expect(normaliseLink('')).toBeNull();
  });

  it('accepts only future reminder times', () => {
    const now = new Date('2026-12-14T10:00:00Z');
    expect(reminderError(null, now)).toMatch(/Pick/);
    expect(reminderError('2026-12-14T09:00:00.000Z', now)).toMatch(/future/);
    expect(reminderError('2026-12-14T11:00:00.000Z', now)).toBeNull();
  });

  it('round-trips datetime-local values', () => {
    const iso = fromLocalInput('2026-12-20T09:30')!;
    expect(toLocalInput(iso)).toBe('2026-12-20T09:30');
    expect(fromLocalInput('')).toBeNull();
  });
});

describe('lists', () => {
  const a = note({ title: 'Alpha', is_pinned: true, edited_at: '2026-12-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z', tags: ['work'] });
  const b = note({ title: 'beta', is_favorite: true, edited_at: '2026-12-05T00:00:00Z', created_at: '2026-12-04T00:00:00Z', color: 'green', folder_id: 'f1' });
  const c = note({ title: 'Gamma', is_archived: true, edited_at: '2026-12-03T00:00:00Z' });
  const d = note({ title: 'Delta', trashed_at: '2026-12-06T00:00:00Z' });
  const all = [a, b, c, d];
  const text = (n: Note) => (n === b ? 'Café plans for Goa' : '');

  it('puts each note in the right views', () => {
    const ids = (v: Parameters<typeof filterNotes>[1]['view']) => filterNotes(all, { view: v }, text).map((n) => n.title);
    expect(ids('all')).toEqual(['Alpha', 'beta']);
    expect(ids('pinned')).toEqual(['Alpha']);
    expect(ids('favorites')).toEqual(['beta']);
    expect(ids('archived')).toEqual(['Gamma']);
    expect(ids('trash')).toEqual(['Delta']);
  });

  it('searches title, text and tags, ignoring case and accents; every word must match', () => {
    expect(filterNotes(all, { view: 'all', query: 'cafe goa' }, text).map((n) => n.title)).toEqual(['beta']);
    expect(filterNotes(all, { view: 'all', query: 'WORK' }, text).map((n) => n.title)).toEqual(['Alpha']);
    expect(filterNotes(all, { view: 'all', query: 'cafe mumbai' }, text)).toEqual([]);
  });

  it('filters by folder, tag and colour', () => {
    expect(filterNotes(all, { view: 'all', folderId: 'f1' }, text).map((n) => n.title)).toEqual(['beta']);
    expect(filterNotes(all, { view: 'all', tag: 'Work' }, text).map((n) => n.title)).toEqual(['Alpha']);
    expect(filterNotes(all, { view: 'all', color: 'green' }, text).map((n) => n.title)).toEqual(['beta']);
  });

  it('sorts with pinned notes first', () => {
    const x = note({ title: 'Zed', edited_at: '2026-12-09T00:00:00Z', created_at: '2026-12-09T00:00:00Z' });
    expect(sortNotes([a, b, x], 'edited', 'all').map((n) => n.title)).toEqual(['Alpha', 'Zed', 'beta']);
    expect(sortNotes([a, b, x], 'created', 'all').map((n) => n.title)).toEqual(['Alpha', 'Zed', 'beta']);
    expect(sortNotes([x, b, a], 'title', 'all').map((n) => n.title)).toEqual(['Alpha', 'beta', 'Zed']);
  });

  it('counts views, reminders and tags', () => {
    const r = note({ reminder_at: '2030-01-01T00:00:00Z', tags: ['Work', 'home'] });
    const counts = countNotes([...all, r], new Date('2026-12-14T00:00:00Z'));
    expect(counts).toEqual({ all: 3, pinned: 1, favorites: 1, archived: 1, trash: 1, reminders: 1 });
    expect(tagCounts([...all, r])).toEqual([
      { tag: 'work', count: 2 },
      { tag: 'home', count: 1 },
    ]);
  });

  it('finds notes kept in Trash longer than 30 days', () => {
    const old = note({ trashed_at: '2026-10-01T00:00:00Z' });
    expect(expiredTrash([old, d], new Date('2026-12-14T00:00:00Z'))).toEqual([old.id]);
  });

  it('names copies', () => {
    expect(copyTitle('Plan')).toBe('Plan (copy)');
    expect(copyTitle('')).toBe('Untitled note (copy)');
    expect(copyTitle('x'.repeat(200)).length).toBeLessThanOrEqual(200);
  });
});

describe('noteReminderDrafts', () => {
  const now = new Date('2026-12-14T10:00:00Z');

  it('schedules future reminders only, never for Trash, without the note text', () => {
    const due = note({ title: 'Pay rent', content: '<p>secret text</p>', reminder_at: '2026-12-15T04:30:00.000Z' });
    const past = note({ reminder_at: '2026-12-13T04:30:00.000Z' });
    const trashed = note({ reminder_at: '2026-12-20T04:30:00.000Z', trashed_at: '2026-12-10T00:00:00Z' });
    const drafts = noteReminderDrafts([due, past, trashed], now);
    expect(drafts.length).toBe(1);
    expect(drafts[0]).toMatchObject({ entity_type: 'note', entity_id: due.id, title: 'Note reminder', subtitle: 'Pay rent', remind_at: due.reminder_at, amount: null });
    expect(JSON.stringify(drafts)).not.toContain('secret');
  });

  it('uses a key that changes with the time, so a moved reminder replaces the old one', () => {
    const n = note({ reminder_at: '2026-12-15T04:30:00.000Z' });
    const [a] = noteReminderDrafts([n], now);
    const [b] = noteReminderDrafts([{ ...n, reminder_at: '2026-12-16T04:30:00.000Z' }], now);
    expect(a.dedupe_key).not.toBe(b.dedupe_key);
    expect(noteReminderDrafts([n], now)[0].dedupe_key).toBe(a.dedupe_key);
  });
});
