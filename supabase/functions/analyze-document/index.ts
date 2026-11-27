import { z } from 'zod';
import { loadDocument } from '../_shared/documents.ts';
import { adminClient, handler } from '../_shared/http.ts';

/**
 * Validates an uploaded file by its real bytes (magic number), not its declared type,
 * and records the detected type. Policy documents are then read by extract-policy.
 * Files that fail validation are deleted from storage.
 */
Deno.serve(
  handler({ name: 'analyze-document', schema: z.object({ document_id: z.uuid() }), perMinute: 10 }, async ({ db, body, user }) => {
    try {
      const doc = await loadDocument(db, body.document_id, user.id);
      await adminClient().from('documents').update({ mime_type: doc.mime }).eq('id', doc.id).eq('user_id', user.id);
      return { status: 'valid', mime_type: doc.mime, next: doc.bucket === 'policy-documents' ? 'extract-policy' : null };
    } catch (e) {
      const { data } = await db.from('documents').select('bucket, storage_path').eq('id', body.document_id).maybeSingle();
      if (data?.storage_path?.startsWith(`${user.id}/`)) {
        await adminClient().storage.from(data.bucket).remove([data.storage_path]);
        await db.from('documents').update({ deleted_at: new Date().toISOString() }).eq('id', body.document_id);
      }
      throw e;
    }
  }),
);
