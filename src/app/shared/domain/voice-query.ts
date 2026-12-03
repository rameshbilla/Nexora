/**
 * Turns what the speech recognizer heard into a question the assistant engine reads well,
 * and picks the best of the recognizer's alternatives.
 */

/** Letters spoken one by one ("o t p", "e.m.i") → the word the engine knows. */
const SPELLED: [RegExp, string][] = [
  [/\bo\.?\s*t\.?\s*p'?s?\b/gi, 'OTP'],
  [/\be\.?\s*m\.?\s*i'?s?\b/gi, 'EMI'],
  [/\bu\.?\s*p\.?\s*i\b/gi, 'UPI'],
  [/\bs\.?\s*m\.?\s*s\b/gi, 'SMS'],
  [/\bc\.?\s*v\.?\s*v\b/gi, 'CVV'],
  [/\bs\.?\s*i\.?\s*p\b/gi, 'SIP'],
];

/** Filler a person says to an assistant that carries no meaning for the search. */
const LEADING = /^(?:(?:hey|hi|hello|ok(?:ay)?)\s+(?:nexora|assistant)\b[,.!]?\s*|(?:please|can you|could you|tell me|show me|i want to know|i'd like to know)\b[,]?\s*)+/i;
const TRAILING = /[\s,]*\b(?:please|thanks|thank you)\b[.!?]*$/i;

/** "500 rupees" / "rupees 500" → "₹500", which the engine reads as an amount. */
const RUPEES_AFTER = /\b([\d,]+(?:\.\d{1,2})?)\s*(?:rupees?|rs\.?|bucks)\b/gi;
const RUPEES_BEFORE = /\b(?:rupees?|rs\.?)\s*([\d,]+(?:\.\d{1,2})?)\b/gi;

export function normalizeSpokenQuery(text: string): string {
  let s = (text ?? '').replace(/\s+/g, ' ').trim();
  for (const [re, word] of SPELLED) s = s.replace(re, word);
  s = s.replace(RUPEES_AFTER, '₹$1').replace(RUPEES_BEFORE, '₹$1');
  const shown = s.replace(LEADING, '').replace(TRAILING, '').trim();
  s = shown || s;
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/**
 * The recognizer returns up to 5 guesses, most likely first. Prefer the most likely guess the
 * assistant can answer on the phone; if none, keep the most likely one.
 */
export function pickBestQuery(alternatives: readonly string[], understood: (q: string) => boolean): string {
  const list = alternatives.map(normalizeSpokenQuery).filter(Boolean);
  if (!list.length) return '';
  return list.find((q) => {
    try {
      return understood(q);
    } catch {
      return false;
    }
  }) ?? list[0];
}
