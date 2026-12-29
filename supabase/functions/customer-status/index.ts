import { z } from 'zod';
import { adminClient, handler, HttpError } from '../_shared/http.ts';

/**
 * A portal owner suspends, reactivates or closes one of their customers' accounts.
 *  1. The status is saved: from that moment the database refuses the account's requests
 *     (portal_request_check), even with an access token issued earlier.
 *  2. The sign-in is banned in Supabase Auth, so it cannot sign in or refresh.
 *  3. Its sessions are ended, so Edge Functions refuse the old token too.
 * Rent, loan, payment and receipt records are never touched. An account the customer already
 * had before joining is not banned: only its access to this owner's records closes.
 */

const schema = z.object({
  customer_id: z.string().uuid(),
  status: z.enum(['active', 'suspended', 'deactivated']),
  reason: z.string().trim().max(300).default(''),
});
const BAN = '876000h'; // 100 years

Deno.serve(
  handler({ name: 'customer-status', schema, perMinute: 30 }, async ({ user, body, db }) => {
    const { data: owner, error: e0 } = await db.rpc('is_portal_owner');
    if (e0) throw e0;
    if (owner !== true) throw new HttpError(403, 'forbidden', 'Only the owner can do this.');
    if (body.status !== 'active' && body.reason.length < 3) throw new HttpError(400, 'validation', 'Give a reason. The customer sees it when they try to sign in.');

    const admin = adminClient();
    const apply = async (status: string, reason: string) => {
      const { data, error } = await admin.rpc('customer_status_apply', { p_owner: user.id, p_customer: body.customer_id, p_status: status, p_reason: reason });
      if (error) {
        if (/^PT4\d\d$/.test(error.code ?? '')) throw new HttpError(Number(error.code.slice(2)), 'refused', error.message);
        throw error;
      }
      return data as { auth_user_id: string | null; previous: string; previous_reason: string };
    };
    // Reactivating lifts the ban first, so a failure never leaves "active" with a blocked sign-in.
    if (body.status === 'active') {
      const { data: row, error } = await db.from('customer_profiles').select('auth_user_id, created_account').eq('id', body.customer_id).eq('user_id', user.id).in('status', ['suspended', 'active']).maybeSingle();
      if (error) throw error;
      if (!row) throw new HttpError(404, 'not_found', 'That customer was not found, or the account is closed for good.');
      if (row.created_account && row.auth_user_id) {
        const { error: e } = await admin.auth.admin.updateUserById(row.auth_user_id, { ban_duration: 'none' });
        if (e) throw new HttpError(502, 'auth', 'Could not unblock the sign-in. Nothing was changed. Please try again.');
      }
      await apply('active', '');
      return { status: 'active' };
    }

    const r = await apply(body.status, body.reason);
    if (r.auth_user_id) {
      const { error } = await admin.auth.admin.updateUserById(r.auth_user_id, { ban_duration: BAN });
      if (error) throw new HttpError(502, 'auth', 'The account is closed to all rent and loan data, but its sign-in could not be blocked. Please try again.');
      const { error: e } = await admin.rpc('customer_end_sessions', { p_user: r.auth_user_id });
      // Not fatal: the ban stops the session from being refreshed and every data request is refused.
      if (e) console.error(JSON.stringify({ fn: 'customer-status', error: e.message.slice(0, 160) }));
    }
    return { status: body.status };
  }),
);
