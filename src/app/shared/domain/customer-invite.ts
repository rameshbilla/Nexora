/** Texts and checks for a customer's activation / password link. Pure. */

const APP_LINK = 'app.nexora.android://activate';

export interface InviteState {
  id: string;
  kind: 'activate' | 'reset';
  created_at: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  shared_at: string | null;
  shared_via: 'whatsapp' | 'sms' | 'share' | 'copy' | null;
}

const ALPHABET = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{16}$/;

/** "abcd-efgh …", a pasted link or a whole pasted message → the 16-character code, or null. */
export function readCode(input: string): string | null {
  const text = input.trim();
  const inLink = /#([A-Za-z0-9-]{16,19})/.exec(text)?.[1];
  const inText = /\b([A-Za-z0-9]{4}(?:-[A-Za-z0-9]{4}){3})\b/.exec(text)?.[1];
  const c = (inLink ?? inText ?? text).replace(/[\s-]/g, '').toUpperCase();
  return ALPHABET.test(c) ? c : null;
}

/** ABCD-EFGH-JKLM-NPQR */
export function showCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1-');
}

/** Opens the app at the activation screen. After '#', so the code never reaches a web server's log. */
export function activationLink(code: string, webUrl: string): string {
  return `${webUrl ? webUrl.replace(/\/+$/, '') + '/' : APP_LINK}#${showCode(code)}`;
}

export interface InviteTextInput {
  name: string;
  owner: string;
  username: string;
  mobile: string;
  kind: 'activate' | 'reset';
  code: string;
  expires: string;
  webUrl: string;
  apkUrl: string | null;
}

/** The message the owner sends. It never contains a password. */
export function inviteText(i: InviteTextInput): string {
  const first = i.name.trim().split(/\s+/)[0] || 'there';
  const lines = i.kind === 'activate'
    ? [`Hi ${first}, ${i.owner || 'your owner'} has made a Nexora account for you. See your rent, loan, payments and receipts in it.`]
    : [`Hi ${first}, here is your link to set a new Nexora password.`];
  lines.push('');
  if (i.webUrl) lines.push(i.kind === 'activate' ? 'Activate your account:' : 'Set your new password:', activationLink(i.code, i.webUrl), '');
  if (i.apkUrl) lines.push(i.webUrl ? 'Nexora app for Android:' : '1. Install Nexora (Android):', i.apkUrl, '');
  if (!i.webUrl) lines.push(`${i.apkUrl ? '2. ' : ''}Open Nexora, tap Sign In, then "${i.kind === 'activate' ? 'Activate my account' : 'I have a code'}", and enter this code:`);
  lines.push(`${i.webUrl ? 'Code: ' : ''}${showCode(i.code)}`, '', `You choose your own password. Then sign in with your mobile number ${i.mobile} or username ${i.username}.`,
    `The code works once, until ${i.expires}. Do not share it with anyone.`);
  return lines.join('\n');
}

export type InviteStatus = 'none' | 'ready' | 'shared' | 'expired' | 'replaced' | 'used';

export function inviteStatus(i: InviteState | null, now: Date = new Date()): InviteStatus {
  if (!i) return 'none';
  if (i.used_at) return 'used';
  if (i.revoked_at) return 'replaced';
  if (Date.parse(i.expires_at) <= now.getTime()) return 'expired';
  return i.shared_at ? 'shared' : 'ready';
}

/** "Kiran Kumar" → "kiran.kumar"; made unique against names already used. */
export function suggestUsername(name: string, taken: ReadonlySet<string> = new Set()): string {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 24) || 'customer';
  const root = base.length < 3 ? `${base}.user` : base;
  let u = root;
  for (let n = 2; taken.has(u); n++) u = `${root}${n}`;
  return u;
}
