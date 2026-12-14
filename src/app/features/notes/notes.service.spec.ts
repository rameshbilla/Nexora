import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth/auth.service';
import { DataError, DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { DataStore } from '../../core/state/data-store';
import { CalendarService } from '../calendar/calendar.service';
import { NotesService } from './notes.service';

const pdf = (name = 'a.pdf', body = 'pdf-bytes') => new File([body], name, { type: 'application/pdf' });

describe('NotesService (in-memory data)', () => {
  let svc: NotesService;
  let store: DataStore;
  let scheduled: number;

  beforeEach(async () => {
    scheduled = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: DataGateway, useClass: MockGateway },
        { provide: AuthService, useValue: { userId: signal('dev-user') } },
        { provide: CalendarService, useValue: { scheduleNotifications: () => (scheduled++, Promise.resolve(0)) } },
      ],
    });
    svc = TestBed.inject(NotesService);
    store = TestBed.inject(DataStore);
    await svc.load();
  });

  // ---------------------------------------------------------------- CRUD

  it('creates a note with sanitised content and clean tags', async () => {
    const n = await svc.create({ title: 'Plan\nB', content: '<p onclick="x()">Hi <script>bad()</script><b>there</b></p>', tags: ['#Work', 'work', 'home'] });
    expect(svc.byId(n.id)).toBeTruthy();
    expect(n.title).toBe('Plan B');
    expect(n.content).toBe('<p>Hi <b>there</b></p>');
    expect(n.tags).toEqual(['Work', 'home']);
    expect(n.color).toBe('default');
    expect(svc.textOf(n)).toBe('Hi there');
  });

  it('reads notes back after a reload', async () => {
    const n = await svc.create({ title: 'Persisted' });
    await svc.load(true);
    expect(svc.byId(n.id)?.title).toBe('Persisted');
  });

  it('updates title and text and moves "last modified" only when they change', async () => {
    const n = await svc.create({ title: 'A', content: 'one' });
    await new Promise((r) => setTimeout(r, 5));
    const edited = await svc.update(n.id, { content: '<p>two</p>' });
    expect(edited.content).toBe('<p>two</p>');
    expect(edited.edited_at > n.edited_at).toBe(true);
    const pinned = await svc.togglePin(edited);
    expect(pinned.is_pinned).toBe(true);
    expect(pinned.edited_at).toBe(edited.edited_at);
  });

  it('refuses invalid input without saving', async () => {
    const before = svc.notes().length;
    await expect(svc.create({ title: 'x'.repeat(201) })).rejects.toBeInstanceOf(DataError);
    await expect(svc.create({ folder_id: 'no-such-folder' })).rejects.toThrow(/folder/);
    expect(svc.notes().length).toBe(before);
    await expect(svc.update('missing', { title: 'x' })).rejects.toThrow(/no longer exists/);
  });

  it('pins, favorites and archives (archiving unpins)', async () => {
    let n = await svc.create({ title: 'State' });
    n = await svc.togglePin(n);
    n = await svc.toggleFavorite(n);
    expect(svc.counts().pinned).toBeGreaterThanOrEqual(1);
    n = await svc.setArchived(n, true);
    expect(n.is_archived).toBe(true);
    expect(n.is_pinned).toBe(false);
    expect(svc.list({ view: 'archived' }, 'edited').map((x) => x.id)).toContain(n.id);
    expect(svc.list({ view: 'all' }, 'edited').map((x) => x.id)).not.toContain(n.id);
  });

  // ---------------------------------------------------------------- trash

  it('moves to Trash, restores, and deletes for good', async () => {
    const n = await svc.create({ title: 'Bin me' });
    await svc.trash(n);
    expect(svc.list({ view: 'trash' }, 'edited').map((x) => x.id)).toEqual([n.id]);
    expect(svc.list({ view: 'all' }, 'edited').map((x) => x.id)).not.toContain(n.id);
    await svc.restore(svc.byId(n.id)!);
    expect(svc.byId(n.id)?.trashed_at).toBeNull();
    await svc.trash(svc.byId(n.id)!);
    await svc.deleteForever(svc.byId(n.id)!);
    expect(svc.byId(n.id)).toBeUndefined();
    await svc.load(true);
    expect(svc.byId(n.id)).toBeUndefined();
  });

  it('empties Trash', async () => {
    const a = await svc.create({ title: 'a' });
    const b = await svc.create({ title: 'b' });
    await svc.trash(a);
    await svc.trash(b);
    expect(await svc.emptyTrash()).toBe(2);
    expect(svc.counts().trash).toBe(0);
  });

  it('purges notes kept in Trash longer than 30 days', async () => {
    const n = await svc.create({ title: 'old' });
    await store.notes.patch(n.id, { trashed_at: new Date(Date.now() - 40 * 86_400_000).toISOString() });
    expect(await svc.purgeExpiredTrash()).toBe(1);
    expect(svc.byId(n.id)).toBeUndefined();
  });

  // ---------------------------------------------------------------- duplicate, share

  it('duplicates a note with its files, without pin or reminder', async () => {
    let n = await svc.create({ title: 'Original', content: '<p>Body</p>', tags: ['x'] });
    await svc.attach(n.id, [pdf()]);
    n = await svc.togglePin(n);
    const copy = await svc.duplicate(n);
    expect(copy.id).not.toBe(n.id);
    expect(copy.title).toBe('Original (copy)');
    expect(copy.content).toBe(n.content);
    expect(copy.tags).toEqual(['x']);
    expect(copy.is_pinned).toBe(false);
    expect(svc.filesOf(copy.id).length).toBe(1);
  });

  it('builds share text from title and plain text', async () => {
    const n = await svc.create({ title: 'List', content: '<ul data-check="1"><li data-done="1">Milk</li><li>Eggs</li></ul>' });
    expect(svc.shareText(n)).toBe('List\n\n[x] Milk\n[ ] Eggs');
    expect(svc.statsOf(n).words).toBe(3);
  });

  // ---------------------------------------------------------------- reminders

  it('sets and clears reminders and reschedules phone notifications', async () => {
    const n = await svc.create({ title: 'Call' });
    const at = new Date(Date.now() + 3_600_000).toISOString();
    await svc.setReminder(n, at);
    expect(svc.byId(n.id)?.reminder_at).toBe(at);
    expect(svc.withReminders().map((x) => x.id)).toContain(n.id);
    await expect(svc.setReminder(n, new Date(Date.now() - 60_000).toISOString())).rejects.toThrow(/future/);
    await svc.setReminder(svc.byId(n.id)!, null);
    expect(svc.byId(n.id)?.reminder_at).toBeNull();
    expect(scheduled).toBe(2);
  });

  // ---------------------------------------------------------------- folders, categories, tags

  it('creates, renames and deletes folders; notes stay but leave the folder', async () => {
    const f = await svc.addFolder('folder', ' Work ', 'blue');
    expect(f.name).toBe('Work');
    await expect(svc.addFolder('folder', 'work', 'red')).rejects.toThrow(/already/);
    const c = await svc.addFolder('category', 'Work', 'green');
    const n = await svc.create({ title: 'In folder', folder_id: f.id, category_id: c.id });
    await expect(svc.create({ folder_id: c.id })).rejects.toThrow(/folder/);
    expect(svc.notesIn(f)).toBe(1);
    const renamed = await svc.renameFolder(f, 'Office', 'teal');
    expect(renamed.name).toBe('Office');
    await svc.deleteFolder(renamed);
    expect(svc.folders().map((x) => x.id)).not.toContain(f.id);
    expect(svc.byId(n.id)?.folder_id).toBeNull();
    expect(svc.byId(n.id)?.category_id).toBe(c.id);
  });

  it('renames and removes tags on every note', async () => {
    const a = await svc.create({ title: 'a', tags: ['idea', 'x'] });
    const b = await svc.create({ title: 'b', tags: ['Idea'] });
    expect(await svc.renameTag('idea', 'ideas')).toBe(2);
    expect(svc.byId(a.id)?.tags).toEqual(['ideas', 'x']);
    expect(svc.byId(b.id)?.tags).toEqual(['ideas']);
    expect(await svc.removeTag('IDEAS')).toBe(2);
    expect(svc.byId(a.id)?.tags).toEqual(['x']);
  });

  // ---------------------------------------------------------------- attachments

  it('attaches files once, and deletes the stored file only when no note uses it', async () => {
    const a = await svc.create({ title: 'a' });
    const b = await svc.create({ title: 'b' });
    expect(await svc.attach(a.id, [pdf()])).toBe(1);
    expect(await svc.attach(a.id, [pdf()])).toBe(0);
    expect(await svc.attach(b.id, [pdf()])).toBe(1);
    const [fa] = svc.filesOf(a.id);
    expect(fa.doc.bucket).toBe('note-attachments');
    await svc.removeFile(fa);
    expect(svc.filesOf(a.id)).toEqual([]);
    expect(store.documents.items().some((d) => d.id === fa.doc.id)).toBe(true);
    await svc.deleteForever(svc.byId(b.id)!);
    expect(store.documents.items().some((d) => d.id === fa.doc.id)).toBe(false);
  });

  it('refuses unsupported files', async () => {
    const n = await svc.create({ title: 'a' });
    await expect(svc.attach(n.id, [new File(['x'], 'a.exe', { type: 'application/x-msdownload' })])).rejects.toThrow(/only PDF/);
  });

  // ---------------------------------------------------------------- lists

  it('searches and remembers recently viewed notes', async () => {
    const n = await svc.create({ title: 'Ooty trip', content: '<p>Pack the woollens</p>' });
    expect(svc.list({ view: 'all', query: 'woollens' }, 'edited').map((x) => x.id)).toEqual([n.id]);
    expect(svc.recent()[0]?.id).toBe(n.id);
  });
});
