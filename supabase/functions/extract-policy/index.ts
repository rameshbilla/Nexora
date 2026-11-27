import { z } from 'zod';
import { callStructured } from '../_shared/ai/claude.ts';
import { POLICY_PROMPT, PolicySchema, toPaise } from '../_shared/ai/tasks.ts';
import { attachmentFor, loadDocument } from '../_shared/documents.ts';
import { adminClient, handler } from '../_shared/http.ts';

/**
 * Reads an uploaded policy document and returns a DRAFT for the user to review.
 * Nothing is saved to insurance_policies here: the app saves only after the user confirms.
 */
Deno.serve(
  handler({ name: 'extract-policy', schema: z.object({ document_id: z.uuid() }), perMinute: 5 }, async ({ db, body, user }) => {
    const doc = await loadDocument(db, body.document_id, user.id);
    try {
      const { value: v } = await callStructured({
        task: 'extract-policy',
        userId: user.id,
        system: POLICY_PROMPT,
        input: 'Extract the policy details from the attached document.',
        attachments: [attachmentFor(doc)],
        schema: PolicySchema,
        entity: { type: 'document', id: doc.id },
      });
      await adminClient().from('documents').update({ extraction_status: 'done', doc_type: 'policy' }).eq('id', doc.id).eq('user_id', user.id);
      if (!v.is_policy || !v.insurer) return { status: 'failed', draft: null, confidence: v.confidence };
      return {
        status: 'needs_review',
        confidence: v.confidence,
        draft: {
          insurer: v.insurer,
          policy_type: v.policy_type ?? 'general',
          plan_name: v.plan_name ?? `${v.insurer} policy`,
          policy_no_last4: v.policy_no_last4,
          sum_insured: toPaise(v.sum_insured_rupees) ?? 0,
          premium: toPaise(v.premium_rupees) ?? 0,
          premium_frequency: v.premium_frequency ?? 'yearly',
          renewal_date: v.renewal_date ?? v.expiry_date,
          nominee_name: v.nominee_name,
        },
      };
    } catch (e) {
      await adminClient().from('documents').update({ extraction_status: 'failed' }).eq('id', doc.id).eq('user_id', user.id);
      throw e;
    }
  }),
);
