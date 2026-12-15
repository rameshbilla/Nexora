/**
 * Admin authentication primitives, WebCrypto only (runs in Deno and Node 20+, no dependencies).
 *  - Passwords: PBKDF2-HMAC-SHA256, 600 000 iterations (OWASP 2023), 16-byte random salt.
 *  - Two-factor: TOTP (RFC 6238; SHA-1, 30 s, 6 digits), ±1 step, each step usable once.
 *  - Secrets at rest: AES-256-GCM with a key held only in function secrets.
 *  - Session / link tokens: 32 random bytes; only their SHA-256 is stored.
 */

const enc = new TextEncoder();
const PREFIX = 'pbkdf2-sha256';
export const PBKDF2_ITERATIONS = 600_000;

type Bytes = Uint8Array<ArrayBuffer>;

export function randomBytes(n: number): Bytes {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromB64(s: string): Bytes {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toB64url(bytes: Uint8Array): string {
  return toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A random bearer token (session, invite or reset link). */
export function randomToken(): string {
  return toB64url(randomBytes(32));
}

export async function sha256Hex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two byte arrays. */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function pbkdf2(password: string, salt: Bytes, iterations: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = randomBytes(16);
  const hash = await pbkdf2(password, salt, iterations);
  return `${PREFIX}$${iterations}$${toB64(salt)}$${toB64(hash)}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const parts = (stored ?? '').split('$');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    // Spend comparable time so a missing account cannot be told apart by timing.
    await pbkdf2(password, randomBytes(16), PBKDF2_ITERATIONS);
    return false;
  }
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 5_000_000) return false;
  const actual = await pbkdf2(password, fromB64(parts[2]), iterations);
  return timingSafeEqual(actual, fromB64(parts[3]));
}

/** True when a stored hash should be upgraded to the current iteration count. */
export function needsRehash(stored: string): boolean {
  const parts = stored.split('$');
  return parts[0] !== PREFIX || Number(parts[1]) < PBKDF2_ITERATIONS;
}

const COMMON = ['password', 'qwerty', 'letmein', 'welcome', 'admin', 'nexora', '123456', 'iloveyou', 'monkey', 'dragon'];

/** Returns a reason the password is not acceptable, or null. */
export function passwordProblem(password: string, email = ''): string | null {
  if (password.length < 12) return 'Use at least 12 characters.';
  if (password.length > 128) return 'Use at most 128 characters.';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (classes < 3) return 'Mix at least three of: lowercase, uppercase, digits, symbols.';
  const lower = password.toLowerCase();
  if (COMMON.some((w) => lower.includes(w))) return 'Avoid common words such as “password” or “admin”.';
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (local.length >= 4 && lower.includes(local)) return 'Do not include your email name in the password.';
  if (/(.)\1{3,}/.test(password)) return 'Avoid repeating the same character.';
  return null;
}

// ------------------------------------------------------------------------------------- TOTP

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Bytes {
  const clean = s.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of clean) {
    const i = B32.indexOf(c);
    if (i < 0) throw new Error('invalid base32');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** 160-bit secret, as authenticator apps expect. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export async function totpCode(secret: string, step: number, digits = 6): Promise<string> {
  const counter = new Uint8Array(8);
  let x = step;
  for (let i = 7; i >= 0; i--) {
    counter[i] = x & 0xff;
    x = Math.floor(x / 256);
  }
  const key = await crypto.subtle.importKey('raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 30_000);
}

/**
 * Checks a 6-digit code against the current step ±1. Returns the matched step, or null.
 * Steps at or below `lastStep` were already used and are refused (replay protection).
 */
export async function verifyTotp(secret: string, code: string, nowMs: number, lastStep = 0): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const now = totpStep(nowMs);
  let matched: number | null = null;
  for (const step of [now - 1, now, now + 1]) {
    // Check every candidate so the time taken does not depend on which one matched.
    const expected = await totpCode(secret, step);
    if (timingSafeEqual(enc.encode(expected), enc.encode(code)) && step > lastStep) matched = step;
  }
  return matched;
}

export function otpauthUri(secret: string, account: string, issuer = 'Nexora Admin'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// ------------------------------------------------------------------------- secrets at rest

async function aesKey(keyB64: string): Promise<CryptoKey> {
  const raw = fromB64(keyB64);
  if (raw.length !== 32) throw new Error('ADMIN_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(plain: string, keyB64: string): Promise<string> {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keyB64), enc.encode(plain)));
  return `v1.${toB64(iv)}.${toB64(ct)}`;
}

export async function decryptSecret(blob: string, keyB64: string): Promise<string> {
  const [v, iv, ct] = blob.split('.');
  if (v !== 'v1' || !iv || !ct) throw new Error('unknown secret format');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await aesKey(keyB64), fromB64(ct));
  return new TextDecoder().decode(plain);
}
