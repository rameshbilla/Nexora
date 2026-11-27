import { adminClient, env } from '../_shared/http.ts';
import { providerFor } from '../_shared/providers/outlook.ts';

/**
 * OAuth redirect target (verify_jwt = false in config.toml: providers send no Supabase JWT).
 * Trust comes from the single-use, 10-minute `state` created by email-connect for a
 * signed-in user. The refresh token goes straight into Supabase Vault.
 */

const APP_RETURN = 'app.nexora.android://settings/accounts';

function page(title: string, message: string, ok: boolean): Response {
  const target = `${APP_RETURN}?status=${ok ? 'connected' : 'failed'}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>body{font-family:system-ui,sans-serif;background:#f6f4ff;color:#17153a;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center}
a{display:inline-block;margin-top:16px;background:#5b3fe4;color:#fff;padding:12px 24px;border-radius:999px;text-decoration:none;font-weight:600}</style></head>
<body><div><h1>${title}</h1><p>${message}</p><a href="${target}">Return to Nexora</a></div>
<script>setTimeout(function(){location.href=${JSON.stringify(target)}},800)</script></body></html>`;
  return new Response(html, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (url.searchParams.get('error')) return page('Not connected', 'You cancelled the connection. Nothing was shared with Nexora.', false);
  if (!state || !code) return page('Not connected', 'The link was incomplete. Please try again from the app.', false);

  const db = adminClient();
  // Consume the state atomically: delete returns the row only once.
  const { data: st } = await db.from('oauth_states').delete().eq('state', state).gt('expires_at', new Date().toISOString()).select().maybeSingle();
  if (!st) return page('Not connected', 'This link has expired. Please start again from the app.', false);

  try {
    const provider = await providerFor(st.provider);
    const redirectUri = `${env('SUPABASE_URL')}/functions/v1/oauth-callback`;
    const tokens = await provider.exchangeCode(code, st.code_verifier, redirectUri);
    const email = await provider.profileEmail(tokens.accessToken);

    const { data: acc, error } = await db
      .from('connected_accounts')
      .upsert(
        { user_id: st.user_id, provider: st.provider, display_label: email, external_account_id: email.toLowerCase(), status: 'active', scopes: provider.scopes, deleted_at: null },
        { onConflict: 'user_id,provider,external_account_id' },
      )
      .select('id')
      .single();
    if (error) throw error;

    const { error: vErr } = await db.rpc('store_oauth_token', { p_user: st.user_id, p_account: acc.id, p_email: email, p_refresh_token: tokens.refreshToken });
    if (vErr) throw vErr;

    await db.from('consents').insert({ user_id: st.user_id, consent_type: 'email_access', version: '2026-11', granted: true, granted_at: new Date().toISOString() });
    await db.from('audit_logs').insert({ user_id: st.user_id, actor_id: st.user_id, action: 'mailbox_connected', entity_type: 'connected_account', entity_id: acc.id, metadata: { provider: st.provider } });

    // First sync in the background so the user sees messages soon.
    await db.rpc('invoke_edge_function', { p_name: 'email-sync', p_body: { mode: 'account', connected_account_id: acc.id } }).then(() => undefined, () => undefined);
    return page('Connected', `${email} is now connected. Nexora will look for bank alerts, bills and renewals.`, true);
  } catch (e) {
    console.error(JSON.stringify({ fn: 'oauth-callback', error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' }));
    return page('Not connected', 'Something went wrong while connecting. Please try again.', false);
  }
});
