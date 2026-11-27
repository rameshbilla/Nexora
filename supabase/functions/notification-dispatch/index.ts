import { sendPush } from '../_shared/fcm.ts';
import { adminClient, CORS_HEADERS, HttpError, json, requireServiceRole } from '../_shared/http.ts';

/**
 * Runs every 15 minutes (pg_cron). Sends reminders whose time has come as push
 * notifications and in-app notifications, once each, then marks them done.
 * Local notifications scheduled on the phone cover the offline case; push covers
 * reminders created on the server (e.g. bills found in email).
 */

const BATCH = 200;

function inr(paise: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100);
}

function linkFor(entity: string, id: string | null): string {
  if (entity === 'bill' && id) return `/finance/bills/${id}`;
  if (entity === 'emi' && id) return `/finance/loans/${id}`;
  if (entity === 'policy' && id) return `/finance/policies/${id}`;
  return '/tabs/calendar';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  try {
    requireServiceRole(req);
    const db = adminClient();
    const { data: due, error } = await db
      .from('reminders')
      .select('id, user_id, entity_type, entity_id, title, subtitle, amount')
      .eq('done', false)
      .is('deleted_at', null)
      .lte('remind_at', new Date().toISOString())
      .order('remind_at')
      .limit(BATCH);
    if (error) throw error;

    let sent = 0;
    for (const r of due ?? []) {
      // Mark done first so a crash mid-loop never sends the same reminder twice.
      const { data: claimed } = await db.from('reminders').update({ done: true }).eq('id', r.id).eq('done', false).select('id');
      if (!claimed?.length) continue;

      const body = r.amount ? `${inr(r.amount)} · ${r.subtitle}` : r.subtitle;
      const link = linkFor(r.entity_type, r.entity_id);
      await db.from('notifications').insert({ user_id: r.user_id, reminder_id: r.id, channel: 'push', title: r.title, body, link });

      const { data: tokens } = await db.from('device_tokens').select('id, fcm_token').eq('user_id', r.user_id);
      for (const t of tokens ?? []) {
        try {
          const ok = await sendPush(t.fcm_token, r.title, body, link);
          if (!ok) await db.from('device_tokens').delete().eq('id', t.id);
          else sent++;
        } catch (e) {
          console.error(JSON.stringify({ fn: 'notification-dispatch', error: e instanceof Error ? e.message.slice(0, 120) : 'unknown' }));
        }
      }
    }
    return json({ reminders: due?.length ?? 0, pushes: sent });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: { code: e.code, message: e.message } }, e.status);
    return json({ error: { code: 'server', message: 'Dispatch failed.' } }, 500);
  }
});
