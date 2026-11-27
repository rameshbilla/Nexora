import { Paise } from '../models/domain';

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrPrecise = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** ₹1,45,760 (Indian digit grouping). Shows paise only when they are non-zero. */
export function formatInr(paise: Paise): string {
  if (!Number.isFinite(paise)) return '—';
  return paise % 100 === 0 ? inr.format(paise / 100) : inrPrecise.format(paise / 100);
}

/** Converts a user-typed rupee string such as "1,850.50" into paise. Returns null when invalid. */
export function parseRupees(input: string | number | null | undefined): Paise | null {
  if (input === null || input === undefined) return null;
  const text = String(input).replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export function rupeesFromPaise(paise: Paise): number {
  return paise / 100;
}

export function sumPaise(values: readonly Paise[]): Paise {
  return values.reduce((a, b) => a + b, 0);
}

/** Percentage change, rounded to one decimal. Null when there is no previous value. */
export function percentChange(current: Paise, previous: Paise): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}
