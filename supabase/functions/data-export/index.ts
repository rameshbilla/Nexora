import { strToU8, zipSync } from 'fflate';
import { z } from 'zod';
import { adminClient, audit, handler, HttpError } from '../_shared/http.ts';

/**
 * Builds a ZIP of everything the user stored (JSON + CSV per table, plus uploaded files),
 * saves it to the private `exports` bucket and returns a 24-hour signed link.
 * Limited to one export per day. Reads use the user's RLS-scoped client.
 */

const TABLES = [
  'profiles', 'user_settings', 'consents', 'connected_accounts', 'messages', 'bank_accounts', 'transactions',
  'bills', 'bill_payments', 'bill_categories', 'recurring_bill_templates', 'bill_daily_entries', 'chit_groups', 'chit_group_members', 'chit_group_cycles', 'chit_group_payments', 'chit_lifting_requests', 'chit_lifting_results', 'insurance_policies', 'loans', 'emi_payments', 'subscriptions', 'expenses',
  'budgets', 'savings_goals', 'reminders', 'notifications', 'documents', 'ai_processing_logs',
  'warranty_products', 'warranty_coverages', 'warranty_documents', 'warranty_service_history', 'warranty_claims',
  'vault_persons', 'vault_categories', 'vault_tags', 'vault_entities', 'vault_documents', 'vault_document_sources', 'vault_document_tags',
  'note_folders', 'notes', 'note_attachments',
  'chit_funds', 'chit_installments', 'lending_records', 'lending_rate_changes', 'lending_payments',
  'interest_accounts', 'bank_interest_entries', 'finance_attachments', 'finance_audit',
  'calendar_events', 'calendar_event_exceptions',
  'smart_link_categories', 'smart_links', 'tasks', 'task_completions', 'card_emis', 'rental_properties', 'rental_units', 'rental_tenants', 'rental_agreements', 'rental_rent_revisions',
  'rental_agreement_tenants', 'rental_rent_dues', 'rental_payments', 'rental_payment_allocations', 'rental_audit_log',
  'medicine_categories', 'medicine_master', 'medicine_sources', 'user_medicine_inventory', 'medicine_reminders',
  'portal_settings', 'customer_profiles', 'customer_loans', 'payment_receipts', 'customer_notices', 'customer_audit_log',
];
const MAX_FILE_BYTES = 60 * 1024 * 1024;

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    // Quote, and neutralise spreadsheet formula injection.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
}

Deno.serve(
  handler({ name: 'data-export', schema: z.object({}).passthrough(), perMinute: 2 }, async ({ db, user }) => {
    const admin = adminClient();
    const { data: allowed } = await admin.rpc('consume_rate_limit', { p_user: user.id, p_bucket: 'data-export-day', p_limit: 1, p_window: '1 day' });
    if (allowed !== true) throw new HttpError(429, 'rate_limited', 'You can request one export per day. Try again tomorrow.');

    const files: Record<string, Uint8Array> = {};
    for (const t of TABLES) {
      const { data, error } = await db.from(t).select('*').limit(50_000);
      if (error) throw error;
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      files[`data/${t}.json`] = strToU8(JSON.stringify(rows, null, 2));
      files[`data/${t}.csv`] = strToU8(toCsv(rows));
    }

    // A tenant's or borrower's own rent and loans (they belong to the owner's tables). [] for everyone else.
    const { data: portal, error: portalError } = await db.rpc('portal_data');
    if (portalError) throw portalError;
    files['data/my_rent_and_loans.json'] = strToU8(JSON.stringify(portal ?? [], null, 2));

    let total = 0;
    const { data: docs } = await db.from('documents').select('bucket, storage_path, file_name').is('deleted_at', null);
    for (const d of docs ?? []) {
      if (!d.storage_path.startsWith(`${user.id}/`)) continue;
      const { data: blob } = await admin.storage.from(d.bucket).download(d.storage_path);
      if (!blob) continue;
      total += blob.size;
      if (total > MAX_FILE_BYTES) break;
      files[`documents/${d.bucket}/${d.file_name.replace(/[^\w.\- ]/g, '_')}`] = new Uint8Array(await blob.arrayBuffer());
    }
    files['README.txt'] = strToU8(
      `Nexora data export for your account, created ${new Date().toISOString()}.\nAmounts are in paise (divide by 100 for rupees).\n` +
        (total > MAX_FILE_BYTES ? 'Some documents were too large to include; download them from the app.\n' : ''),
    );

    const zip = zipSync(files, { level: 6 });
    const path = `${user.id}/nexora-export-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}.zip`;
    const { error: upErr } = await admin.storage.from('exports').upload(path, zip, { contentType: 'application/zip' });
    if (upErr) throw upErr;
    const { data: signed, error: sErr } = await admin.storage.from('exports').createSignedUrl(path, 24 * 3600);
    if (sErr || !signed) throw sErr ?? new Error('sign failed');

    await audit(user.id, 'data_exported', { bytes: zip.byteLength });
    return { url: signed.signedUrl, message: 'Your export is ready. The link works for 24 hours.' };
  }),
);
