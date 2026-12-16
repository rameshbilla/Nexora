/** What a person signs up / signs in with: an email address or a mobile number. */
export type AuthIdentifier = { kind: 'email'; value: string } | { kind: 'phone'; value: string };

/** What the sign-in screen offers: accounts the super admin created sign in with a username. */
export type AuthChannel = AuthIdentifier['kind'] | 'username';

/**
 * Username accounts are email accounts on a domain that never receives mail (see the
 * user-admin Edge Function). Keep in step with USERNAME_DOMAIN there.
 */
export const USERNAME_DOMAIN = 'users.nexora.app';
const USERNAME = /^[a-z0-9][a-z0-9._]{2,29}$/;

/** "Billa.Ramesh " → "billa.ramesh"; null when it is not a valid username. */
export function normalizeUsername(input: string): string | null {
  const u = input.trim().toLowerCase();
  return USERNAME.test(u) ? u : null;
}

/** The sign-in identifier for a username. */
export function usernameIdentifier(username: string): AuthIdentifier {
  return { kind: 'email', value: `${username}@${USERNAME_DOMAIN}` };
}

/** The username of a username account, or null for a real email address. */
export function usernameFromEmail(email: string | null | undefined): string | null {
  const e = (email ?? '').toLowerCase();
  return e.endsWith(`@${USERNAME_DOMAIN}`) ? e.slice(0, -USERNAME_DOMAIN.length - 1) : null;
}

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
  if (id.kind === 'phone') return formatPhone(id.value);
  const u = usernameFromEmail(id.value);
  return u ? `@${u}` : id.value;
}

/** A one-time code as typed: digits only, 6–10 long (Supabase sends 6 by default). */
export function cleanOtp(input: string): string | null {
  const d = input.replace(/\D/g, '');
  return d.length >= 6 && d.length <= 10 ? d : null;
}
