import { parseRupees } from '../../shared/domain/money';

export interface UnitInput {
  propertyId: string;
  code: string;
  floor: string;
  area: string;
  beds: string;
  baths: string;
  rent: string;
  deposit: string;
}
export type UnitErrors = Partial<Record<keyof UnitInput, string>>;

/** "Ground" and "G" → 0, "2nd floor" → 2, "" → null, anything unreadable → undefined. */
export function parseFloor(v: string): number | null | undefined {
  const s = v.trim().toLowerCase().replace(/\s*floor$/, '').trim();
  if (!s) return null;
  if (s === 'g' || s === 'ground') return 0;
  const m = /^(-?\d+)(st|nd|rd|th)?$/.exec(s);
  return m ? +m[1] : undefined;
}

/** "1,200" → 1200, "" → null, anything else → undefined. */
export function parseCount(v: string): number | null | undefined {
  const s = v.replace(/[,\s]/g, '');
  return !s ? null : /^\d+$/.test(s) ? +s : undefined;
}

const outside = (n: number | null | undefined, min: number, max: number) => n === undefined || (n !== null && (n < min || n > max));

/** What is wrong with each field, in the limits the database checks. `taken`: unit codes the property already has. */
export function unitErrors(v: UnitInput, taken: readonly string[]): UnitErrors {
  const e: UnitErrors = {};
  const code = v.code.trim();
  if (!v.propertyId) e.propertyId = 'Choose the property.';
  if (!code) e.code = 'Enter a unit code, like F2 or 101.';
  else if (taken.some((t) => t.trim().toLowerCase() === code.toLowerCase())) e.code = `This property already has a unit "${code}". Use another code.`;
  if (outside(parseFloor(v.floor), -5, 200)) e.floor = 'Enter a floor number, or "Ground".';
  if (outside(parseCount(v.area), 0, 1_000_000)) e.area = 'Enter a whole number, like 1200.';
  if (outside(parseCount(v.beds), 0, 50)) e.beds = 'Enter a number from 0 to 50.';
  if (outside(parseCount(v.baths), 0, 50)) e.baths = 'Enter a number from 0 to 50.';
  if (v.rent.trim() && parseRupees(v.rent) === null) e.rent = 'Enter an amount, like 12000.';
  if (v.deposit.trim() && parseRupees(v.deposit) === null) e.deposit = 'Enter an amount, like 24000.';
  return e;
}
