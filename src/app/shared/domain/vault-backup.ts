/**
 * Encrypted backup file for the password vault. The file is useless without the backup
 * password: AES-256-GCM with a key derived by PBKDF2-SHA-256 (310,000 rounds, random salt).
 * Nothing about the logins (not even their names) is readable in the file.
 */
export interface BackupLogin {
  title: string;
  username: string;
  password: string;
  notes: string;
}

interface BackupFile {
  format: 'nexora-vault';
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iter: number;
  salt: string;
  iv: string;
  data: string;
}

const ITERATIONS = 310_000;
export const MIN_BACKUP_PASSWORD = 8;

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Encrypts the logins into the text of a backup file. */
export async function encryptBackup(logins: readonly BackupLogin[], password: string): Promise<string> {
  if (password.length < MIN_BACKUP_PASSWORD) throw new Error(`Use a backup password of at least ${MIN_BACKUP_PASSWORD} characters.`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify({ logins, exportedAt: new Date().toISOString() }));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const file: BackupFile = { format: 'nexora-vault', v: 1, kdf: 'PBKDF2-SHA256', iter: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(cipher) };
  return JSON.stringify(file);
}

/** Reads a backup file. Throws a readable error for a wrong password or a file that is not a backup. */
export async function decryptBackup(text: string, password: string): Promise<BackupLogin[]> {
  let file: BackupFile;
  try {
    file = JSON.parse(text) as BackupFile;
  } catch {
    throw new Error('This is not a Nexora password backup file.');
  }
  if (file?.format !== 'nexora-vault' || file.v !== 1) throw new Error('This is not a Nexora password backup file.');
  const key = await deriveKey(password, unb64(file.salt), file.iter);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) as BufferSource }, key, unb64(file.data) as BufferSource);
  } catch {
    throw new Error('Wrong backup password, or the file is damaged.');
  }
  const body = JSON.parse(new TextDecoder().decode(plain)) as { logins: BackupLogin[] };
  return (body.logins ?? []).map((l) => ({ title: String(l.title ?? ''), username: String(l.username ?? ''), password: String(l.password ?? ''), notes: String(l.notes ?? '') }));
}
