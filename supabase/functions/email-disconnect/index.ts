import { z } from 'zod';
import { adminClient, audit, handler, HttpError } from '../_shared/http.ts';
import { providerFor } from '../_shared/providers/outlook.ts';

/** Revokes provider access, deletes the stored token, and optionally the synced messages. */
Deno.serve(
  handler({ name: 'email-disconnect', schema: z.object({ connected_account_id: z.uuid(), delete_messages: z.boolean() }), perMinute: 5 }, async ({ db, body, user }) => {
    const { data: acc } = await db.from('connected_accounts').select('id, provider').eq('id', body.connected_account_id).maybeSingle();
    if (!acc) throw new HttpError(404, 'not_found', 'Account not found.');
    const admin = adminClient();

    if (acc.provider === 'gmail' || acc.provider === 'outlook') {
      const { data: token } = await admin.rpc('read_oauth_token', { p_account: acc.id });
      if (token) await (await providerFor(acc.provider)).revoke(token as string).catch(() => undefined);
      await admin.rpc('delete_oauth_token', { p_account: acc.id });
    }
    await db.from('connected_accounts').update({ status: 'disconnected', sync_cursor: null }).eq('id', acc.id);
    if (body.delete_messages) await db.from('messages').delete().eq('connected_account_id', acc.id);

    await db.from('consents').update({ revoked_at: new Date().toISOString() }).eq('consent_type', 'email_access').is('revoked_at', null);
    await audit(user.id, 'mailbox_disconnected', { provider: acc.provider, deleted_messages: body.delete_messages });
    return { ok: true };
  }),
);
