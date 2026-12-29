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

/**
 * Short form for small cards, in Indian units: ₹1,61,778 → "₹1.62L", ₹1,25,00,000 → "₹1.25Cr".
 * Below one lakh whole rupees are shown ("₹17,017"). `room`: keep whole rupees when they need no
 * more than this many characters. For display only: never calculate with or save the result.
 */
export function formatInrCompact(paise: Paise, room = 0): string {
  if (!Number.isFinite(paise)) return '—';
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.round(abs / 100);
  const whole = `${rupees ? sign : ''}${inr.format(rupees)}`;
  if (rupees < 1_00_000 || whole.length <= room) return whole;
  // Hundredths of a lakh / crore, so rounding can carry over: ₹99,99,999 is "₹1Cr", not "₹100L".
  const lakh = Math.round(abs / 1_00_000);
  const [n, unit] = lakh < 100_00 ? [lakh, 'L'] : [Math.round(abs / 1_00_00_000), 'Cr'];
  return `${sign}₹${(n / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}${unit}`;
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
