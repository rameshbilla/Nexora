/**
 * Data minimisation before any text is sent to Claude.
 *
 * Removes or masks: OTP/PIN/CVV/password phrases with their codes, card and account
 * numbers (kept as last 4), PAN, Aadhaar, email addresses and phone numbers, and
 * truncates to a task-specific length. Amounts, dates, merchant and bank names stay,
 * because the extraction needs them.
 */

const SECRET_PHRASE = /\b(otp|one[\s-]?time[\s-]?(password|passcode|pin)|passcode|password|pwd|cvv|cvc|upi\s*pin|m?pin|verification code|security code|login code)\b[^.\n]{0,40}?\b\d{3,8}\b/gi;
const CODE_IS_OTP = /\b\d{4,8}\b(?=\s+is\s+(your|the)\s+(otp|one[\s-]?time|verification|login|security))/gi;
const LONG_DIGITS = /\b(?:\d[ -]?){12,19}\b/g;
const MASKED_ACCOUNT = /\b[xX*]{2,}\d{4,6}\b/g;
const PAN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const AADHAAR = /\b\d{4}\s?\d{4}\s?\d{4}\b/g;
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE = /(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g;
const URL = /\bhttps?:\/\/\S+/gi;

export function redactForAi(input: string, maxChars = 1500): string {
  let t = input.normalize('NFKC');
  t = t.replace(SECRET_PHRASE, (m) => m.replace(/\d{3,8}/g, '[REDACTED]'));
  t = t.replace(CODE_IS_OTP, '[REDACTED]');
  // Long digit runs first, so a 16-digit card keeps its last 4 instead of being cut by the Aadhaar pattern.
  t = t.replace(LONG_DIGITS, (m) => `XXXX${m.replace(/\D/g, '').slice(-4)}`);
  t = t.replace(AADHAAR, '[ID]');
  t = t.replace(MASKED_ACCOUNT, (m) => `XXXX${m.replace(/\D/g, '').slice(-4)}`);
  t = t.replace(PAN, '[PAN]');
  t = t.replace(EMAIL, '[EMAIL]');
  t = t.replace(PHONE, '[PHONE]');
  t = t.replace(URL, '[LINK]');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > maxChars ? t.slice(0, maxChars) + ' …' : t;
}

/** True when the text is an OTP message; such text is never sent to Claude. */
export function isOtpMessage(text: string): boolean {
  return /\b(otp|one[\s-]?time[\s-]?(password|passcode|pin)|verification code|login code|security code)\b/i.test(text);
}

export function extractOtp(text: string): string | null {
  if (!isOtpMessage(text)) return null;
  const m = /(?:otp|code|passcode|password|pin)[^0-9]{0,30}?(\d{4,8})\b|\b(\d{4,8})\b[^0-9]{0,30}?(?:is your|is the)\s+(?:otp|code|one[\s-]?time)/i.exec(text);
  return m ? (m[1] ?? m[2] ?? null) : null;
}
