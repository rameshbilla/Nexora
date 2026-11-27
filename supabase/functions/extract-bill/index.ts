import { z } from 'zod';
import { handler, HttpError } from '../_shared/http.ts';
import { extractBill } from '../_shared/pipeline.ts';
import { redactForAi } from '../_shared/redact.ts';

/** Extracts a bill (provider, amount due, due date) from one of the caller's messages. */
Deno.serve(
  handler({ name: 'extract-bill', schema: z.object({ message_id: z.uuid() }), perMinute: 20 }, async ({ db, body, user }) => {
    const { data: msg } = await db.from('messages').select('id, user_id, channel, sender, subject, snippet, received_at, category_source').eq('id', body.message_id).maybeSingle();
    if (!msg || msg.user_id !== user.id) throw new HttpError(404, 'not_found', 'Message not found.');
    const id = await extractBill(db, msg, redactForAi(`${msg.subject}\n${msg.snippet}`));
    return { bill_id: id };
  }),
);
