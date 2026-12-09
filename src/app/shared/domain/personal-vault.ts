/**
 * Personal Vault rules: the catalogue of document types, fields for properties / vehicles /
 * qualifications, link parsing, number masking, expiry status, search, and reminder sources.
 * Pure functions, no I/O. The vault indexes documents; it never stores the files.
 */
import {
  IsoDate,
  TileColor,
  VaultCategoryKey,
  VaultDocument,
  VaultEntity,
  VaultEntityType,
  VaultPerson,
  VaultProvider,
  VaultRelationship,
  VaultSource,
  VaultSourceStatus,
} from '../models/domain';
import { addMonths, daysBetween, fromIsoDate, toIsoDate } from './dates';

export const VAULT_REMINDER_DAYS: readonly number[] = [90, 60, 30, 15, 7, 1, 0];
export const VAULT_SOON_DAYS = 30;

export interface DocTypeMeta {
  label: string;
  /** Usually has an expiry date (shows the expiry field first and offers reminders). */
  expires?: boolean;
  /** Usual renewal period in months, offered as a default. */
  renewMonths?: number;
  /** Holds an ID / account number worth masking (only the last 4 are kept). */
  numbered?: boolean;
}

export interface CategoryMeta {
  label: string;
  icon: string;
  color: TileColor;
  /** The group type documents of this category hang under, if any. */
  entity?: VaultEntityType;
  types: Record<string, DocTypeMeta>;
}

export const VAULT_CATEGORIES: Record<VaultCategoryKey, CategoryMeta> = {
  identity: {
    label: 'Identity',
    icon: 'id-card-outline',
    color: 'blue',
    types: {
      aadhaar: { label: 'Aadhaar card', numbered: true },
      pan: { label: 'PAN card', numbered: true },
      passport: { label: 'Passport', expires: true, renewMonths: 120, numbered: true },
      voter_id: { label: 'Voter ID', numbered: true },
      driving_licence: { label: 'Driving licence', expires: true, numbered: true },
      ration_card: { label: 'Ration card', numbered: true },
      govt_id: { label: 'Other government ID', numbered: true },
      other_identity: { label: 'Other identity document', numbered: true },
    },
  },
  education: {
    label: 'Education',
    icon: 'school-outline',
    color: 'violet',
    entity: 'qualification',
    types: {
      marksheet_10: { label: '10th marksheet' },
      marksheet_12: { label: '12th marksheet' },
      diploma: { label: 'Diploma certificate' },
      degree: { label: 'Degree certificate' },
      engineering: { label: 'Engineering certificate' },
      postgraduate: { label: 'Postgraduate certificate' },
      university_marksheet: { label: 'University marksheet' },
      transfer_certificate: { label: 'Transfer certificate' },
      migration_certificate: { label: 'Migration certificate' },
      course_completion: { label: 'Course completion certificate' },
      professional_certification: { label: 'Professional certification', expires: true },
      training_certificate: { label: 'Training certificate' },
      other_education: { label: 'Other education document' },
    },
  },
  property: {
    label: 'Property',
    icon: 'home-outline',
    color: 'green',
    entity: 'property',
    types: {
      sale_deed: { label: 'Sale deed' },
      purchase_agreement: { label: 'Purchase agreement' },
      registration: { label: 'Registration document', numbered: true },
      property_tax: { label: 'Property tax receipt', renewMonths: 12 },
      encumbrance: { label: 'Encumbrance certificate' },
      building_approval: { label: 'Building approval' },
      occupancy: { label: 'Occupancy certificate' },
      land: { label: 'Land document' },
      mutation: { label: 'Mutation document' },
      rental_agreement: { label: 'Rental agreement', expires: true, renewMonths: 11 },
      lease_agreement: { label: 'Lease agreement', expires: true },
      mortgage: { label: 'Mortgage document' },
      other_property: { label: 'Other property document' },
    },
  },
  vehicle: {
    label: 'Vehicle',
    icon: 'car-outline',
    color: 'orange',
    entity: 'vehicle',
    types: {
      rc: { label: 'Registration certificate (RC)', expires: true, renewMonths: 180 },
      driving_licence: { label: 'Driving licence', expires: true, numbered: true },
      insurance: { label: 'Vehicle insurance', expires: true, renewMonths: 12, numbered: true },
      puc: { label: 'Pollution certificate (PUC)', expires: true, renewMonths: 6 },
      road_tax: { label: 'Road tax receipt' },
      purchase_invoice: { label: 'Purchase invoice' },
      loan: { label: 'Loan document', numbered: true },
      service_record: { label: 'Service record' },
      warranty: { label: 'Warranty certificate', expires: true },
      fitness: { label: 'Fitness certificate', expires: true },
      other_vehicle: { label: 'Other vehicle document' },
    },
  },
  financial: {
    label: 'Financial',
    icon: 'wallet-outline',
    color: 'teal',
    types: {
      bank_statement: { label: 'Bank statement', numbered: true },
      loan_agreement: { label: 'Loan agreement', numbered: true },
      credit_card_statement: { label: 'Credit card statement', numbered: true },
      investment: { label: 'Investment document', numbered: true },
      fixed_deposit: { label: 'Fixed deposit certificate', expires: true, numbered: true },
      mutual_fund: { label: 'Mutual fund statement', numbered: true },
      tax: { label: 'Tax document (ITR, Form 16)' },
      income_certificate: { label: 'Income certificate' },
      salary_slip: { label: 'Salary slip' },
      other_financial: { label: 'Other financial document' },
    },
  },
  other: {
    label: 'Other',
    icon: 'folder-open-outline',
    color: 'amber',
    types: {
      medical: { label: 'Medical record' },
      insurance: { label: 'Insurance document', expires: true, numbered: true },
      marriage_certificate: { label: 'Marriage certificate' },
      birth_certificate: { label: 'Birth certificate' },
      legal: { label: 'Legal document' },
      family: { label: 'Family document' },
      employment: { label: 'Employment document' },
      rental: { label: 'Rental document', expires: true },
      membership: { label: 'Membership certificate', expires: true },
      other: { label: 'Other document' },
    },
  },
};

export const CATEGORY_KEYS = Object.keys(VAULT_CATEGORIES) as VaultCategoryKey[];

export function docTypeMeta(category: VaultCategoryKey, type: string): DocTypeMeta {
  return VAULT_CATEGORIES[category]?.types[type] ?? { label: 'Document' };
}

// ---------------------------------------------------------------- groups (property, vehicle, qualification)

export interface FieldDef {
  key: string;
  label: string;
  type: 'text' | 'date' | 'select' | 'number';
  options?: Array<[string, string]>;
  max?: number;
  placeholder?: string;
  /** An expiry date: reminders are sent for it. */
  expiry?: boolean;
}

export const ENTITY_TYPES: Record<VaultEntityType, { label: string; plural: string; icon: string; titleLabel: string; fields: FieldDef[] }> = {
  property: {
    label: 'Property',
    plural: 'Properties',
    icon: 'home-outline',
    titleLabel: 'Property name',
    fields: [
      { key: 'property_type', label: 'Type', type: 'select', options: [['house', 'House'], ['flat', 'Flat / apartment'], ['plot', 'Plot'], ['land', 'Agricultural land'], ['commercial', 'Commercial'], ['other', 'Other']] },
      { key: 'address', label: 'Address', type: 'text', max: 300 },
      { key: 'owner_name', label: 'Owner name', type: 'text', max: 100 },
      { key: 'survey_number', label: 'Survey number', type: 'text', max: 40 },
      { key: 'registration_number', label: 'Registration number', type: 'text', max: 40 },
      { key: 'purchase_date', label: 'Purchase date', type: 'date' },
    ],
  },
  vehicle: {
    label: 'Vehicle',
    plural: 'Vehicles',
    icon: 'car-outline',
    titleLabel: 'Vehicle name',
    fields: [
      { key: 'vehicle_type', label: 'Type', type: 'select', options: [['car', 'Car'], ['bike', 'Motorcycle'], ['scooter', 'Scooter'], ['commercial', 'Commercial'], ['other', 'Other']] },
      { key: 'manufacturer', label: 'Manufacturer', type: 'text', max: 40 },
      { key: 'model', label: 'Model', type: 'text', max: 40 },
      { key: 'registration_number', label: 'Registration number', type: 'text', max: 15, placeholder: 'e.g. TS09AB1234' },
      { key: 'chassis_number', label: 'Chassis number', type: 'text', max: 25 },
      { key: 'engine_number', label: 'Engine number', type: 'text', max: 25 },
      { key: 'purchase_date', label: 'Purchase date', type: 'date' },
      { key: 'insurance_expiry', label: 'Insurance expires', type: 'date', expiry: true },
      { key: 'puc_expiry', label: 'PUC expires', type: 'date', expiry: true },
      { key: 'registration_expiry', label: 'Registration expires', type: 'date', expiry: true },
    ],
  },
  qualification: {
    label: 'Qualification',
    plural: 'Qualifications',
    icon: 'school-outline',
    titleLabel: 'Qualification',
    fields: [
      { key: 'institution', label: 'Institution', type: 'text', max: 100 },
      { key: 'board', label: 'University / board', type: 'text', max: 100 },
      { key: 'registration_number', label: 'Registration / roll number', type: 'text', max: 40 },
      { key: 'year', label: 'Year of completion', type: 'number', max: 4 },
      { key: 'grade', label: 'Grade / percentage', type: 'text', max: 20 },
    ],
  },
  other: { label: 'Group', plural: 'Groups', icon: 'albums-outline', titleLabel: 'Name', fields: [] },
};

/** Keeps only the known fields of the type, trimmed and within length. */
export function cleanDetails(type: VaultEntityType, raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of ENTITY_TYPES[type].fields) {
    const v = String(raw[f.key] ?? '').trim().slice(0, f.max ?? (f.type === 'date' ? 10 : 100));
    if (!v) continue;
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) continue;
    if (f.type === 'number' && !/^\d+$/.test(v)) continue;
    if (f.type === 'select' && !f.options?.some((o) => o[0] === v)) continue;
    out[f.key] = v;
  }
  return out;
}

// ---------------------------------------------------------------- people

export const RELATIONSHIPS: Record<VaultRelationship, string> = {
  self: 'Self',
  spouse: 'Spouse',
  child: 'Child',
  parent: 'Parent',
  sibling: 'Brother / sister',
  grandparent: 'Grandparent',
  other: 'Other',
};

export function personName(p: VaultPerson | undefined | null): string {
  return p ? p.display_name : '';
}

// ---------------------------------------------------------------- numbers

/** Last 4 letters/digits of an ID or account number; the rest is never kept. */
export function last4Of(raw: string): string | null {
  const v = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return v ? v.slice(-4) : null;
}

/** "•••• 9012" for display; nothing when no number was saved. */
export function maskedNumber(last4: string | null | undefined): string {
  return last4 ? `•••• ${last4}` : '';
}

// ---------------------------------------------------------------- links

export const PROVIDERS: Record<VaultProvider, { label: string; icon: string }> = {
  gallery: { label: 'Gallery', icon: 'images-outline' },
  files: { label: 'Phone files', icon: 'phone-portrait-outline' },
  downloads: { label: 'Downloads', icon: 'download-outline' },
  camera: { label: 'Camera photo', icon: 'camera-outline' },
  google_drive: { label: 'Google Drive', icon: 'logo-google' },
  onedrive: { label: 'OneDrive', icon: 'cloud-outline' },
  dropbox: { label: 'Dropbox', icon: 'cloud-outline' },
  other_provider: { label: 'Document app', icon: 'apps-outline' },
  web: { label: 'Web link', icon: 'link-outline' },
};

export interface ParsedLink {
  url: string;
  provider: VaultProvider;
  sourceType: 'cloud' | 'web';
  fileId: string | null;
}

/**
 * Checks a link the user pasted and recognises cloud providers. Only https links are accepted
 * (no javascript:, data:, file: or plain http). Google Drive file ids are read from the link,
 * but the link itself is what opens the file: access stays with Google.
 */
export function parseLink(raw: string): ParsedLink | null {
  const text = raw.trim();
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !u.hostname.includes('.') || u.username || u.password) return null;
  const url = u.toString();
  if (url.length > 1000) return null;
  const host = u.hostname.toLowerCase();
  if (host === 'drive.google.com' || host === 'docs.google.com') {
    const m = u.pathname.match(/\/d\/([A-Za-z0-9_-]{5,200})/) ?? null;
    const id = m?.[1] ?? u.searchParams.get('id');
    return { url, provider: 'google_drive', sourceType: 'cloud', fileId: id && /^[A-Za-z0-9_-]{5,200}$/.test(id) ? id : null };
  }
  if (host === 'onedrive.live.com' || host === '1drv.ms' || host.endsWith('.sharepoint.com')) return { url, provider: 'onedrive', sourceType: 'cloud', fileId: null };
  if (host === 'www.dropbox.com' || host === 'dropbox.com' || host === 'dl.dropboxusercontent.com') return { url, provider: 'dropbox', sourceType: 'cloud', fileId: null };
  return { url, provider: 'web', sourceType: 'web', fileId: null };
}

// ---------------------------------------------------------------- where can this source open?

export type SourceAccess =
  /** A link: opens on any device. */
  | 'link'
  /** A file on this phone with a saved reference. */
  | 'here'
  /** A file on this phone whose reference is gone (reinstall, cleared data): needs relinking. */
  | 'lost'
  /** A file on another phone. */
  | 'elsewhere'
  /** A phone file viewed from a browser. */
  | 'phone_only';

export function accessOf(s: VaultSource, ctx: { native: boolean; deviceId: string | null; hasLocalRef: (sourceId: string) => boolean }): SourceAccess {
  if (s.source_type !== 'device') return 'link';
  if (!ctx.native) return 'phone_only';
  if (s.device_id !== ctx.deviceId) return 'elsewhere';
  return ctx.hasLocalRef(s.id) ? 'here' : 'lost';
}

export const SOURCE_STATUS: Record<VaultSourceStatus, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' }> = {
  available: { label: 'Available', tone: 'ok' },
  permission_required: { label: 'Access needed', tone: 'warn' },
  unavailable: { label: 'Not found', tone: 'bad' },
  provider_disconnected: { label: 'App removed', tone: 'bad' },
  invalid: { label: 'Invalid link', tone: 'bad' },
  not_verified: { label: 'Not checked', tone: 'info' },
};

/** A source that the user should fix (relink). */
export function needsAttention(s: VaultSource): boolean {
  return s.permission_status === 'permission_required' || s.permission_status === 'unavailable' || s.permission_status === 'provider_disconnected' || s.permission_status === 'invalid';
}

// ---------------------------------------------------------------- expiry

export type ExpiryState = 'valid' | 'expiring' | 'expired' | 'none';

export const EXPIRY_LABEL: Record<ExpiryState, string> = { valid: 'Valid', expiring: 'Expiring soon', expired: 'Expired', none: 'No expiry' };

export function expiryState(expiry: IsoDate | null, today: Date = new Date(), soon = VAULT_SOON_DAYS): ExpiryState {
  if (!expiry) return 'none';
  const d = daysBetween(today, fromIsoDate(expiry));
  return d < 0 ? 'expired' : d <= soon ? 'expiring' : 'valid';
}

export function expiryText(expiry: IsoDate | null, today: Date = new Date()): string {
  if (!expiry) return '';
  const d = daysBetween(today, fromIsoDate(expiry));
  if (d < 0) return `Expired ${-d} day${d === -1 ? '' : 's'} ago`;
  if (d === 0) return 'Expires today';
  if (d === 1) return 'Expires tomorrow';
  return d <= 90 ? `${d} days left` : `${Math.round(d / 30.4)} months left`;
}

/**
 * The next expiry if the document was renewed for its usual period. Only offered to the user
 * as a suggestion after the date passes; never saved without their confirmation.
 */
export function suggestedRenewal(doc: Pick<VaultDocument, 'expiry_date' | 'renewal_months'>, today: Date = new Date()): IsoDate | null {
  if (!doc.expiry_date || !doc.renewal_months) return null;
  let d = fromIsoDate(doc.expiry_date);
  if (toIsoDate(d) >= toIsoDate(today)) return null;
  for (let i = 0; i < 50 && toIsoDate(d) < toIsoDate(today); i++) d = addMonths(d, doc.renewal_months);
  return toIsoDate(d);
}

/** One expiry date to show and remind about: a document's own, or a date entered on a vehicle. */
export interface VaultDeadline {
  key: string;
  date: IsoDate;
  title: string;
  /** "Vehicle insurance", "Passport"... (no numbers). */
  kind: string;
  documentId: string | null;
  entityId: string | null;
  personId: string | null;
  link: string;
  reminderDays: readonly number[];
  remindersOn: boolean;
}

/**
 * Every expiry date known: documents with an expiry date, plus vehicle dates (insurance / PUC /
 * registration) unless a document of that vehicle already has the very same date.
 */
export function deadlines(docs: readonly VaultDocument[], entities: readonly VaultEntity[]): VaultDeadline[] {
  const out: VaultDeadline[] = [];
  const live = docs.filter((d) => !d.deleted_at);
  for (const d of live) {
    if (!d.expiry_date) continue;
    out.push({
      key: `d-${d.id}`,
      date: d.expiry_date,
      title: d.title,
      kind: docTypeMeta(d.category, d.doc_type).label,
      documentId: d.id,
      entityId: d.entity_id,
      personId: d.person_id,
      link: `/vault/doc/${d.id}`,
      reminderDays: d.reminder_days,
      remindersOn: d.reminders_on,
    });
  }
  for (const e of entities.filter((x) => !x.deleted_at && x.entity_type === 'vehicle')) {
    for (const f of ENTITY_TYPES.vehicle.fields.filter((x) => x.expiry)) {
      const date = e.details?.[f.key];
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (live.some((d) => d.entity_id === e.id && d.expiry_date === date)) continue;
      out.push({ key: `e-${e.id}-${f.key}`, date, title: `${e.title}: ${f.label.replace(' expires', '')}`, kind: f.label.replace(' expires', ''), documentId: null, entityId: e.id, personId: e.person_id, link: `/vault/group/${e.id}`, reminderDays: VAULT_REMINDER_DAYS, remindersOn: true });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------- search

export interface VaultFilters {
  query: string;
  category: 'all' | VaultCategoryKey | `custom:${string}`;
  personId: 'all' | string;
  provider: 'all' | 'none' | VaultProvider;
  expiry: 'all' | ExpiryState;
  tagId: 'all' | string;
  favourites: boolean;
  sort: 'recent' | 'title' | 'expiry' | 'accessed';
}

export const NO_VAULT_FILTERS: VaultFilters = { query: '', category: 'all', personId: 'all', provider: 'all', expiry: 'all', tagId: 'all', favourites: false, sort: 'recent' };

export interface VaultSearchContext {
  persons: ReadonlyMap<string, VaultPerson>;
  entities: ReadonlyMap<string, VaultEntity>;
  sourcesByDoc: ReadonlyMap<string, readonly VaultSource[]>;
  tagsByDoc: ReadonlyMap<string, readonly string[]>;
  tagNames: ReadonlyMap<string, string>;
  categoryNames: ReadonlyMap<string, string>;
  today?: Date;
}

/** Text a document can be found by: title, type, category, holder, authority, group details, dates, tags. */
export function searchText(d: VaultDocument, ctx: VaultSearchContext): string {
  const e = d.entity_id ? ctx.entities.get(d.entity_id) : undefined;
  const p = d.person_id ? ctx.persons.get(d.person_id) : undefined;
  return [
    d.title,
    d.description,
    VAULT_CATEGORIES[d.category]?.label,
    docTypeMeta(d.category, d.doc_type).label,
    d.custom_category_id ? ctx.categoryNames.get(d.custom_category_id) : '',
    p?.display_name,
    p?.full_name,
    d.issuing_authority,
    d.issue_date,
    d.expiry_date,
    d.number_last4,
    e?.title,
    ...(e ? Object.values(e.details ?? {}) : []),
    ...(ctx.tagsByDoc.get(d.id) ?? []).map((t) => ctx.tagNames.get(t) ?? ''),
    ...(ctx.sourcesByDoc.get(d.id) ?? []).map((s) => s.file_name),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function filterDocuments(docs: readonly VaultDocument[], f: VaultFilters, ctx: VaultSearchContext): VaultDocument[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  const today = ctx.today ?? new Date();
  const out = docs.filter((d) => {
    if (d.deleted_at) return false;
    if (f.category !== 'all') {
      if (f.category.startsWith('custom:')) {
        if (d.custom_category_id !== f.category.slice(7)) return false;
      } else if (d.category !== f.category) return false;
    }
    if (f.personId !== 'all' && d.person_id !== f.personId) return false;
    if (f.favourites && !d.is_favourite && !d.is_important) return false;
    if (f.expiry !== 'all' && expiryState(d.expiry_date, today) !== f.expiry) return false;
    if (f.tagId !== 'all' && !(ctx.tagsByDoc.get(d.id) ?? []).includes(f.tagId)) return false;
    if (f.provider !== 'all') {
      const srcs = ctx.sourcesByDoc.get(d.id) ?? [];
      if (f.provider === 'none' ? srcs.length > 0 : !srcs.some((s) => s.provider === f.provider)) return false;
    }
    if (!words.length) return true;
    const hay = searchText(d, ctx);
    return words.every((w) => hay.includes(w));
  });
  const by: Record<VaultFilters['sort'], (a: VaultDocument, b: VaultDocument) => number> = {
    recent: (a, b) => b.created_at.localeCompare(a.created_at),
    title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
    expiry: (a, b) => (a.expiry_date ?? '9999').localeCompare(b.expiry_date ?? '9999'),
    accessed: (a, b) => (b.last_accessed_at ?? '').localeCompare(a.last_accessed_at ?? ''),
  };
  return out.sort(by[f.sort]);
}
