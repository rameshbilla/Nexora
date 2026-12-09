import { VaultDocument, VaultEntity, VaultSource } from '../models/domain';
import {
  accessOf,
  cleanDetails,
  deadlines,
  expiryState,
  filterDocuments,
  last4Of,
  maskedNumber,
  NO_VAULT_FILTERS,
  parseLink,
  suggestedRenewal,
  VaultSearchContext,
} from './personal-vault';
import { buildReminderDrafts } from './reminders';

const doc = (p: Partial<VaultDocument> = {}): VaultDocument => ({
  id: 'd1',
  user_id: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
  category: 'identity',
  doc_type: 'passport',
  custom_category_id: null,
  person_id: null,
  entity_id: null,
  title: 'My passport',
  description: '',
  number_last4: '4321',
  issuing_authority: 'Passport Seva',
  issue_date: null,
  expiry_date: null,
  renewal_months: null,
  notes: '',
  is_favourite: false,
  is_important: false,
  reminders_on: true,
  reminder_days: [90, 60, 30, 15, 7, 1, 0],
  last_accessed_at: null,
  ...p,
});

const source = (p: Partial<VaultSource> = {}): VaultSource => ({
  id: 's1',
  user_id: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
  document_id: 'd1',
  source_type: 'device',
  provider: 'files',
  label: '',
  device_id: 'dev-a',
  device_label: 'Pixel',
  web_url: null,
  provider_file_id: null,
  file_name: 'passport.pdf',
  mime_type: 'application/pdf',
  size_bytes: 1000,
  permission_status: 'available',
  last_verified_at: null,
  last_accessed_at: null,
  ...p,
});

const vehicle = (details: Record<string, string>): VaultEntity => ({
  id: 'e1',
  user_id: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
  entity_type: 'vehicle',
  title: 'Swift',
  person_id: null,
  details,
  notes: '',
});

const ctx = (p: Partial<VaultSearchContext> = {}): VaultSearchContext => ({
  persons: new Map(),
  entities: new Map(),
  sourcesByDoc: new Map(),
  tagsByDoc: new Map(),
  tagNames: new Map(),
  categoryNames: new Map(),
  today: new Date(2026, 11, 8),
  ...p,
});

describe('personal vault: numbers', () => {
  it('keeps only the last 4 characters of an ID number', () => {
    expect(last4Of('1234 5678 9012')).toBe('9012');
    expect(last4Of('abcde1234f')).toBe('234F');
    expect(last4Of(' - ')).toBeNull();
    expect(maskedNumber('9012')).toBe('•••• 9012');
    expect(maskedNumber(null)).toBe('');
  });
});

describe('personal vault: links', () => {
  it('accepts https only', () => {
    expect(parseLink('http://example.com/a')).toBeNull();
    expect(parseLink('javascript:alert(1)')).toBeNull();
    expect(parseLink('file:///sdcard/a.pdf')).toBeNull();
    expect(parseLink('data:text/html,hi')).toBeNull();
    expect(parseLink('https://user:pw@example.com/a')).toBeNull();
    expect(parseLink('localhost')).toBeNull();
  });

  it('adds https to a bare host and treats unknown hosts as web links', () => {
    expect(parseLink('example.com/x')).toEqual({ url: 'https://example.com/x', provider: 'web', sourceType: 'web', fileId: null });
  });

  it('recognises Google Drive and reads the file id', () => {
    const a = parseLink('https://drive.google.com/file/d/1AbC_def-GHIjk/view?usp=sharing');
    expect(a?.provider).toBe('google_drive');
    expect(a?.sourceType).toBe('cloud');
    expect(a?.fileId).toBe('1AbC_def-GHIjk');
    expect(parseLink('https://drive.google.com/open?id=1XyZ12345')?.fileId).toBe('1XyZ12345');
  });

  it('recognises OneDrive and Dropbox', () => {
    expect(parseLink('https://1drv.ms/b/s!abc')?.provider).toBe('onedrive');
    expect(parseLink('https://contoso.sharepoint.com/x')?.provider).toBe('onedrive');
    expect(parseLink('https://www.dropbox.com/s/abc/file.pdf')?.provider).toBe('dropbox');
  });
});

describe('personal vault: where a file opens', () => {
  const here = { native: true, deviceId: 'dev-a', hasLocalRef: (id: string) => id === 's1' };

  it('opens links anywhere', () => {
    expect(accessOf(source({ source_type: 'cloud', device_id: null, web_url: 'https://x.com' }), { ...here, native: false })).toBe('link');
  });

  it('opens phone files only on the phone that linked them', () => {
    expect(accessOf(source(), here)).toBe('here');
    expect(accessOf(source(), { ...here, deviceId: 'dev-b' })).toBe('elsewhere');
    expect(accessOf(source(), { ...here, native: false })).toBe('phone_only');
  });

  it('reports a lost reference after a reinstall', () => {
    expect(accessOf(source({ id: 's2' }), here)).toBe('lost');
  });
});

describe('personal vault: expiry', () => {
  const today = new Date(2026, 11, 8);

  it('classifies expiry dates', () => {
    expect(expiryState(null, today)).toBe('none');
    expect(expiryState('2026-12-01', today)).toBe('expired');
    expect(expiryState('2026-12-20', today)).toBe('expiring');
    expect(expiryState('2027-06-01', today)).toBe('valid');
  });

  it('suggests a renewal date only for past expiries with a cycle', () => {
    expect(suggestedRenewal({ expiry_date: '2026-11-01', renewal_months: 12 }, today)).toBe('2027-11-01');
    expect(suggestedRenewal({ expiry_date: '2024-01-10', renewal_months: 12 }, today)).toBe('2027-01-10');
    expect(suggestedRenewal({ expiry_date: '2027-11-01', renewal_months: 12 }, today)).toBeNull();
    expect(suggestedRenewal({ expiry_date: '2026-11-01', renewal_months: null }, today)).toBeNull();
  });
});

describe('personal vault: deadlines and reminders', () => {
  it('collects document expiries and vehicle dates, skipping duplicates', () => {
    const docs = [doc({ id: 'd1', expiry_date: '2027-03-01' }), doc({ id: 'd2', expiry_date: '2027-01-15', entity_id: 'e1', doc_type: 'other' }), doc({ id: 'd3' })];
    const out = deadlines(docs, [vehicle({ insurance_expiry: '2027-01-15', puc_expiry: '2027-02-10', registration_expiry: 'not-a-date' })]);
    expect(out.map((d) => d.key)).toEqual(['d-d2', 'e-e1-puc_expiry', 'd-d1']);
    expect(out[1].kind).toBe('PUC');
    expect(out[1].link).toBe('/vault/group/e1');
  });

  it('ignores deleted documents and groups', () => {
    expect(deadlines([doc({ expiry_date: '2027-01-01', deleted_at: '2026-12-01T00:00:00Z' })], [{ ...vehicle({ puc_expiry: '2027-01-01' }), deleted_at: '2026-12-01T00:00:00Z' }])).toEqual([]);
  });

  it('builds reminders that name only the document type, one per lead day', () => {
    const today = new Date(2026, 11, 8);
    const list = deadlines([doc({ number_last4: '9012', title: 'Ravi passport', expiry_date: '2027-01-07', reminder_days: [30, 7, 0] })], []);
    const drafts = buildReminderDrafts({ bills: [], loans: [], policies: [], subscriptions: [], vaultDeadlines: list }, [3], today);
    expect(drafts.length).toBe(3);
    for (const d of drafts) {
      expect(d.entity_type).toBe('vault');
      expect(d.title).toBe('Passport expires');
      expect(d.title + d.subtitle).not.toContain('9012');
      expect(d.title + d.subtitle).not.toContain('Ravi');
    }
    expect(new Set(drafts.map((d) => d.dedupe_key)).size).toBe(3);
  });

  it('keeps two vehicle dates on the same day apart and respects reminders off', () => {
    const today = new Date(2026, 11, 8);
    const list = deadlines([doc({ expiry_date: '2027-02-10', reminders_on: false })], [vehicle({ insurance_expiry: '2027-02-10', puc_expiry: '2027-02-10' })]);
    const drafts = buildReminderDrafts({ bills: [], loans: [], policies: [], subscriptions: [], vaultDeadlines: list }, [3], today);
    // Vehicle dates only (the 90-day lead is already past: 6 each); the document has reminders off.
    expect(drafts.length).toBe(12);
    expect(new Set(drafts.map((d) => d.dedupe_key)).size).toBe(12);
  });
});

describe('personal vault: search and filters', () => {
  const docs = [
    doc({ id: 'a', title: 'Aadhaar', doc_type: 'aadhaar', created_at: '2026-03-01T00:00:00Z', person_id: 'p1', is_favourite: true }),
    doc({ id: 'b', title: 'Degree', category: 'education', doc_type: 'degree', created_at: '2026-05-01T00:00:00Z', expiry_date: '2026-12-20' }),
    doc({ id: 'c', title: 'Car RC', category: 'vehicle', doc_type: 'rc', created_at: '2026-04-01T00:00:00Z', custom_category_id: 'f1', expiry_date: '2026-01-01' }),
  ];

  it('sorts by most recent by default', () => {
    expect(filterDocuments(docs, NO_VAULT_FILTERS, ctx()).map((d) => d.id)).toEqual(['b', 'c', 'a']);
  });

  it('filters by category, folder, person, favourites and expiry', () => {
    const f = NO_VAULT_FILTERS;
    expect(filterDocuments(docs, { ...f, category: 'education' }, ctx()).map((d) => d.id)).toEqual(['b']);
    expect(filterDocuments(docs, { ...f, category: 'custom:f1' }, ctx()).map((d) => d.id)).toEqual(['c']);
    expect(filterDocuments(docs, { ...f, personId: 'p1' }, ctx()).map((d) => d.id)).toEqual(['a']);
    expect(filterDocuments(docs, { ...f, favourites: true }, ctx()).map((d) => d.id)).toEqual(['a']);
    expect(filterDocuments([...docs, doc({ id: 'i', is_important: true })], { ...f, favourites: true }, ctx()).map((d) => d.id)).toEqual(['a', 'i']);
    expect(filterDocuments(docs, { ...f, expiry: 'expired' }, ctx()).map((d) => d.id)).toEqual(['c']);
    expect(filterDocuments(docs, { ...f, expiry: 'expiring' }, ctx()).map((d) => d.id)).toEqual(['b']);
  });

  it('filters by tag and file provider', () => {
    const c = ctx({ tagsByDoc: new Map([['b', ['t1']]]), sourcesByDoc: new Map([['a', [source({ provider: 'google_drive' })]]]) });
    expect(filterDocuments(docs, { ...NO_VAULT_FILTERS, tagId: 't1' }, c).map((d) => d.id)).toEqual(['b']);
    expect(filterDocuments(docs, { ...NO_VAULT_FILTERS, provider: 'google_drive' }, c).map((d) => d.id)).toEqual(['a']);
    expect(filterDocuments(docs, { ...NO_VAULT_FILTERS, provider: 'none' }, c).map((d) => d.id)).toEqual(['b', 'c']);
  });

  it('searches title and tag names, all words', () => {
    const c = ctx({ tagsByDoc: new Map([['b', ['t1']]]), tagNames: new Map([['t1', 'College']]) });
    expect(filterDocuments(docs, { ...NO_VAULT_FILTERS, query: 'college' }, c).map((d) => d.id)).toEqual(['b']);
    expect(filterDocuments(docs, { ...NO_VAULT_FILTERS, query: 'car rc' }, c).map((d) => d.id)).toEqual(['c']);
    expect(filterDocuments(docs, { ...NO_VAULT_FILTERS, query: 'car degree' }, c)).toEqual([]);
  });
});

describe('personal vault: group details', () => {
  it('keeps only known fields and valid dates', () => {
    const out = cleanDetails('vehicle', { manufacturer: ' Maruti ', puc_expiry: '2027-01-01', insurance_expiry: 'soon', hacker: 'x' });
    expect(out['manufacturer']).toBe('Maruti');
    expect(out['puc_expiry']).toBe('2027-01-01');
    expect(out['insurance_expiry']).toBeUndefined();
    expect(out['hacker']).toBeUndefined();
  });
});
