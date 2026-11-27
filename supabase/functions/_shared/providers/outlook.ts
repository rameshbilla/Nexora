import { env } from '../http.ts';
import { ChangeSet, EmailProvider, FINANCIAL_QUERY_TERMS, htmlToText, MailSummary, postForm } from './email-provider.ts';

/** Outlook / Hotmail / Microsoft 365 via Microsoft Graph, delegated Mail.Read. */

const AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0/me';

async function get<T>(token: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.body-content-type="text"' } });
  if (res.status === 401) throw new Error('graph unauthorized');
  if (!res.ok) throw new Error(`graph ${res.status}`);
  return (await res.json()) as T;
}

interface GraphMessage {
  id: string;
  subject: string | null;
  receivedDateTime: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  body?: { contentType: string; content: string };
  '@removed'?: unknown;
}

export const outlook: EmailProvider = {
  name: 'outlook',
  scopes: ['offline_access', 'User.Read', 'Mail.Read'],

  authUrl(state, challenge, redirectUri) {
    const q = new URLSearchParams({
      client_id: env('MS_OAUTH_CLIENT_ID'),
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: this.scopes.join(' '),
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return `${AUTH}/authorize?${q}`;
  },

  async exchangeCode(code, verifier, redirectUri) {
    const t = await postForm(`${AUTH}/token`, {
      client_id: env('MS_OAUTH_CLIENT_ID'),
      client_secret: env('MS_OAUTH_CLIENT_SECRET'),
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      scope: this.scopes.join(' '),
    });
    return { refreshToken: String(t['refresh_token']), accessToken: String(t['access_token']) };
  },

  async refresh(refreshToken) {
    const t = await postForm(`${AUTH}/token`, {
      client_id: env('MS_OAUTH_CLIENT_ID'),
      client_secret: env('MS_OAUTH_CLIENT_SECRET'),
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      scope: this.scopes.join(' '),
    });
    // Microsoft rotates refresh tokens; the caller stores the new one.
    return { accessToken: String(t['access_token']), refreshToken: t['refresh_token'] ? String(t['refresh_token']) : undefined };
  },

  async profileEmail(token) {
    const me = await get<{ mail?: string; userPrincipalName: string }>(token, GRAPH);
    return me.mail ?? me.userPrincipalName;
  },

  async listChanges(token, cursor, limit): Promise<ChangeSet> {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    let url =
      cursor ??
      `${GRAPH}/mailFolders/inbox/messages/delta?$select=id,subject,receivedDateTime,from,body&$filter=receivedDateTime ge ${since}&$top=${Math.min(limit, 50)}`;
    const messages: MailSummary[] = [];
    let nextCursor: string | null = null;
    while (url && messages.length < limit) {
      const page = await get<{ value: GraphMessage[]; '@odata.nextLink'?: string; '@odata.deltaLink'?: string }>(token, url);
      for (const m of page.value) {
        if (m['@removed']) continue;
        const subject = m.subject ?? '';
        const from = m.from?.emailAddress?.name ?? m.from?.emailAddress?.address ?? '';
        if (!FINANCIAL_QUERY_TERMS.some((t) => `${subject} ${from}`.toLowerCase().includes(t))) continue;
        const raw = m.body?.content ?? '';
        messages.push({ id: m.id, from, subject, receivedAt: m.receivedDateTime, text: (m.body?.contentType === 'html' ? htmlToText(raw) : raw).slice(0, 8000) });
      }
      nextCursor = page['@odata.deltaLink'] ?? page['@odata.nextLink'] ?? null;
      url = page['@odata.nextLink'] ?? '';
    }
    return { messages, nextCursor };
  },

  async revoke() {
    // Microsoft has no token revocation endpoint for this flow. Deleting the stored refresh
    // token ends Nexora's access; users can also remove the app at account.live.com/consent.
  },
};

export function providerFor(name: 'gmail' | 'outlook'): Promise<EmailProvider> {
  return name === 'gmail' ? import('./gmail.ts').then((m) => m.gmail) : Promise.resolve(outlook);
}
