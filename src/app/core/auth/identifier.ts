/** What a person signs up / signs in with: an email address or a mobile number. */
export type AuthIdentifier = { kind: 'email'; value: string } | { kind: 'phone'; value: string };

export type AuthChannel = AuthIdentifier['kind'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** E.164: "+" then 8–15 digits, no leading zero in the country code. */
const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * Normalises a mobile number to E.164. Indian numbers may be typed without the country code:
 * "98765 43210" / "098765-43210" → "+919876543210". Returns null when it is not a valid number.
 */
export function normalizePhone(input: string, defaultCountry = '91'): string | null {
  const raw = input.trim().replace(/[\s().-]/g, '');
  let n = raw;
  if (/^00\d+$/.test(n)) n = `+${n.slice(2)}`;
  else if (/^0\d{10}$/.test(n)) n = `+${defaultCountry}${n.slice(1)}`;
  else if (/^\d{10}$/.test(n)) n = `+${defaultCountry}${n}`;
  else if (/^\d{11,15}$/.test(n) && n.startsWith(defaultCountry)) n = `+${n}`;
  if (!E164.test(n)) return null;
  // Indian mobile numbers start with 6–9.
  if (n.startsWith('+91') && !/^\+91[6-9]\d{9}$/.test(n)) return null;
  return n;
}

export function normalizeEmail(input: string): string | null {
  const e = input.trim().toLowerCase();
  return EMAIL.test(e) && e.length <= 254 ? e : null;
}

/** Reads what was typed in a combined "Email or mobile number" field. */
export function parseIdentifier(input: string): AuthIdentifier | null {
  const t = input.trim();
  if (t.includes('@')) {
    const e = normalizeEmail(t);
    return e ? { kind: 'email', value: e } : null;
  }
  const p = normalizePhone(t);
  return p ? { kind: 'phone', value: p } : null;
}

/** "+91 98765 43210" for display (other countries: as stored). */
export function formatPhone(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

/** Shown on the code screen: "+91 98765 43210" or the email address. */
export function displayIdentifier(id: AuthIdentifier): string {
  return id.kind === 'phone' ? formatPhone(id.value) : id.value;
}

/** A one-time code as typed: digits only, 6–10 long (Supabase sends 6 by default). */
export function cleanOtp(input: string): string | null {
  const d = input.replace(/\D/g, '');
  return d.length >= 6 && d.length <= 10 ? d : null;
}
