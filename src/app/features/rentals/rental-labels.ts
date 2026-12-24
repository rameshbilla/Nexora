import { DueState } from '../../shared/domain/rentals';
import { RentPaymentMode, RentalPropertyType, UnitStatus, Verification } from '../../shared/models/domain';

export const PROPERTY_TYPES: ReadonlyArray<{ key: RentalPropertyType; label: string; short: string }> = [
  { key: 'independent_house', label: 'Independent house', short: 'Houses' },
  { key: 'apartment_building', label: 'Apartment building', short: 'Apartments' },
  { key: 'multi_floor', label: 'Multi-floor building', short: 'Floors' },
  { key: 'flat', label: 'Flat', short: 'Flats' },
  { key: 'commercial', label: 'Commercial', short: 'Commercial' },
  { key: 'other', label: 'Other', short: 'Other' },
];

export const typeLabel = (t: RentalPropertyType) => PROPERTY_TYPES.find(x => x.key === t)?.label ?? 'Property';

export const UNIT_STATUSES: ReadonlyArray<{ key: UnitStatus; label: string; tone: 'ok' | 'info' | 'warn' | 'bad' }> = [
  { key: 'vacant', label: 'Vacant', tone: 'ok' },
  { key: 'occupied', label: 'Occupied', tone: 'info' },
  { key: 'reserved', label: 'Reserved', tone: 'warn' },
  { key: 'maintenance', label: 'Under maintenance', tone: 'bad' },
];

export const unitStatus = (s: UnitStatus) => UNIT_STATUSES.find(x => x.key === s) ?? UNIT_STATUSES[0];

export const DUE_TONE: Record<DueState, 'ok' | 'info' | 'warn' | 'bad' | ''> = {
  paid: 'ok', partial: 'warn', overdue: 'bad', due: 'warn', upcoming: 'info', waived: '',
};

export const PAYMENT_MODES: ReadonlyArray<{ key: RentPaymentMode; label: string }> = [
  { key: 'cash', label: 'Cash' },
  { key: 'upi', label: 'UPI' },
  { key: 'bank_transfer', label: 'Bank transfer' },
  { key: 'neft', label: 'NEFT' },
  { key: 'imps', label: 'IMPS' },
  { key: 'cheque', label: 'Cheque' },
  { key: 'other', label: 'Other' },
];

export const modeLabel = (m: RentPaymentMode) => PAYMENT_MODES.find(x => x.key === m)?.label ?? m;

export const VERIFY_LABEL: Record<Verification, { label: string; tone: 'ok' | 'warn' | 'bad' }> = {
  verified: { label: 'Verified', tone: 'ok' },
  unverified: { label: 'To verify', tone: 'warn' },
  rejected: { label: 'Rejected', tone: 'bad' },
};

/** Digits only, for tel: and wa.me links (Indian numbers get 91 in front). */
export function phoneDigits(n: string): string {
  const d = n.replace(/\D/g, '');
  return d.length === 10 ? `91${d}` : d;
}

/** Rupees text for an input box (paise → "12000" / "12000.5"). */
export function rupeesInput(paise: number | null | undefined): string {
  if (!paise) return '';
  return String(paise / 100);
}
