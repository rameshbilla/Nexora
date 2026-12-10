/**
 * Encrypted backup file for the password vault and the card vault. The file is useless without the backup
 * password: AES-256-GCM with a key derived by PBKDF2-SHA-256 (310,000 rounds, random salt).
 * Nothing about the logins (not even their names) is readable in the file.
 */
export interface BackupLogin {
  title: string;
  username: string;
  password: string;
  notes: string;
}

/** One saved card: matched back to the account on restore by id, else by bank and last 4. */
export interface BackupCard {
  accountId: string;
  bank: string;
  last4: string;
  pub: { holder: string; expiry: string; network: string; accountNumber?: string };
  secrets: { number: string; cvv: string; pin: string; mobilePin: string } | null;
}

export interface BackupContents {
  logins: BackupLogin[];
  cards: BackupCard[];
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

/** Encrypts the logins (and saved cards) into the text of a backup file. */
export async function encryptBackup(logins: readonly BackupLogin[], password: string, cards: readonly BackupCard[] = []): Promise<string> {
  if (password.length < MIN_BACKUP_PASSWORD) throw new Error(`Use a backup password of at least ${MIN_BACKUP_PASSWORD} characters.`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify({ logins, cards, exportedAt: new Date().toISOString() }));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const file: BackupFile = { format: 'nexora-vault', v: 1, kdf: 'PBKDF2-SHA256', iter: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(cipher) };
  return JSON.stringify(file);
}

/** Reads the logins of a backup file. Throws a readable error for a wrong password or a file that is not a backup. */
export async function decryptBackup(text: string, password: string): Promise<BackupLogin[]> {
  return (await readBackup(text, password)).logins;
}

/** Reads everything in a backup file: logins and saved cards (older files have no cards). */
export async function readBackup(text: string, password: string): Promise<BackupContents> {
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
  const body = JSON.parse(new TextDecoder().decode(plain)) as { logins?: BackupLogin[]; cards?: BackupCard[] };
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    logins: (body.logins ?? []).map((l) => ({ title: String(l.title ?? ''), username: String(l.username ?? ''), password: String(l.password ?? ''), notes: String(l.notes ?? '') })),
    cards: (Array.isArray(body.cards) ? body.cards : [])
      .filter((c) => c && typeof c.last4 === 'string' && c.pub)
      .map((c) => ({
        accountId: str(c.accountId),
        bank: str(c.bank),
        last4: str(c.last4),
        pub: { holder: str(c.pub.holder), expiry: str(c.pub.expiry), network: str(c.pub.network), ...(c.pub.accountNumber ? { accountNumber: str(c.pub.accountNumber) } : {}) },
        secrets: c.secrets ? { number: str(c.secrets.number), cvv: str(c.secrets.cvv), pin: str(c.secrets.pin), mobilePin: str(c.secrets.mobilePin) } : null,
      })),
  };
}
