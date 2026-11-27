import { z } from 'zod';
import { handler, HttpError } from '../_shared/http.ts';
import { extractTransaction } from '../_shared/pipeline.ts';
import { isOtpMessage, redactForAi } from '../_shared/redact.ts';

/** Extracts a transaction from one of the caller's messages (or text they shared). */
Deno.serve(
  handler(
    {
      name: 'extract-transaction',
      schema: z.union([z.object({ message_id: z.uuid() }), z.object({ text: z.string().min(10).max(2000) })]),
      perMinute: 20,
    },
    async ({ db, body, user }) => {
      let msg;
      let text: string;
      if ('message_id' in body) {
        const { data } = await db.from('messages').select('id, user_id, channel, sender, subject, snippet, received_at, category_source').eq('id', body.message_id).maybeSingle();
        if (!data || data.user_id !== user.id) throw new HttpError(404, 'not_found', 'Message not found.');
        msg = data;
        text = `${data.subject}\n${data.snippet}`;
      } else {
        // Shared text gets a message row first so the transaction can point back to it.
        const { data, error } = await db
          .from('messages')
          .insert({ user_id: user.id, channel: 'shared', external_id: crypto.randomUUID(), sender: 'Shared to Nexora', subject: 'Shared message', snippet: body.text.slice(0, 500), received_at: new Date().toISOString(), category: 'banking', category_source: 'rule' })
          .select('id, user_id, channel, sender, subject, snippet, received_at, category_source')
          .single();
        if (error) throw error;
        msg = data;
        text = body.text;
      }
      if (isOtpMessage(text)) throw new HttpError(400, 'otp', 'OTP messages are not transactions.');
      const id = await extractTransaction(db, msg, redactForAi(text));
      return { transaction_id: id };
    },
  ),
);
