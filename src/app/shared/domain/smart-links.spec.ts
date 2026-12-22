import { SmartLink } from '../models/domain';
import {
  applyLinkFilters,
  expiryInfo,
  firstUrlIn,
  gmailUrlFor,
  isOtpText,
  linkDueEvents,
  linkShareText,
  linkReminderDrafts,
  matchesQuery,
  NO_LINK_FILTERS,
  normalizeUrl,
  openUrlOf,
  parseDriveUrl,
  parseGmailUrl,
  parseTags,
  searchText,
  sharedUrlOnly,
  sortLinks,
  sourceForUrl,
  whatsappChatUrl,
} from './smart-links';

function link(p: Partial<SmartLink> = {}): SmartLink {
  return {
    id: p.id ?? 'l1',
    user_id: 'u1',
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    deleted_at: null,
    title: 'Car insurance',
    source_type: 'document',
    original_url: null,
    external_reference_id: null,
    mime_type: null,
    description: '',
    category_id: null,
    tags: [],
    sender_name: null,
    contact_name: null,
    message_content: null,
    notes: '',
    icon: null,
    document_date: null,
    expiry_date: null,
    reminder_days: [30, 7, 1],
    reminders_on: true,
    expiry_history: [],
    is_favorite: false,
    is_important: false,
    is_pinned: false,
    quick_access_order: null,
    last_accessed_at: null,
    access_count: 0,
    ...p,
  };
}

describe('smart links: URLs', () => {
  it('accepts http(s) and adds https to a bare domain', () => {
    expect(normalizeUrl('https://www.onlinesbi.sbi/')).toBe('https://www.onlinesbi.sbi/');
    expect(normalizeUrl('  irctc.co.in ')).toBe('https://irctc.co.in/');
    expect(normalizeUrl('irctc.co.in/nget/train-search')).toBe('https://irctc.co.in/nget/train-search');
  });

  it('refuses unsafe or invalid addresses', () => {
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('data:text/html,hi')).toBeNull();
    expect(normalizeUrl('file:///sdcard/a.pdf')).toBeNull();
    expect(normalizeUrl('https://bank.com@evil.example/')).toBeNull();
    expect(normalizeUrl('not a url')).toBeNull();
    expect(normalizeUrl('hello')).toBeNull();
    expect(normalizeUrl('')).toBeNull();
  });

  it('reads Drive, Docs, Sheets, Slides and folder links', () => {
    expect(parseDriveUrl('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit')).toEqual({ id: '1AbCdEfGhIjKlMnOp', kind: 'doc' });
    expect(parseDriveUrl('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit#gid=0')).toEqual({ id: '1AbCdEfGhIjKlMnOp', kind: 'sheet' });
    expect(parseDriveUrl('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit')).toEqual({ id: '1AbCdEfGhIjKlMnOp', kind: 'slide' });
    expect(parseDriveUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing')).toEqual({ id: '1AbCdEfGhIjKlMnOp', kind: 'folder' });
    expect(parseDriveUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=drive_link')).toEqual({ id: '1AbCdEfGhIjKlMnOp', kind: 'file' });
    expect(parseDriveUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp')).toEqual({ id: '1AbCdEfGhIjKlMnOp', kind: 'file' });
    expect(parseDriveUrl('https://example.com/file/d/1AbCdEfGhIjKlMnOp')).toBeNull();
  });

  it('reads and builds Gmail links', () => {
    expect(parseGmailUrl('https://mail.google.com/mail/u/0/#inbox/FMfcgzQXJWdzvbKkqLcZ')).toBe('FMfcgzQXJWdzvbKkqLcZ');
    expect(parseGmailUrl('https://example.com/#inbox/FMfcgzQXJWdzvbKkqLcZ')).toBeNull();
    expect(gmailUrlFor('18c2ab34cd56ef78', 'me@gmail.com')).toBe('https://mail.google.com/mail/?authuser=me%40gmail.com#all/18c2ab34cd56ef78');
  });

  it('picks the form for a shared link', () => {
    expect(sourceForUrl('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit')).toBe('drive');
    expect(sourceForUrl('https://mail.google.com/mail/u/0/#inbox/FMfcgzQXJWdzvbKkqLcZ')).toBe('gmail');
    expect(sourceForUrl('https://www.irctc.co.in/')).toBe('website');
    expect(sharedUrlOnly(' https://www.irctc.co.in/ ')).toBe('https://www.irctc.co.in/');
    expect(sharedUrlOnly('Rs 500 debited. Visit https://bank.in')).toBeNull();
    expect(firstUrlIn('Track at https://bank.in/t/123. Thanks')).toBe('https://bank.in/t/123');
  });

  it('opens WhatsApp chats only for phone numbers', () => {
    expect(whatsappChatUrl('98765 43210')).toBe('https://wa.me/919876543210');
    expect(whatsappChatUrl('Family group')).toBeNull();
    expect(openUrlOf(link({ source_type: 'whatsapp', contact_name: '9876543210' }))).toBe('https://wa.me/919876543210');
    expect(openUrlOf(link({ source_type: 'sms' }))).toBeNull();
  });
});

describe('smart links: privacy', () => {
  it('flags OTP messages', () => {
    expect(isOtpText('123456 is your OTP for login. Do not share.')).toBe(true);
    expect(isOtpText('Your verification code is 4821')).toBe(true);
    expect(isOtpText('EMI of Rs 12,500 for loan XX12 received. Thank you.')).toBe(false);
  });
});

describe('smart links: tags, search, filters, sort', () => {
  it('cleans tags', () => {
    expect(parseTags('Tax, #2026 , tax,, School fees')).toEqual(['tax', '2026', 'school fees']);
  });

  it('searches every field, all words', () => {
    const l = link({ title: 'School fee receipt', sender_name: 'DPS Office', tags: ['fees'], original_url: 'https://www.dps.edu/pay' });
    const text = searchText(l, 'Education');
    expect(matchesQuery(text, 'dps fee')).toBe(true);
    expect(matchesQuery(text, '#fees')).toBe(true);
    expect(matchesQuery(text, 'education')).toBe(true);
    expect(matchesQuery(text, 'insurance')).toBe(false);
  });

  it('filters and keeps pinned first', () => {
    const a = link({ id: 'a', title: 'B', is_favorite: true, created_at: '2026-12-03T00:00:00Z' });
    const b = link({ id: 'b', title: 'A', is_pinned: true, created_at: '2026-12-01T00:00:00Z' });
    const c = link({ id: 'c', title: 'C', source_type: 'website', created_at: '2026-12-02T00:00:00Z' });
    expect(applyLinkFilters([a, b, c], { ...NO_LINK_FILTERS, favorite: true }, () => '').map((l) => l.id)).toEqual(['a']);
    expect(applyLinkFilters([a, b, c], { ...NO_LINK_FILTERS, source: 'website' }, () => '').map((l) => l.id)).toEqual(['c']);
    expect(sortLinks([a, b, c], 'added').map((l) => l.id)).toEqual(['b', 'a', 'c']);
    expect(sortLinks([a, b, c], 'title').map((l) => l.id)).toEqual(['b', 'a', 'c']);
    expect(sortLinks([a, c], 'oldest').map((l) => l.id)).toEqual(['c', 'a']);
  });
});

describe('smart links: expiry', () => {
  const today = new Date(2026, 11, 22);

  it('describes days left', () => {
    expect(expiryInfo(link({ expiry_date: '2026-12-22' }), today)).toEqual({ days: 0, state: 'today', label: 'Expires today' });
    expect(expiryInfo(link({ expiry_date: '2026-12-29' }), today)?.state).toBe('soon');
    expect(expiryInfo(link({ expiry_date: '2026-12-20' }), today)?.label).toBe('Expired 2 days ago');
    expect(expiryInfo(link(), today)).toBeNull();
  });

  it('builds phone reminders at the chosen lead days, future ones only', () => {
    const drafts = linkReminderDrafts([link({ expiry_date: '2027-01-10', reminder_days: [30, 7, 0] })], today);
    expect(drafts.map((d) => d.remind_at.slice(0, 10))).toEqual(['2027-01-03', '2027-01-10']);
    expect(drafts[0].entity_type).toBe('link');
    expect(linkReminderDrafts([link({ expiry_date: '2027-01-10', reminders_on: false })], today)).toEqual([]);
  });

  it('keeps renewed dates on the calendar as done', () => {
    const l = link({ expiry_date: '2027-12-01', expiry_history: ['2026-12-01'] });
    const ev = linkDueEvents([l], '2026-11-01', '2027-12-31', '2026-12-22');
    expect(ev.map((e) => [e.date, e.status])).toEqual([
      ['2026-12-01', 'paid'],
      ['2027-12-01', 'upcoming'],
    ]);
    expect(ev[1].link).toBe('/links/l1');
  });
});

describe('smart links: share text', () => {
  it('shares title and link, never personal notes or tags', () => {
    const t = linkShareText(link({ title: 'SBI Net Banking', source_type: 'website', original_url: 'https://onlinesbi.sbi/', description: 'Personal login', notes: 'secret note', tags: ['private'] }));
    expect(t).toBe('SBI Net Banking\nhttps://onlinesbi.sbi/\n\nPersonal login');
  });

  it('shares the saved message with who sent it, and the expiry date', () => {
    const t = linkShareText(link({ title: 'EMI paid', source_type: 'sms', message_content: 'EMI of Rs 12,500 received.', sender_name: 'HDFCBK', expiry_date: '2027-01-05' }));
    expect(t).toBe('EMI paid\nFrom: HDFCBK\n\nEMI of Rs 12,500 received.\n\nExpires on 05-01-2027');
  });
});
