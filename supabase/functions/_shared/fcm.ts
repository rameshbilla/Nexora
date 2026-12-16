import { env } from './http.ts';

/**
 * Firebase Cloud Messaging HTTP v1. Authenticates with a Google service account
 * (FCM_SERVICE_ACCOUNT secret, JSON) by signing an RS256 JWT with WebCrypto.
 * Payloads carry a title, short body and an in-app link only, never message text.
 */

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cached: { token: string; exp: number } | null = null;

/** FCM_SERVICE_ACCOUNT holds the key file's JSON, either as is or base64-encoded (safer in env files). */
function serviceAccount(): ServiceAccount {
  const raw = env('FCM_SERVICE_ACCOUNT').trim();
  return JSON.parse(raw.startsWith('{') ? raw : new TextDecoder().decode(Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)))) as ServiceAccount;
}

function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${b64url(sig)}` }),
  });
  const body = (await res.json()) as { access_token: string; expires_in: number };
  if (!res.ok) throw new Error(`fcm auth ${res.status}`);
  cached = { token: body.access_token, exp: Date.now() + body.expires_in * 1000 };
  return cached.token;
}

/** Returns false when the token is no longer valid (caller should delete it). */
export async function sendPush(token: string, title: string, body: string, link: string | null, channel = 'reminders'): Promise<boolean> {
  const sa = serviceAccount();
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(sa)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title, body },
        data: link ? { link } : {},
        android: { priority: 'high', notification: { channel_id: channel } },
      },
    }),
  });
  if (res.status === 404 || res.status === 400) return false;
  if (!res.ok) throw new Error(`fcm send ${res.status}`);
  return true;
}
