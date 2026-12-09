import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { PickedRef } from '../../core/native/doc-ref';
import { DataStore } from '../../core/state/data-store';
import { parseLink, VAULT_REMINDER_DAYS } from '../../shared/domain/personal-vault';
import { CalendarService } from '../calendar/calendar.service';
import { VaultRefsService } from './vault-refs.service';
import { DocInput, VaultService } from './vault.service';

/** Phone-only references kept in memory, as the encrypted store would. */
class FakeRefs {
  readonly map = new Map<string, string>();
  readonly released: string[] = [];
  deviceInfo = () => Promise.resolve({ id: 'dev-a', label: 'Test phone' });
  deviceIdSync = () => 'dev-a';
  load = () => Promise.resolve();
  has = (id: string) => this.map.has(id);
  get = (id: string) => this.map.get(id) ?? null;
  set = (id: string, uri: string) => (this.map.set(id, uri), Promise.resolve());
  remove = (id: string) => {
    const uri = this.map.get(id);
    this.map.delete(id);
    if (uri && ![...this.map.values()].includes(uri)) this.released.push(uri);
    return Promise.resolve();
  };
}

const input = (p: Partial<DocInput> = {}): DocInput => ({
  category: 'identity',
  doc_type: 'passport',
  custom_category_id: null,
  person_id: null,
  entity_id: null,
  title: 'Passport',
  description: '',
  number_last4: '4321',
  issuing_authority: '',
  issue_date: null,
  expiry_date: '2030-01-01',
  renewal_months: 120,
  notes: '',
  is_favourite: false,
  is_important: false,
  reminders_on: true,
  reminder_days: [...VAULT_REMINDER_DAYS],
  last_accessed_at: null,
  ...p,
});

const picked = (uri: string): PickedRef => ({ uri, authority: 'com.android.providers.media.documents', provider: 'gallery', name: 'scan.jpg', size: 2048, mimeType: 'image/jpeg', persisted: true });

describe('VaultService (in-memory data)', () => {
  let svc: VaultService;
  let refs: FakeRefs;
  let store: DataStore;
  let scheduled: number;

  beforeEach(async () => {
    scheduled = 0;
    refs = new FakeRefs();
    TestBed.configureTestingModule({
      providers: [
        { provide: DataGateway, useClass: MockGateway },
        { provide: AuthService, useValue: { userId: signal('dev-user') } },
        { provide: CalendarService, useValue: { scheduleNotifications: () => (scheduled++, Promise.resolve(0)) } },
        { provide: VaultRefsService, useValue: refs },
      ],
    });
    svc = TestBed.inject(VaultService);
    store = TestBed.inject(DataStore);
    await svc.load();
  });

  it('saves a document and refreshes reminders', async () => {
    const d = await svc.saveDocument(null, input());
    expect(svc.documents().map((x) => x.id)).toEqual([d.id]);
    expect(svc.deadlines().length).toBe(1);
    expect(scheduled).toBe(1);
  });

  it('keeps the phone URI on the phone, never in the row', async () => {
    const d = await svc.saveDocument(null, input());
    expect(await svc.addDeviceSources(d.id, [picked('content://media/1')])).toBe(1);
    const [s] = svc.sourcesOf(d.id);
    expect(s.device_id).toBe('dev-a');
    expect(s.web_url).toBeNull();
    expect(JSON.stringify(s)).not.toContain('content://');
    expect(refs.get(s.id)).toBe('content://media/1');
  });

  it('adds https links only through parseLink', async () => {
    const d = await svc.saveDocument(null, input());
    await svc.addLinkSource(d.id, parseLink('https://drive.google.com/file/d/1AbCdEfGh/view')!);
    const [s] = svc.sourcesOf(d.id);
    expect(s.provider).toBe('google_drive');
    expect(s.provider_file_id).toBe('1AbCdEfGh');
    expect(svc.access(s)).toBe('link');
  });

  it('removing a source forgets only the reference', async () => {
    const d = await svc.saveDocument(null, input());
    await svc.addDeviceSources(d.id, [picked('content://media/1')]);
    await svc.removeSource(svc.sourcesOf(d.id)[0]);
    expect(svc.sourcesOf(d.id)).toEqual([]);
    expect(refs.map.size).toBe(0);
    expect(refs.released).toEqual(['content://media/1']);
    expect(svc.documents().length).toBe(1);
  });

  it('deleting a document removes its sources, tags and phone references', async () => {
    const d = await svc.saveDocument(null, input());
    await svc.addDeviceSources(d.id, [picked('content://media/1'), picked('content://media/2')]);
    const tag = await svc.tagByName('Travel');
    await svc.setTags(d.id, [tag.id]);
    await svc.deleteDocument(d.id);
    expect(svc.documents()).toEqual([]);
    expect(store.vaultSources.items().filter((s) => s.document_id === d.id)).toEqual([]);
    expect(svc.tagsByDoc().get(d.id)).toBeUndefined();
    expect(refs.map.size).toBe(0);
    expect(svc.tags().map((t) => t.name)).toEqual(['Travel']);
  });

  it('relinking points the same source at a new file', async () => {
    const d = await svc.saveDocument(null, input());
    await svc.addDeviceSources(d.id, [picked('content://media/1')]);
    const s = svc.sourcesOf(d.id)[0];
    await svc.relink(s, picked('content://media/9'));
    expect(svc.sourcesOf(d.id).map((x) => x.id)).toEqual([s.id]);
    expect(refs.get(s.id)).toBe('content://media/9');
  });

  it('reuses a tag by name and sets tags exactly', async () => {
    const d = await svc.saveDocument(null, input());
    const a = await svc.tagByName('Travel');
    const b = await svc.tagByName('travel ');
    expect(b.id).toBe(a.id);
    const c = await svc.tagByName('Urgent');
    await svc.setTags(d.id, [a.id, c.id]);
    await svc.setTags(d.id, [c.id]);
    expect(svc.tagIdsOf(d.id)).toEqual([c.id]);
  });

  it('deleting a person or folder keeps their documents', async () => {
    const p = await svc.savePerson(null, {
      display_name: 'Ravi', relationship: 'child', full_name: '', date_of_birth: null, gender: '', blood_group: '', email: '', phone: '',
      permanent_address: '', current_address: '', emergency_name: '', emergency_phone: '', nationality: '',
    });
    const f = await svc.addCategory('Medical');
    const d = await svc.saveDocument(null, input({ person_id: p.id, custom_category_id: f.id }));
    await svc.deletePerson(p.id);
    await svc.deleteCategory(f.id);
    const kept = svc.doc(d.id)!;
    expect(kept.person_id).toBeNull();
    expect(kept.custom_category_id).toBeNull();
  });

  it('share skips files on another phone and never sends the document number', async () => {
    const d = await svc.saveDocument(null, input({ number_last4: '9876' }));
    await svc.addDeviceSources(d.id, [picked('content://media/1')]);
    // In tests the app is not native, so the phone file cannot be shared from here.
    expect(await svc.share(d)).toEqual({ result: 'nothing', skipped: 1 });
    await svc.addLinkSource(d.id, parseLink('https://drive.google.com/file/d/1AbCdEfGh/view')!);
    const sent: string[] = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: (x: { title: string; text: string }) => (sent.push(x.title + x.text), Promise.resolve()) });
    try {
      expect(await svc.share(d)).toEqual({ result: 'shared', skipped: 1 });
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
    expect(sent.length).toBe(1);
    expect(sent[0]).toContain('https://drive.google.com/file/d/1AbCdEfGh/view');
    expect(sent[0]).not.toContain('9876');
  });
});
