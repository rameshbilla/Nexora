import { z } from 'zod';
import { adminClient, handler } from '../_shared/http.ts';
import { providerFor } from '../_shared/providers/outlook.ts';

/**
 * Permanent account deletion (Google Play requirement; also reachable from the public
 * web form). Order: revoke mailbox access → delete stored files → keep a pseudonymous
 * consent record → delete the auth user, which cascades to every user-owned row.
 */

const BUCKETS = ['policy-documents', 'bills-and-receipts', 'bank-statements', 'personal-documents', 'profile-images', 'exports', 'warranty-documents', 'note-attachments'];

async function removeFolder(bucket: string, prefix: string): Promise<void> {
  const storage = adminClient().storage.from(bucket);
  for (;;) {
    const { data } = await storage.list(prefix, { limit: 100 });
    if (!data?.length) return;
    await storage.remove(data.map((f) => `${prefix}/${f.name}`));
    if (data.length < 100) return;
  }
}

async function sha256(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(
  handler({ name: 'account-deletion', schema: z.object({ confirmation: z.literal('DELETE') }), perMinute: 2 }, async ({ user }) => {
    const admin = adminClient();

    // 1. Revoke every mailbox token.
    const { data: accounts } = await admin.from('connected_accounts').select('id, provider').eq('user_id', user.id);
    for (const a of accounts ?? []) {
      if (a.provider !== 'gmail' && a.provider !== 'outlook') continue;
      const { data: token } = await admin.rpc('read_oauth_token', { p_account: a.id });
      if (token) await (await providerFor(a.provider)).revoke(token as string).catch(() => undefined);
      await admin.rpc('delete_oauth_token', { p_account: a.id });
    }

    // 2. Delete stored files.
    for (const b of BUCKETS) await removeFolder(b, user.id);

    // 3. Pseudonymous record of consents given (legal retention), no direct identifiers.
    const { data: consents } = await admin.from('consents').select('consent_type, version, granted_at, revoked_at').eq('user_id', user.id);
    await admin.from('audit_logs').insert({
      user_id: null,
      actor_id: null,
      action: 'account_deleted',
      metadata: { subject: await sha256(`nexora:${user.id}`), consents: consents ?? [] },
    });

    // 4. Delete the auth user → profiles → every table via ON DELETE CASCADE.
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
    return { deleted: true };
  }),
);
