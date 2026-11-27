import { env } from '../http.ts';
import { ChangeSet, EmailProvider, FINANCIAL_QUERY_TERMS, htmlToText, MailSummary, postForm } from './email-provider.ts';

/**
 * Gmail via the Gmail API, scope gmail.readonly (a RESTRICTED scope: public release needs
 * Google OAuth verification plus an annual CASA security assessment).
 */

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

interface GPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GPart[];
}

function b64url(data: string): string {
  const s = data.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function bodyText(part: GPart): string {
  if (part.mimeType === 'text/plain' && part.body?.data) return b64url(part.body.data);
  const kids = part.parts ?? [];
  const plain = kids.map(bodyText).find((t) => t.length > 0);
  if (plain) return plain;
  if (part.mimeType === 'text/html' && part.body?.data) return htmlToText(b64url(part.body.data));
  return '';
}

async function get<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new Error('gmail unauthorized');
  if (!res.ok) throw new Error(`gmail ${res.status}`);
  return (await res.json()) as T;
}

export const gmail: EmailProvider = {
  name: 'gmail',
  scopes: ['https://www.googleapis.com/auth/gmail.readonly', 'email'],

  authUrl(state, challenge, redirectUri) {
    const q = new URLSearchParams({
      client_id: env('GOOGLE_OAUTH_CLIENT_ID'),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: this.scopes.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'false',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  },

  async exchangeCode(code, verifier, redirectUri) {
    const t = await postForm('https://oauth2.googleapis.com/token', {
      code,
      code_verifier: verifier,
      client_id: env('GOOGLE_OAUTH_CLIENT_ID'),
      client_secret: env('GOOGLE_OAUTH_CLIENT_SECRET'),
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    if (!t['refresh_token']) throw new Error('google returned no refresh token');
    return { refreshToken: String(t['refresh_token']), accessToken: String(t['access_token']) };
  },

  async refresh(refreshToken) {
    const t = await postForm('https://oauth2.googleapis.com/token', {
      refresh_token: refreshToken,
      client_id: env('GOOGLE_OAUTH_CLIENT_ID'),
      client_secret: env('GOOGLE_OAUTH_CLIENT_SECRET'),
      grant_type: 'refresh_token',
    });
    return { accessToken: String(t['access_token']) };
  },

  async profileEmail(token) {
    return (await get<{ emailAddress: string }>(token, '/profile')).emailAddress;
  },

  async listChanges(token, cursor, limit): Promise<ChangeSet> {
    let ids: string[] = [];
    let nextCursor: string | null = cursor;
    if (cursor) {
      const h = await get<{ history?: Array<{ messagesAdded?: Array<{ message: { id: string } }> }>; historyId: string }>(
        token,
        `/history?startHistoryId=${encodeURIComponent(cursor)}&historyTypes=messageAdded&labelId=INBOX&maxResults=${limit}`,
      );
      ids = (h.history ?? []).flatMap((x) => x.messagesAdded ?? []).map((m) => m.message.id);
      nextCursor = h.historyId;
    } else {
      const q = encodeURIComponent(`newer_than:30d {${FINANCIAL_QUERY_TERMS.join(' ')}}`);
      const list = await get<{ messages?: Array<{ id: string }> }>(token, `/messages?q=${q}&maxResults=${limit}`);
      ids = (list.messages ?? []).map((m) => m.id);
      nextCursor = (await get<{ historyId: string }>(token, '/profile')).historyId;
    }

    const messages: MailSummary[] = [];
    for (const id of [...new Set(ids)].slice(0, limit)) {
      const m = await get<{ id: string; internalDate: string; payload: GPart & { headers: Array<{ name: string; value: string }> } }>(token, `/messages/${id}?format=full`);
      const header = (n: string) => m.payload.headers.find((h) => h.name.toLowerCase() === n)?.value ?? '';
      const subject = header('subject');
      const from = header('from').replace(/<[^>]+>/, '').replace(/"/g, '').trim() || header('from');
      // Incremental history can include non-financial mail: apply the same pre-filter.
      if (cursor && !FINANCIAL_QUERY_TERMS.some((t) => `${subject} ${from}`.toLowerCase().includes(t))) continue;
      messages.push({ id: m.id, from, subject, receivedAt: new Date(Number(m.internalDate)).toISOString(), text: bodyText(m.payload).slice(0, 8000) });
    }
    return { messages, nextCursor };
  },

  async revoke(refreshToken) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, { method: 'POST' });
  },
};
