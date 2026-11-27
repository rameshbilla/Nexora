export const OTP_TTL_HOURS = 48;

const OTP_HINT = /\b(otp|one[\s-]?time[\s-]?(password|passcode|pin)|verification code|security code|login code|auth(entication)? code)\b/i;
const CODE_NEAR_HINT = /(?:otp|code|passcode|password|pin)[^0-9]{0,30}?(\d{4,8})\b|\b(\d{4,8})\b[^0-9]{0,30}?(?:is your|is the)\s+(?:otp|code|one[\s-]?time)/i;

/** True when the text looks like an OTP message. Runs on the device and in Edge Functions; no AI. */
export function looksLikeOtp(text: string): boolean {
  return OTP_HINT.test(text);
}

/** Extracts the OTP digits, or null. Used only for the 48-hour OTP Manager. */
export function extractOtp(text: string): string | null {
  if (!looksLikeOtp(text)) return null;
  const m = CODE_NEAR_HINT.exec(text);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

export function otpExpiry(receivedAt: Date): Date {
  return new Date(receivedAt.getTime() + OTP_TTL_HOURS * 3_600_000);
}

export function isOtpExpired(expiresAt: string, now: Date = new Date()): boolean {
  return new Date(expiresAt).getTime() <= now.getTime();
}

/** "Expires in 1d 3h" / "Expires in 42m" / "Expired". */
export function otpTimeLeft(expiresAt: string, now: Date = new Date()): string {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (ms <= 0) return 'Expired';
  const mins = Math.floor(ms / 60_000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `Expires in ${d}d ${h}h`;
  if (h > 0) return `Expires in ${h}h ${m}m`;
  return `Expires in ${m}m`;
}
