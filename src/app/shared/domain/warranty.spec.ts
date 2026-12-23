import { WarrantyCoverage, WarrantyDocument, WarrantyProduct } from '../models/domain';
import { buildDueEvents } from './calendar-events';
import { buildReminderDrafts } from './reminders';
import {
  coverEnd,
  DEFAULT_REMINDER_DAYS,
  durationLabel,
  expiryFrom,
  filterViews,
  guessRole,
  leftLabel,
  monthsBetween,
  normalizeReminderDays,
  normalizeVehicleNumber,
  statusOf,
  summarize,
  upcomingExpiries,
  uploadError,
  viewOf,
} from './warranty';

const product = (p: Partial<WarrantyProduct> = {}): WarrantyProduct => ({
  id: 'w1',
  user_id: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
  name: 'Samsung 55" TV',
  brand: 'Samsung',
  model_number: 'UA55CU8000',
  serial_number: 'SN12345',
  vehicle_number: '',
  category: 'tv_audio',
  purchase_date: '2026-01-10',
  purchase_price: 54_990_00,
  seller_name: 'Croma',
  seller_contact: '',
  invoice_number: 'INV-778',
  warranty_provider: 'Samsung India',
  warranty_type: 'manufacturer',
  warranty_start: '2026-01-10',
  warranty_months: 12,
  warranty_expiry: '2027-01-09',
  coverage: '',
  support_phone: '',
  support_email: '',
  support_url: '',
  notes: '',
  reminder_days: [...DEFAULT_REMINDER_DAYS],
  reminders_on: true,
  ...p,
});

const cover = (p: Partial<WarrantyCoverage> = {}): WarrantyCoverage => ({
  id: 'c1',
  user_id: 'u1',
  created_at: '',
  updated_at: '',
  deleted_at: null,
  product_id: 'w1',
  provider: 'OneAssist',
  cover_type: 'extended',
  plan_number: '',
  start_date: '2027-01-10',
  expiry_date: '2029-01-09',
  cost: 4_999_00,
  coverage: '',
  ...p,
});

const doc = (p: Partial<WarrantyDocument> = {}): WarrantyDocument => ({ id: 'd1', user_id: 'u1', created_at: '', updated_at: '', deleted_at: null, product_id: 'w1', document_id: 'f1', doc_role: 'invoice', ...p });

describe('warranty dates', () => {
  it('ends the day before the same date N months later', () => {
    expect(expiryFrom('2026-01-10', 12)).toBe('2027-01-09');
    expect(expiryFrom('2026-01-31', 1)).toBe('2026-02-27');
    expect(expiryFrom('2026-03-01', 24)).toBe('2028-02-29');
    expect(expiryFrom('2026-03-01', 0)).toBeNull();
    expect(expiryFrom(null, 12)).toBeNull();
  });

  it('finds the whole-month duration between start and end, else null', () => {
    expect(monthsBetween('2026-01-10', '2027-01-09')).toBe(12);
    expect(monthsBetween('2026-01-10', '2028-01-09')).toBe(24);
    expect(monthsBetween('2026-01-10', '2026-07-09')).toBe(6);
    expect(monthsBetween('2026-01-10', '2026-07-20')).toBeNull();
    expect(monthsBetween('2026-01-10', '2025-01-10')).toBeNull();
  });

  it('labels durations', () => {
    expect(durationLabel(12)).toBe('1 year');
    expect(durationLabel(36)).toBe('3 years');
    expect(durationLabel(18)).toBe('1 yr 6 mo');
    expect(durationLabel(6)).toBe('6 months');
  });

  it('is active, expiring soon (30 days), expired, or has no date', () => {
    const today = new Date(2026, 11, 8);
    expect(statusOf('2027-06-01', today)).toBe('active');
    expect(statusOf('2027-01-07', today)).toBe('expiring');
    expect(statusOf('2026-12-08', today)).toBe('expiring'); // last day still covered
    expect(statusOf('2026-12-07', today)).toBe('expired');
    expect(statusOf(null, today)).toBe('none');
    expect(leftLabel('2026-12-08', today)).toBe('Expires today');
    expect(leftLabel('2026-12-05', today)).toBe('Expired 3 days ago');
  });

  it('uses whichever cover ends last (own warranty or extended / AMC)', () => {
    const p = product();
    expect(coverEnd(p, [])).toBe('2027-01-09');
    expect(coverEnd(p, [cover()])).toBe('2029-01-09');
    expect(coverEnd(p, [cover({ deleted_at: '2026-02-01' })])).toBe('2027-01-09');
    expect(coverEnd(p, [cover({ product_id: 'other' })])).toBe('2027-01-09');
    expect(coverEnd(product({ warranty_expiry: null }), [cover()])).toBe('2029-01-09');
  });
});

describe('warranty dashboard', () => {
  const today = new Date(2026, 11, 8);
  const views = [
    viewOf(product({ id: 'a', name: 'Fridge', category: 'appliance', warranty_expiry: '2026-12-20', purchase_price: 30_000_00 }), [], [doc({ product_id: 'a' })], today),
    viewOf(product({ id: 'b', name: 'iPhone', brand: 'Apple', category: 'mobile', serial_number: 'F2LXQ', warranty_expiry: '2027-09-01', purchase_price: 80_000_00 }), [], [], today),
    viewOf(product({ id: 'c', name: 'Mixer', category: 'kitchen', warranty_expiry: '2025-01-01', purchase_price: 3_000_00 }), [], [], today),
    viewOf(product({ id: 'd', name: 'Chair', category: 'furniture', warranty_expiry: null, purchase_price: null }), [], [], today),
  ];

  it('counts products by status and the value still covered', () => {
    expect(summarize(views, 1)).toEqual({ total: 4, active: 1, expiring: 1, expired: 1, noDate: 1, documents: 1, coveredValue: 110_000_00 });
    expect(views[0].documents).toBe(1);
  });

  it('lists upcoming deadlines soonest first, without expired ones', () => {
    expect(upcomingExpiries(views, 90).map((v) => v.product.id)).toEqual(['a']);
    expect(upcomingExpiries(views, 400).map((v) => v.product.id)).toEqual(['a', 'b']);
  });

  it('searches every word across name, brand, serial and more; filters by status and category', () => {
    const f = { query: '', status: 'all' as const, category: 'all' as const };
    expect(filterViews(views, { ...f, query: 'apple f2lx' }).map((v) => v.product.id)).toEqual(['b']);
    expect(filterViews(views, { ...f, query: 'croma' })).toHaveLength(4);
    expect(filterViews(views, { ...f, status: 'expired' }).map((v) => v.product.id)).toEqual(['c']);
    expect(filterViews(views, { ...f, category: 'kitchen' }).map((v) => v.product.id)).toEqual(['c']);
    expect(filterViews(views, { ...f, query: 'nothing-like-this' })).toEqual([]);
  });

  it('finds a vehicle by its number, with or without spaces', () => {
    const f = { query: '', status: 'all' as const, category: 'all' as const };
    const bike = viewOf(product({ id: 'e', name: 'Activa', category: 'vehicle', vehicle_number: 'TS 09 AB 1234' }), [], [], today);
    expect(filterViews([...views, bike], { ...f, query: 'ts09ab1234' }).map((v) => v.product.id)).toEqual(['e']);
    expect(filterViews([...views, bike], { ...f, query: 'ab 1234' }).map((v) => v.product.id)).toEqual(['e']);
  });
});

describe('normalizeVehicleNumber', () => {
  it('upper-cases and tidies spaces', () => {
    expect(normalizeVehicleNumber('  ts 09   ab-1234 ')).toBe('TS 09 AB-1234');
    expect(normalizeVehicleNumber('')).toBe('');
  });
});

describe('warranty reminders', () => {
  const today = new Date(2026, 11, 8, 8);
  const none = { bills: [], loans: [], policies: [], subscriptions: [] };

  it('reminds on each chosen day before the end date, only for dates still ahead', () => {
    const drafts = buildReminderDrafts({ ...none, warranties: [product({ warranty_expiry: '2027-01-09' })] }, [3, 0], today);
    // 90 and 60 days before 9 Jan 2027 have passed; the user's general [3, 0] setting is not used.
    expect(drafts.map((d) => d.dedupe_key)).toEqual(['warranty:w1:2027-01-09:30', 'warranty:w1:2027-01-09:15', 'warranty:w1:2027-01-09:7', 'warranty:w1:2027-01-09:1', 'warranty:w1:2027-01-09:0']);
    expect(drafts[0].remind_at).toBe(new Date(2026, 11, 10, 9).toISOString());
    expect(drafts.every((d) => d.entity_type === 'warranty' && d.entity_id === 'w1')).toBe(true);
  });

  it('never schedules the same reminder twice', () => {
    const p = product({ warranty_expiry: '2027-01-09', reminder_days: [30, 30, 7, 7] });
    const drafts = buildReminderDrafts({ ...none, warranties: [p, p] }, [3, 0], today);
    const keys = drafts.map((d) => d.dedupe_key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(['warranty:w1:2027-01-09:30', 'warranty:w1:2027-01-09:7']);
  });

  it('follows extended cover, and skips switched-off, deleted or undated products', () => {
    const ext = buildReminderDrafts({ ...none, warranties: [product({ reminder_days: [30] })], warrantyCoverages: [cover()] }, [], today);
    expect(ext.map((d) => d.due_date)).toEqual(['2029-01-09']);
    for (const p of [product({ reminders_on: false }), product({ deleted_at: '2026-12-01' }), product({ warranty_expiry: null }), product({ reminder_days: [] })]) {
      expect(buildReminderDrafts({ ...none, warranties: [p] }, [3, 0], today)).toEqual([]);
    }
  });

  it('a changed end date gives new keys, so the old reminders are cancelled rather than kept', () => {
    const before = buildReminderDrafts({ ...none, warranties: [product({ warranty_expiry: '2027-01-09', reminder_days: [7] })] }, [], today);
    const after = buildReminderDrafts({ ...none, warranties: [product({ warranty_expiry: '2027-03-09', reminder_days: [7] })] }, [], today);
    expect(before[0].dedupe_key).not.toBe(after[0].dedupe_key);
  });

  it('cleans custom reminder days', () => {
    expect(normalizeReminderDays([7, 90, 7, -1, 400, 2.5, 0])).toEqual([90, 7, 0]);
    expect(normalizeReminderDays(Array.from({ length: 20 }, (_, i) => i))).toHaveLength(12);
  });
});

describe('warranty on the calendar', () => {
  it('shows the last day of cover, linked to the product', () => {
    const ev = buildDueEvents(
      { bills: [], billPayments: [], loans: [], policies: [], subscriptions: [], reminders: [], transactions: [], warranties: [product({ warranty_expiry: '2026-12-20' }), product({ id: 'gone', deleted_at: '2026-01-01' })] },
      new Date(2026, 11, 1),
      new Date(2026, 11, 31),
      new Date(2026, 11, 8),
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 'warranty', date: '2026-12-20', status: 'upcoming', link: '/warranties/w1' });
  });
});

describe('warranty uploads', () => {
  it('accepts PDF, JPG, PNG and WEBP up to 15 MB', () => {
    expect(uploadError({ name: 'a.pdf', type: 'application/pdf', size: 1000 })).toBeNull();
    expect(uploadError({ name: 'a.webp', type: 'image/webp', size: 1000 })).toBeNull();
    expect(uploadError({ name: 'a.gif', type: 'image/gif', size: 1000 })).toContain('only PDF');
    expect(uploadError({ name: 'a.exe', type: 'application/x-msdownload', size: 10 })).toContain('only PDF');
    expect(uploadError({ name: 'big.pdf', type: 'application/pdf', size: 15 * 1_048_576 + 1 })).toContain('larger than 15 MB');
    expect(uploadError({ name: 'empty.pdf', type: 'application/pdf', size: 0 })).toContain('empty');
  });

  it('guesses the document type from its name', () => {
    expect(guessRole('Croma_Invoice_778.pdf')).toBe('invoice');
    expect(guessRole('warranty card.jpg')).toBe('warranty_card');
    expect(guessRole('AMC agreement 2027.pdf')).toBe('amc');
    expect(guessRole('service-receipt.png')).toBe('service_receipt');
    expect(guessRole('IMG_2201.jpg')).toBe('other');
  });
});
