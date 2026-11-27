/**
 * Mailbox provider interface. Gmail and Microsoft Graph implement it; other OAuth
 * providers can be added without touching the sync pipeline. IMAP with passwords is
 * deliberately not supported (Nexora never stores email passwords).
 */

export interface MailSummary {
  id: string;
  from: string;
  subject: string;
  receivedAt: string;
  /** Plain-text body, processed in memory and never stored in full. */
  text: string;
}

export interface ChangeSet {
  messages: MailSummary[];
  nextCursor: string | null;
}

export interface EmailProvider {
  readonly name: 'gmail' | 'outlook';
  readonly scopes: string[];
  authUrl(state: string, codeChallenge: string, redirectUri: string): string;
  exchangeCode(code: string, verifier: string, redirectUri: string): Promise<{ refreshToken: string; accessToken: string }>;
  refresh(refreshToken: string): Promise<{ accessToken: string; refreshToken?: string }>;
  profileEmail(accessToken: string): Promise<string>;
  /** Messages since the cursor (first run: last 30 days, at most `limit`). */
  listChanges(accessToken: string, cursor: string | null, limit: number): Promise<ChangeSet>;
  revoke(refreshToken: string): Promise<void>;
}

/**
 * Pre-filter so only likely financial mail is fetched in full. Matching is on sender and
 * subject; everything else is never downloaded.
 */
export const FINANCIAL_QUERY_TERMS = [
  'debited', 'credited', 'transaction', 'payment', 'bill', 'due', 'statement', 'emi', 'loan',
  'policy', 'premium', 'renewal', 'insurance', 'refund', 'invoice', 'receipt', 'subscription', 'otp', 'salary',
];

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#8377;|&#x20b9;/gi, '₹')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

export async function postForm(url: string, form: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form) });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`token endpoint ${res.status}: ${String(body['error'] ?? 'unknown')}`);
  return body;
}

export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { verifier, challenge };
}
