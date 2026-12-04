import { Paise } from '../models/domain';

/**
 * Amount typed in a search box, in paise: "500", "₹1,250", "Rs 1250.50", "1.2k".
 * Null when the term is not just an amount.
 */
export function searchAmount(term: string): Paise | null {
  const m = /^(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)\s*(k)?$/i.exec(term.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/** Every amount written in a text ("Rs.1,250.00", "INR 500", "₹ 99"), in paise. */
export function amountsIn(text: string): Paise[] {
  const out: Paise[] = [];
  for (const m of text.matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/gi)) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n > 0) out.push(Math.round(n * 100));
  }
  return out;
}
