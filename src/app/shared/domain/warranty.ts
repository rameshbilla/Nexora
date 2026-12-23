/**
 * Warranty rules: expiry dates, status (active / expiring soon / expired), totals for the
 * dashboard, search and filters, and upload checks. Pure functions, no I/O.
 */
import { IsoDate, Paise, TileColor, WarrantyCategory, WarrantyCoverage, WarrantyDocRole, WarrantyDocument, WarrantyProduct, WarrantyType } from '../models/domain';
import { addDays, addMonths, daysBetween, fromIsoDate, toIsoDate } from './dates';

export const DEFAULT_REMINDER_DAYS: readonly number[] = [90, 60, 30, 15, 7, 1, 0];
/** "Expiring soon": the cover ends within this many days. */
export const EXPIRING_SOON_DAYS = 30;
export const MAX_FILE_MB = 15;
export const ALLOWED_TYPES: readonly string[] = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

export const WARRANTY_CATEGORIES: Record<WarrantyCategory, { label: string; icon: string; color: TileColor }> = {
  mobile: { label: 'Mobile & tablet', icon: 'phone-portrait-outline', color: 'blue' },
  computer: { label: 'Computer & laptop', icon: 'laptop-outline', color: 'violet' },
  tv_audio: { label: 'TV & audio', icon: 'tv-outline', color: 'teal' },
  appliance: { label: 'Home appliance', icon: 'snow-outline', color: 'green' },
  kitchen: { label: 'Kitchen', icon: 'restaurant-outline', color: 'orange' },
  camera: { label: 'Camera', icon: 'camera-outline', color: 'amber' },
  wearable: { label: 'Watch & wearable', icon: 'watch-outline', color: 'red' },
  vehicle: { label: 'Vehicle', icon: 'car-outline', color: 'blue' },
  furniture: { label: 'Furniture', icon: 'bed-outline', color: 'amber' },
  tools: { label: 'Tools', icon: 'construct-outline', color: 'orange' },
  other: { label: 'Other', icon: 'cube-outline', color: 'violet' },
};

export const WARRANTY_TYPES: Record<WarrantyType, string> = {
  manufacturer: 'Manufacturer warranty',
  extended: 'Extended warranty',
  seller: 'Seller warranty',
  amc: 'AMC',
  guarantee: 'Guarantee',
  other: 'Other',
};

export const DOC_ROLES: Record<WarrantyDocRole, string> = {
  invoice: 'Purchase invoice',
  warranty_card: 'Warranty certificate',
  guarantee_card: 'Guarantee card',
  extended_warranty: 'Extended warranty',
  receipt: 'Product receipt',
  service_receipt: 'Service receipt',
  amc: 'AMC agreement',
  manual: 'Manual',
  other: 'Other document',
};

export type WarrantyStatus = 'active' | 'expiring' | 'expired' | 'none';

export const STATUS_LABEL: Record<WarrantyStatus, string> = { active: 'Active', expiring: 'Expiring soon', expired: 'Expired', none: 'No expiry date' };

/**
 * Last day of cover for a warranty that starts on `start` and runs `months` months:
 * a 12-month warranty from 10 Jan 2026 ends on 9 Jan 2027. Null when either is missing.
 */
export function expiryFrom(start: IsoDate | null | undefined, months: number | null | undefined): IsoDate | null {
  if (!start || !months || months <= 0) return null;
  return toIsoDate(addDays(addMonths(fromIsoDate(start), months), -1));
}

/** Whole months from start to expiry when they line up with expiryFrom (e.g. 12), else null. */
export function monthsBetween(start: IsoDate | null | undefined, expiry: IsoDate | null | undefined): number | null {
  if (!start || !expiry || expiry < start) return null;
  const a = fromIsoDate(start);
  const b = fromIsoDate(expiry);
  const m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  for (const n of [m, m + 1]) if (n > 0 && expiryFrom(start, n) === expiry) return n;
  return null;
}

export function durationLabel(months: number | null | undefined): string {
  if (!months) return '';
  if (months % 12 === 0) return `${months / 12} year${months === 12 ? '' : 's'}`;
  return months > 12 ? `${Math.floor(months / 12)} yr ${months % 12} mo` : `${months} month${months === 1 ? '' : 's'}`;
}

/** Extra cover for one product that is not deleted. */
export function coversFor(productId: string, coverages: readonly WarrantyCoverage[]): WarrantyCoverage[] {
  return coverages.filter((c) => c.product_id === productId && !c.deleted_at);
}

/** The last day the product is covered: its own warranty or any extended warranty / AMC, whichever ends last. */
export function coverEnd(p: WarrantyProduct, coverages: readonly WarrantyCoverage[] = []): IsoDate | null {
  let end = p.warranty_expiry;
  for (const c of coversFor(p.id, coverages)) if (!end || c.expiry_date > end) end = c.expiry_date;
  return end;
}

export function daysLeft(expiry: IsoDate | null, today: Date = new Date()): number | null {
  return expiry ? daysBetween(today, fromIsoDate(expiry)) : null;
}

/** Active until the end date (inclusive); expiring soon within 30 days of it. */
export function statusOf(expiry: IsoDate | null, today: Date = new Date(), soonDays = EXPIRING_SOON_DAYS): WarrantyStatus {
  const d = daysLeft(expiry, today);
  if (d === null) return 'none';
  if (d < 0) return 'expired';
  return d <= soonDays ? 'expiring' : 'active';
}

export function leftLabel(expiry: IsoDate | null, today: Date = new Date()): string {
  const d = daysLeft(expiry, today);
  if (d === null) return 'No expiry date';
  if (d < 0) return `Expired ${-d} day${d === -1 ? '' : 's'} ago`;
  if (d === 0) return 'Expires today';
  if (d === 1) return 'Expires tomorrow';
  if (d <= 60) return `${d} days left`;
  const months = Math.round(d / 30.4);
  return months >= 24 ? `${Math.floor(months / 12)} years left` : `${months} months left`;
}

export interface WarrantyView {
  product: WarrantyProduct;
  end: IsoDate | null;
  status: WarrantyStatus;
  daysLeft: number | null;
  documents: number;
}

export function viewOf(p: WarrantyProduct, coverages: readonly WarrantyCoverage[], docs: readonly WarrantyDocument[], today: Date = new Date()): WarrantyView {
  const end = coverEnd(p, coverages);
  return { product: p, end, status: statusOf(end, today), daysLeft: daysLeft(end, today), documents: docs.filter((d) => d.product_id === p.id && !d.deleted_at).length };
}

export interface WarrantySummary {
  total: number;
  active: number;
  expiring: number;
  expired: number;
  noDate: number;
  documents: number;
  /** Value of everything still covered. */
  coveredValue: Paise;
}

export function summarize(views: readonly WarrantyView[], documentCount: number): WarrantySummary {
  const count = (s: WarrantyStatus) => views.filter((v) => v.status === s).length;
  return {
    total: views.length,
    active: count('active'),
    expiring: count('expiring'),
    expired: count('expired'),
    noDate: count('none'),
    documents: documentCount,
    coveredValue: views.filter((v) => v.status === 'active' || v.status === 'expiring').reduce((s, v) => s + (v.product.purchase_price ?? 0), 0),
  };
}

/** Still covered, ending soonest first (within `days`). */
export function upcomingExpiries(views: readonly WarrantyView[], days = 90): WarrantyView[] {
  return views.filter((v) => v.daysLeft !== null && v.daysLeft >= 0 && v.daysLeft <= days).sort((a, b) => a.daysLeft! - b.daysLeft!);
}

export type StatusFilter = 'all' | WarrantyStatus;

export interface WarrantyFilters {
  query: string;
  status: StatusFilter;
  category: 'all' | WarrantyCategory;
}

/** "ts 09-ab 1234 " → "TS 09 AB 1234": upper case, single spaces, hyphens kept as typed. */
export function normalizeVehicleNumber(v: string): string {
  return v.toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 20);
}

/** Vehicle number without spaces or hyphens, so "TS09AB1234" finds "TS 09 AB 1234". */
export function compactVehicleNumber(v: string): string {
  return v.toUpperCase().replace(/[\s-]+/g, '');
}

/** Search across name, brand, model, serial, vehicle number, seller, invoice number and provider; then status and category. */
export function filterViews(views: readonly WarrantyView[], f: WarrantyFilters): WarrantyView[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  return views.filter((v) => {
    if (f.status !== 'all' && v.status !== f.status) return false;
    if (f.category !== 'all' && v.product.category !== f.category) return false;
    if (!words.length) return true;
    const p = v.product;
    const hay = [p.name, p.brand, p.model_number, p.serial_number, p.vehicle_number ?? '', compactVehicleNumber(p.vehicle_number ?? ''), p.seller_name, p.invoice_number, p.warranty_provider, WARRANTY_CATEGORIES[p.category]?.label ?? ''].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Cleans the user's reminder days: whole days 0–366, no repeats, largest first, at most 12. */
export function normalizeReminderDays(days: readonly number[]): number[] {
  return [...new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 366))].sort((a, b) => b - a).slice(0, 12);
}

/** Null when the file can be uploaded, else a message for the user. */
export function uploadError(file: { type: string; size: number; name: string }): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return `${file.name}: only PDF, JPG, PNG or WEBP files can be added.`;
  if (file.size <= 0) return `${file.name} is empty.`;
  if (file.size > MAX_FILE_MB * 1_048_576) return `${file.name} is larger than ${MAX_FILE_MB} MB.`;
  return null;
}

export function extensionFor(mime: string): string {
  return mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
}

/** Best guess of a file's role from its name ("invoice.pdf" → invoice). The user can change it. */
export function guessRole(fileName: string): WarrantyDocRole {
  const n = fileName.toLowerCase();
  if (/amc|maintenance/.test(n)) return 'amc';
  if (/extended|ew[\s_-]/.test(n)) return 'extended_warranty';
  if (/guarantee/.test(n)) return 'guarantee_card';
  if (/warranty|certificate/.test(n)) return 'warranty_card';
  if (/service|repair|job/.test(n)) return 'service_receipt';
  if (/manual|guide/.test(n)) return 'manual';
  if (/invoice|bill|tax/.test(n)) return 'invoice';
  if (/receipt/.test(n)) return 'receipt';
  return 'other';
}
