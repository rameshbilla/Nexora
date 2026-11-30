import { z } from 'zod';
import { adminClient, env, handler } from '../_shared/http.ts';
import { pkce } from '../_shared/providers/email-provider.ts';
import { providerFor } from '../_shared/providers/outlook.ts';

/**
 * Starts OAuth 2.0 (authorization code + PKCE). Returns the provider consent URL the app
 * opens in a Custom Tab. The PKCE verifier and a random single-use state stay server-side.
 */
Deno.serve(
  handler({ name: 'email-connect', schema: z.object({ provider: z.enum(['gmail', 'outlook']) }), perMinute: 5 }, async ({ body, user }) => {
    // Tell the app plainly when the OAuth client for this provider has not been configured yet.
    const [idVar, secretVar] = body.provider === 'gmail' ? ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'] : ['MS_OAUTH_CLIENT_ID', 'MS_OAUTH_CLIENT_SECRET'];
    if (!Deno.env.get(idVar) || !Deno.env.get(secretVar)) {
      const name = body.provider === 'gmail' ? 'Gmail' : 'Outlook';
      return { url: null, message: `${name} connection is not set up on the server yet. Share bank SMS or emails to Nexora in the meantime.` };
    }
    const provider = await providerFor(body.provider);
    const { verifier, challenge } = await pkce();
    const state = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
    const { error } = await adminClient().from('oauth_states').insert({ state, user_id: user.id, provider: body.provider, code_verifier: verifier });
    if (error) throw error;
    const redirectUri = `${env('SUPABASE_URL')}/functions/v1/oauth-callback`;
    return { url: provider.authUrl(state, challenge, redirectUri) };
  }),
);
