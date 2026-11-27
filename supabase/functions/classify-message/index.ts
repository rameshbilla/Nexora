import { z } from 'zod';
import { handler, HttpError } from '../_shared/http.ts';
import { processMessage } from '../_shared/pipeline.ts';

/** Re-runs classification (and extraction) for one of the caller's messages. */
Deno.serve(
  handler({ name: 'classify-message', schema: z.object({ message_id: z.uuid() }), perMinute: 30 }, async ({ db, body, user }) => {
    // User-scoped client: RLS guarantees the message belongs to the caller.
    const { data: msg, error } = await db
      .from('messages')
      .select('id, user_id, channel, sender, subject, snippet, received_at, category_source')
      .eq('id', body.message_id)
      .maybeSingle();
    if (error || !msg) throw new HttpError(404, 'not_found', 'Message not found.');
    if (msg.user_id !== user.id) throw new HttpError(404, 'not_found', 'Message not found.');
    return processMessage(db, msg, msg.snippet);
  }),
);
