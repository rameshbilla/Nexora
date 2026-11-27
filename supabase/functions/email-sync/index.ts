import { SupabaseClient } from '@supabase/supabase-js';
import { adminClient, CORS_HEADERS, env, HttpError, json, userClient } from '../_shared/http.ts';
import { processMessage } from '../_shared/pipeline.ts';
import { providerFor } from '../_shared/providers/outlook.ts';

/**
 * Pulls new mail for connected accounts and runs the message pipeline.
 * Called three ways:
 *   - pg_cron every 15 min with the service-role key: { mode: 'scheduled' } → all active accounts
 *   - oauth-callback after connecting: { mode: 'account', connected_account_id }
 *   - the app ("Sync now") with the user's JWT: { connected_account_id } → only that user's account
 * Each run is bounded (accounts × messages) so it finishes within Edge Function limits.
 */

const MAX_ACCOUNTS_PER_RUN = 25;
const MAX_MESSAGES_PER_ACCOUNT = 40;

interface AccountRow {
  id: string;
  user_id: string;
  provider: 'gmail' | 'outlook';
  sync_cursor: string | null;
}

async function syncAccount(db: SupabaseClient, acc: AccountRow): Promise<number> {
  const provider = await providerFor(acc.provider);
  const { data: refreshToken } = await db.rpc('read_oauth_token', { p_account: acc.id });
  if (!refreshToken) {
    await db.from('connected_accounts').update({ status: 'needs_reauth' }).eq('id', acc.id);
    return 0;
  }

  let accessToken: string;
  try {
    const t = await provider.refresh(refreshToken as string);
    accessToken = t.accessToken;
    if (t.refreshToken) await db.rpc('store_oauth_token', { p_user: acc.user_id, p_account: acc.id, p_email: '', p_refresh_token: t.refreshToken });
  } catch {
    await db.from('connected_accounts').update({ status: 'needs_reauth' }).eq('id', acc.id);
    return 0;
  }

  const { messages, nextCursor } = await provider.listChanges(accessToken, acc.sync_cursor, MAX_MESSAGES_PER_ACCOUNT);
  let stored = 0;
  for (const m of messages) {
    const bodyHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(m.text))), (b) => b.toString(16).padStart(2, '0')).join('');
    const { data: row, error } = await db
      .from('messages')
      .upsert(
        {
          user_id: acc.user_id,
          connected_account_id: acc.id,
          channel: 'email',
          external_id: m.id,
          sender: m.from.slice(0, 120),
          subject: m.subject.slice(0, 300),
          snippet: m.text.replace(/\s+/g, ' ').slice(0, 500),
          received_at: m.receivedAt,
          body_hash: bodyHash,
        },
        { onConflict: 'user_id,channel,external_id', ignoreDuplicates: true },
      )
      .select('id, user_id, channel, sender, subject, received_at, category_source');
    if (error || !row?.length) continue; // already processed
    stored++;
    try {
      await processMessage(db, row[0], m.text);
    } catch (e) {
      console.error(JSON.stringify({ fn: 'email-sync', step: 'process', error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' }));
    }
  }
  await db.from('connected_accounts').update({ sync_cursor: nextCursor, last_synced_at: new Date().toISOString(), status: 'active' }).eq('id', acc.id);
  return stored;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const body = (await req.json().catch(() => ({}))) as { mode?: string; connected_account_id?: string };
    const isService = auth === `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`;
    const admin = adminClient();

    let accounts: AccountRow[] = [];
    if (isService) {
      let q = admin.from('connected_accounts').select('id, user_id, provider, sync_cursor').eq('status', 'active').in('provider', ['gmail', 'outlook']).is('deleted_at', null);
      if (body.mode === 'account' && body.connected_account_id) q = q.eq('id', body.connected_account_id);
      const { data } = await q.order('last_synced_at', { ascending: true, nullsFirst: true }).limit(MAX_ACCOUNTS_PER_RUN);
      accounts = (data ?? []) as AccountRow[];
    } else {
      if (!auth.startsWith('Bearer ')) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
      const user = userClient(auth);
      const { data: u } = await user.auth.getUser(auth.slice(7));
      if (!u.user) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
      const { data: limited } = await admin.rpc('consume_rate_limit', { p_user: u.user.id, p_bucket: 'email-sync', p_limit: 1, p_window: '5 minutes' });
      if (limited !== true) throw new HttpError(429, 'rate_limited', 'Sync runs at most every 5 minutes.');
      // RLS-scoped lookup proves ownership of the account.
      const { data } = await user.from('connected_accounts').select('id, user_id, provider, sync_cursor').eq('id', body.connected_account_id ?? '').maybeSingle();
      if (!data) throw new HttpError(404, 'not_found', 'Account not found.');
      accounts = [data as AccountRow];
    }

    let synced = 0;
    for (const acc of accounts) {
      try {
        synced += await syncAccount(admin, acc);
      } catch (e) {
        await admin.from('connected_accounts').update({ status: 'error' }).eq('id', acc.id);
        console.error(JSON.stringify({ fn: 'email-sync', account: acc.id, error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' }));
      }
    }
    return json({ synced, accounts: accounts.length });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: { code: e.code, message: e.message } }, e.status);
    return json({ error: { code: 'server', message: 'Sync failed. Please try again later.' } }, 500);
  }
});
