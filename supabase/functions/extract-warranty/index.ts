import { z } from 'zod';
import { callStructured } from '../_shared/ai/claude.ts';
import { toPaise, WARRANTY_PROMPT, WarrantySchema } from '../_shared/ai/tasks.ts';
import { attachmentFor, loadDocument } from '../_shared/documents.ts';
import { adminClient, HttpError, handler } from '../_shared/http.ts';

/**
 * "Scan invoice": reads an uploaded invoice / warranty card and returns a DRAFT of the product
 * and warranty details. Nothing is saved to warranty_products here: the app fills the form and
 * the user checks every field before saving. Fields not printed on the document come back null.
 * Needs the user's AI consent (checked in callStructured).
 */
Deno.serve(
  handler({ name: 'extract-warranty', schema: z.object({ document_id: z.uuid() }), perMinute: 5 }, async ({ db, body, user }) => {
    const doc = await loadDocument(db, body.document_id, user.id);
    if (doc.bucket !== 'warranty-documents') throw new HttpError(400, 'bad_bucket', 'Upload the invoice from the Warranties screen.');
    try {
      const { value: v } = await callStructured({
        task: 'extract-warranty',
        userId: user.id,
        system: WARRANTY_PROMPT,
        input: 'Extract the product and warranty details from the attached document.',
        attachments: [attachmentFor(doc)],
        schema: WarrantySchema,
        entity: { type: 'document', id: doc.id },
      });
      await adminClient().from('documents').update({ extraction_status: 'done', mime_type: doc.mime }).eq('id', doc.id).eq('user_id', user.id);
      if (!v.is_purchase_document) return { status: 'failed', draft: null, confidence: v.confidence };
      return {
        status: 'needs_review',
        confidence: v.confidence,
        draft: {
          name: v.product_name,
          brand: v.brand,
          model_number: v.model_number,
          serial_number: v.serial_number,
          category: v.category,
          purchase_date: v.purchase_date,
          purchase_price: toPaise(v.purchase_price_rupees),
          seller_name: v.seller_name,
          invoice_number: v.invoice_number,
          warranty_provider: v.warranty_provider,
          warranty_type: v.warranty_type,
          warranty_start: v.warranty_start,
          warranty_expiry: v.warranty_end,
          warranty_months: v.warranty_months,
        },
      };
    } catch (e) {
      await adminClient().from('documents').update({ extraction_status: 'failed' }).eq('id', doc.id).eq('user_id', user.id);
      throw e;
    }
  }),
);
