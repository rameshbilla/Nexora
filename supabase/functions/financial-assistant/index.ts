import { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { callStructured } from '../_shared/ai/claude.ts';
import { ASSISTANT_ANSWER_PROMPT, ASSISTANT_PLAN_PROMPT, AssistantAnswerSchema, AssistantPlanSchema } from '../_shared/ai/tasks.ts';
import { handler, HttpError } from '../_shared/http.ts';
import { redactForAi } from '../_shared/redact.ts';
import { dueText, inr, Item, mentionsUnknownNumbers, periodRange, Reply } from './answer.ts';

/**
 * AI Financial Assistant.
 *   1. Claude maps the question to one of a fixed set of read-only SQL tools (no free-form SQL).
 *   2. The tool runs with the user's JWT, so RLS limits it to their data; totals come from SQL.
 *   3. Claude writes a short intro from those results; any number not in them is rejected.
 * There are no write or payment tools.
 */

type Plan = z.infer<typeof AssistantPlanSchema>;

async function rpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T[]> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return (data ?? []) as T[];
}

async function runTool(db: SupabaseClient, plan: Plan): Promise<Omit<Reply, 'answer' | 'suggestions'> & { fallback: string }> {
  const range = periodRange(plan.period);
  switch (plan.intent) {
    case 'pending_bills':
    case 'reserve_needed': {
      const rows = await rpc<{ provider: string; amount_due: number; days_to_due: number }>(db, 'fn_pending_bills', { p_days: 31 });
      const emis = plan.intent === 'reserve_needed' ? await rpc<{ lender: string; emi_amount: number; next_due: string }>(db, 'fn_next_emis') : [];
      const items: Item[] = [
        ...rows.map((r) => ({ label: r.provider, amount: Number(r.amount_due), detail: dueText(r.days_to_due) })),
        ...emis.map((e) => ({ label: `${e.lender} EMI`, amount: Number(e.emi_amount), detail: `Due ${e.next_due}` })),
      ];
      const total = items.reduce((s, i) => s + (i.amount ?? 0), 0);
      return {
        items,
        total: items.length ? total : null,
        totalLabel: plan.intent === 'reserve_needed' ? 'Keep aside' : 'Total',
        fallback: items.length ? (plan.intent === 'reserve_needed' ? 'Here is what is due in the next month:' : 'Here are your pending bills:') : 'You have no pending bills in the next month.',
      };
    }
    case 'spend_summary':
    case 'income':
    case 'savings': {
      const [s] = await rpc<{ income: number; expenses: number; cash_expenses: number; savings: number }>(db, 'fn_spend_summary', { p_from: range.from, p_to: range.to });
      const spent = Number(s?.expenses ?? 0) + Number(s?.cash_expenses ?? 0);
      const items: Item[] = [
        { label: 'Income', amount: Number(s?.income ?? 0), detail: `Received ${range.label}` },
        { label: 'Expenses', amount: spent, detail: 'Excludes transfers between your own accounts' },
      ];
      return { items, total: Number(s?.savings ?? 0), totalLabel: 'Savings', fallback: `Here's your summary for ${range.label}:` };
    }
    case 'next_emi': {
      const rows = await rpc<{ lender: string; loan_type: string; emi_amount: number; next_due: string }>(db, 'fn_next_emis');
      return {
        items: rows.map((r) => ({ label: `${r.lender} · ${r.loan_type} loan`, amount: Number(r.emi_amount), detail: `Due ${r.next_due}` })),
        total: rows.length ? rows.reduce((s, r) => s + Number(r.emi_amount), 0) : null,
        totalLabel: 'Monthly EMIs',
        fallback: rows.length ? 'Your upcoming EMIs:' : 'You have no active loans.',
      };
    }
    case 'subscriptions': {
      const [t] = await rpc<{ active_count: number; monthly: number; yearly: number }>(db, 'fn_subscription_totals');
      return {
        items: [{ label: 'Per year', amount: Number(t?.yearly ?? 0), detail: `${t?.active_count ?? 0} active subscriptions` }],
        total: Number(t?.monthly ?? 0),
        totalLabel: 'Per month',
        fallback: 'Your subscription spending:',
      };
    }
    case 'expiring_policies': {
      const rows = await rpc<{ plan_name: string; insurer: string; premium: number; renewal_date: string }>(db, 'fn_expiring_policies', { p_days: 90 });
      return {
        items: rows.map((r) => ({ label: `${r.plan_name} · ${r.insurer}`, amount: Number(r.premium), detail: `Renews ${r.renewal_date}` })),
        total: null,
        totalLabel: null,
        fallback: rows.length ? 'These policies renew in the next 90 days:' : 'No policy renews in the next 90 days.',
      };
    }
    case 'bank_wise': {
      const rows = await rpc<{ bank: string; last4: string | null; income: number; expenses: number }>(db, 'fn_bank_wise', { p_from: range.from, p_to: range.to });
      return {
        items: rows.map((r) => ({ label: r.last4 ? `${r.bank} ••${r.last4}` : r.bank, amount: Number(r.expenses), detail: `Income ${inr(Number(r.income))}` })),
        total: rows.reduce((s, r) => s + Number(r.expenses), 0),
        totalLabel: 'Total spent',
        fallback: `Spending by account for ${range.label}:`,
      };
    }
    case 'bill_history': {
      const rows = await rpc<{ month: string; provider: string; amount: number }>(db, 'fn_bill_history', { p_bill_type: plan.bill_type ?? 'electricity', p_months: 6 });
      return {
        items: rows.map((r) => ({ label: r.month.slice(0, 7), amount: Number(r.amount), detail: r.provider })),
        total: rows.length ? rows.reduce((s, r) => s + Number(r.amount), 0) : null,
        totalLabel: '6-month total',
        fallback: rows.length ? 'Your bill payments over the last 6 months:' : 'No payments recorded for that bill yet.',
      };
    }
    case 'refunds': {
      const rows = await rpc<{ counterparty: string; amount: number; txn_at: string }>(db, 'fn_find_refunds', { p_days: 60 });
      return {
        items: rows.map((r) => ({ label: r.counterparty, amount: Number(r.amount), detail: r.txn_at.slice(0, 10) })),
        total: null,
        totalLabel: null,
        fallback: rows.length ? 'Refunds received in the last 60 days:' : 'I could not find a refund in the last 60 days.',
      };
    }
    default:
      return {
        items: [],
        total: null,
        totalLabel: null,
        fallback: 'I can answer questions about your bills, EMIs, spending, income, savings, subscriptions, policies and refunds. I cannot make payments or give investment advice.',
      };
  }
}

Deno.serve(
  handler(
    { name: 'financial-assistant', schema: z.object({ question: z.string().trim().min(2).max(500), thread_id: z.uuid().optional() }), perMinute: 10 },
    async ({ db, body, user }) => {
      const question = redactForAi(body.question, 500);
      const { value: plan } = await callStructured({ task: 'financial-assistant', userId: user.id, system: ASSISTANT_PLAN_PROMPT, input: question, schema: AssistantPlanSchema });
      const result = await runTool(db, plan);

      let answer = result.fallback;
      let suggestions = ['Pending bills', 'Next EMI?', 'My savings'];
      if (plan.intent !== 'unsupported' && result.items.length) {
        try {
          const { value } = await callStructured({
            task: 'financial-assistant',
            userId: user.id,
            system: ASSISTANT_ANSWER_PROMPT,
            input: JSON.stringify({ question, results: { items: result.items, total: result.total, total_label: result.totalLabel } }),
            schema: AssistantAnswerSchema,
          });
          if (!mentionsUnknownNumbers(value.answer, result)) answer = value.answer;
          if (value.suggestions.length) suggestions = value.suggestions;
        } catch (e) {
          if (!(e instanceof HttpError)) throw e; // keep the deterministic fallback text
        }
      }

      const reply: Reply = { answer, items: result.items, total: result.total, totalLabel: result.totalLabel, suggestions };
      return reply;
    },
  ),
);
