import { z } from 'zod';
import { deleteUserAccount } from '../_shared/account-deletion.ts';
import { handler } from '../_shared/http.ts';

/**
 * Permanent account deletion (Google Play requirement; also reachable from the public
 * web form). The steps live in _shared/account-deletion.ts so an approved request from the
 * Admin Console follows exactly the same sequence.
 */

Deno.serve(
  handler({ name: 'account-deletion', schema: z.object({ confirmation: z.literal('DELETE') }), perMinute: 2 }, async ({ user }) => {
    await deleteUserAccount(user.id);
    return { deleted: true };
  }),
);
