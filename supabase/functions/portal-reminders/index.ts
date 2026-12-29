import { adminClient, CORS_HEADERS, json } from '../_shared/http.ts';
// The app's own rules, bundled (scripts/build-portal-rules.mjs).
import { periodsToBill, remindersFor } from '../_shared/portal-rules.js';

/**
 * Hourly job (pg_cron → portal_run_reminders): creates the rent dues that have come round for
 * customers' agreements, then sends each customer the rent and loan reminders due today. Every
 * reminder has a key, so it goes out once however often this runs. Called without a JWT;
 * portal_job_claim() allows one run every 10 minutes and nothing is taken from the request.
 */

const PAGE = 100;

interface Batch {
  customer: { id: string; agreements: { agreement: { id: string } }[]; loans: unknown[] };
  settings: { days_before: number[]; on_due_day: boolean; overdue_every: number };
}

const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  const db = adminClient();
  const call = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };
  try {
    if (!(await call<boolean>('portal_job_claim'))) return json({ ok: true, skipped: true });
    const today = istToday();
    let after: string | null = null;
    let sent = 0;
    let failed = 0;
    for (let page = 0; page < 50; page++) {
      const start: string | null = after;
      let batch: Batch[] = await call('portal_reminder_batch', { p_after: after, p_limit: PAGE });
      if (!batch.length) break;
      after = batch[batch.length - 1].customer.id;
      const more = batch.length === PAGE;

      let billed = 0;
      for (const { customer } of batch) {
        for (const ag of customer.agreements) {
          const rows = periodsToBill(ag, today);
          if (rows.length) billed += await call<number>('portal_dues_add', { p_agreement: ag.agreement.id, p_rows: rows });
        }
      }
      // New dues change what is owed: read this page again.
      if (billed) batch = await call<Batch[]>('portal_reminder_batch', { p_after: start, p_limit: PAGE });

      for (const { customer, settings } of batch) {
        try {
          for (const n of remindersFor(customer, settings, today)) {
            if (await call<boolean>('portal_notice', { p_customer: customer.id, p_kind: n.kind, p_key: n.key, p_title: n.title, p_body: n.body, p_link: n.link })) sent++;
          }
        } catch (e) {
          failed++; // one customer's bad record must not stop the others
          console.error(JSON.stringify({ fn: 'portal-reminders', error: e instanceof Error ? e.message.slice(0, 160) : 'unknown' }));
        }
      }
      if (!more) break;
    }
    return json({ ok: true, sent, failed });
  } catch (e) {
    console.error(JSON.stringify({ fn: 'portal-reminders', error: e instanceof Error ? e.message.slice(0, 160) : 'unknown' }));
    return json({ ok: false }, 500);
  }
});
