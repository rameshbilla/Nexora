import { z } from 'zod';
import { sendPush } from '../_shared/fcm.ts';
import { adminClient, CORS_HEADERS, json } from '../_shared/http.ts';

/**
 * Sends one in-app notification to the user's phones as a Firebase push. Called by the
 * notifications_push trigger (pg_net) with only the notification id; verify_jwt is off.
 * push_claim() releases each notification once and only while it is fresh, so calling this
 * again, or from outside, sends nothing.
 */

const schema = z.object({ id: z.string().uuid() });

interface Claim {
  title: string;
  body: string;
  link: string | null;
  tokens: { id: string; token: string }[];
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ ok: false }, 400);

  const db = adminClient();
  const { data, error } = await db.rpc('push_claim', { p_id: parsed.data.id });
  if (error) {
    console.error(JSON.stringify({ fn: 'push-send', error: error.message.slice(0, 160) }));
    return json({ ok: false }, 500);
  }
  const claim = data as Claim | null;
  if (!claim) return json({ ok: true, sent: 0 });

  const body = claim.body.length > 180 ? `${claim.body.slice(0, 177)}…` : claim.body;
  let sent = 0;
  for (const t of claim.tokens) {
    try {
      if (await sendPush(t.token, claim.title, body, claim.link, 'messages')) sent++;
      else await db.rpc('push_drop_token', { p_id: t.id });
    } catch (e) {
      console.error(JSON.stringify({ fn: 'push-send', error: e instanceof Error ? e.message.slice(0, 160) : 'unknown' }));
    }
  }
  // How many phones Google accepted it for: shown to a portal owner as the delivery status.
  if (claim.tokens.length) await db.rpc('push_result', { p_id: parsed.data.id, p_accepted: sent });
  return json({ ok: true, sent });
});
