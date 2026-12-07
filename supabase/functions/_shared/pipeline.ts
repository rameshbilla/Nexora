import { SupabaseClient } from '@supabase/supabase-js';
import { aiAllowed, callStructured } from './ai/claude.ts';
import { BILL_PROMPT, BillSchema, CLASSIFY_PROMPT, ClassifySchema, toPaise, TRANSACTION_PROMPT, TransactionSchema } from './ai/tasks.ts';
import { HttpError } from './http.ts';
import { extractOtp, isOtpMessage, redactForAi } from './redact.ts';
import { nonTransactionReason } from './txn-filter.ts';

/**
 * Message processing shared by email-sync and the per-message functions.
 * Order: rules first (OTP, known spam), AI only when needed, results validated, then
 * saved as `confirmed` above the task's confidence threshold or `suggested` for review.
 */

export interface IncomingMessage {
  id: string;
  user_id: string;
  channel: 'email' | 'sms' | 'shared';
  sender: string;
  subject: string;
  received_at: string;
  category_source: 'rule' | 'ai' | 'user';
}

const FINANCIAL = new Set(['banking', 'transactions', 'income', 'expenses', 'refunds']);

/** Keyword fallback used when the user has AI turned off. */
export function ruleCategory(text: string): string {
  const t = text.toLowerCase();
  if (/(lottery|you have won|claim your (prize|reward)|congratulations.*winner)/.test(t)) return 'spam';
  // Requests / mandates / blocked amounts / dues are notices, never transactions or income.
  if (nonTransactionReason(text) && /\b(rs\.?|inr|₹)/.test(t)) return /\b(bill|amount due|due date|statement)\b/.test(t) ? 'bills' : 'banking';
  if (/\b(debited|credited|a\/c|account)\b.*\b(rs\.?|inr|₹)/.test(t)) return 'banking';
  if (/\b(upi|paid to|payment successful|received from)\b/.test(t)) return 'transactions';
  if (/\b(bill|amount due|due date)\b/.test(t)) return 'bills';
  if (/\b(policy|premium|insurance)\b/.test(t)) return 'insurance';
  if (/\b(emi|loan)\b/.test(t)) return 'loans';
  if (/\b(refund|reversal)\b/.test(t)) return 'refunds';
  if (/\b(order|shipped|delivered)\b/.test(t)) return 'shopping';
  if (/\b(renew|subscription)\b/.test(t)) return 'subscriptions';
  return 'uncategorized';
}

export async function processMessage(db: SupabaseClient, msg: IncomingMessage, fullText: string): Promise<{ category: string; created: string[] }> {
  const created: string[] = [];
  const text = `${msg.subject}\n${fullText}`;

  // 1. OTP: handled locally, stored 48h, never sent to AI.
  if (isOtpMessage(text)) {
    const code = extractOtp(text);
    await db.from('messages').update({ category: 'otp', category_source: 'rule', confidence: 1 }).eq('id', msg.id);
    if (code) {
      const received = new Date(msg.received_at);
      await db.from('otp_codes').insert({
        user_id: msg.user_id,
        message_id: msg.id,
        channel: msg.channel,
        sender: msg.sender,
        code,
        received_at: received.toISOString(),
        expires_at: new Date(received.getTime() + 48 * 3600_000).toISOString(),
      });
      created.push('otp');
    }
    return { category: 'otp', created };
  }

  // A category the user set by hand is never overwritten.
  if (msg.category_source === 'user') return { category: 'user', created };

  const redacted = redactForAi(`From: ${msg.sender}\nSubject: ${msg.subject}\n${fullText}`);
  const useAi = await aiAllowed(msg.user_id);

  // 2. Classify.
  let category = ruleCategory(text);
  if (useAi) {
    try {
      const { value } = await callStructured({ task: 'classify-message', userId: msg.user_id, system: CLASSIFY_PROMPT, input: redacted, schema: ClassifySchema, entity: { type: 'message', id: msg.id } });
      category = value.confidence >= 0.6 ? value.category : 'uncategorized';
      await db
        .from('messages')
        .update({ category, category_source: 'ai', confidence: value.confidence, is_important: value.importance === 'high' || category === 'important' })
        .eq('id', msg.id);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      await db.from('messages').update({ category, category_source: 'rule' }).eq('id', msg.id);
    }
  } else {
    await db.from('messages').update({ category, category_source: 'rule' }).eq('id', msg.id);
    return { category, created };
  }

  // 3. Extract structured records.
  try {
    // Mandate/IPO requests, blocked amounts, collect requests, future or failed payments are
    // never transactions: decided by rules before (and regardless of) the AI.
    if (FINANCIAL.has(category) && !nonTransactionReason(text)) {
      const id = await extractTransaction(db, msg, redacted);
      if (id) created.push(`transaction:${id}`);
    } else if (category === 'bills') {
      const id = await extractBill(db, msg, redacted);
      if (id) created.push(`bill:${id}`);
    }
  } catch (e) {
    if (!(e instanceof HttpError)) throw e; // quota / refusal: message stays categorised, nothing extracted
  }
  return { category, created };
}

export async function extractTransaction(db: SupabaseClient, msg: IncomingMessage, redacted: string): Promise<string | null> {
  const { value: v, config } = await callStructured({ task: 'extract-transaction', userId: msg.user_id, system: TRANSACTION_PROMPT, input: redacted, schema: TransactionSchema, entity: { type: 'message', id: msg.id } });
  if (!v.is_transaction || !v.direction || !v.amount_rupees) return null;
  if (nonTransactionReason(redacted)) return null;
  const amount = toPaise(v.amount_rupees)!;
  if (amount <= 0) return null;

  // Match by last 4 digits: a card's own number, or the bank account a debit card is linked to.
  let bankAccountId: string | null = null;
  if (v.account_last4 && /^[0-9A-Za-z]{4}$/.test(v.account_last4)) {
    const { data } = await db
      .from('bank_accounts')
      .select('id, account_type, last4, account_last4')
      .eq('user_id', msg.user_id)
      .or(`last4.eq.${v.account_last4},account_last4.eq.${v.account_last4}`)
      .is('deleted_at', null)
      .limit(5);
    const rows = (data ?? []) as Array<{ id: string; account_type: string; last4: string; account_last4: string | null }>;
    const isCard = /card/i.test(redacted);
    const hit =
      (isCard ? rows.find((r) => r.last4 === v.account_last4 && /card/.test(r.account_type)) : undefined) ??
      rows.find((r) => r.account_type === 'debit_card' && r.account_last4 === v.account_last4) ??
      rows.find((r) => r.last4 === v.account_last4);
    bankAccountId = hit?.id ?? null;
  }
  const txnAt = v.txn_date ? `${v.txn_date}T12:00:00+05:30` : msg.received_at;
  // One transaction per message: two same-amount alerts on one day are two transactions. The SMS
  // copy of the same alert is set aside by the app (duplicateCopies).
  const dedupe = `msg:${msg.id}`;
  const status = v.confidence >= config.auto_accept_threshold && v.txn_date && v.account_last4 ? 'confirmed' : 'suggested';

  const { data, error } = await db
    .from('transactions')
    .upsert(
      {
        user_id: msg.user_id,
        bank_account_id: bankAccountId,
        direction: v.direction,
        amount,
        txn_at: txnAt,
        channel: v.channel ?? 'other',
        counterparty: (v.counterparty ?? (v.direction === 'credit' ? 'Credit' : 'Debit')).slice(0, 120),
        description: v.bank ? `${v.bank} alert` : 'Bank alert',
        reference: null,
        category_id: null,
        is_self_transfer: v.is_self_transfer,
        source: msg.channel === 'email' ? 'email' : 'sms',
        source_message_id: msg.id,
        status,
        dedupe_key: dedupe,
      },
      { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true },
    )
    .select('id');
  if (error) throw error;
  return data?.[0]?.id ?? null;
}

export async function extractBill(db: SupabaseClient, msg: IncomingMessage, redacted: string): Promise<string | null> {
  const { value: v, config } = await callStructured({ task: 'extract-bill', userId: msg.user_id, system: BILL_PROMPT, input: redacted, schema: BillSchema, entity: { type: 'message', id: msg.id } });
  if (!v.is_bill || v.already_paid || !v.provider || !v.due_date || v.amount_due_rupees === null) return null;

  // Same provider + due date already tracked → skip (duplicate reminder emails).
  const { data: existing } = await db.from('bills').select('id').eq('user_id', msg.user_id).eq('provider', v.provider).eq('due_date', v.due_date).is('deleted_at', null).limit(1);
  if (existing?.length) return null;

  const { data, error } = await db
    .from('bills')
    .insert({
      user_id: msg.user_id,
      provider: v.provider,
      bill_type: v.bill_type ?? 'other',
      consumer_ref_last4: v.consumer_ref_last4,
      expected_amount: toPaise(v.amount_due_rupees)!,
      due_date: v.due_date,
      recurrence: 'monthly',
      autopay: false,
      status: v.confidence >= config.auto_accept_threshold ? 'confirmed' : 'suggested',
      source_message_id: msg.id,
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id as string;
}
