import { encodeBase64 } from '@std/encoding/base64';
import { adminClient, HttpError } from './http.ts';

const MAGIC: Array<[string, number[]]> = [
  ['application/pdf', [0x25, 0x50, 0x44, 0x46]], // %PDF
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
];

/** Detects the real file type from its first bytes; the client-declared type is not trusted. */
export function sniffMime(bytes: Uint8Array): string | null {
  for (const [mime, sig] of MAGIC) if (sig.every((b, i) => bytes[i] === b)) return mime;
  // WEBP: "RIFF" <size> "WEBP"
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export interface LoadedDocument {
  id: string;
  user_id: string;
  bucket: string;
  storage_path: string;
  mime: string;
  bytes: Uint8Array;
}

/**
 * Loads a document row through the caller's RLS-scoped client, then downloads the file
 * with the service role only after confirming the path belongs to that user.
 */
// deno-lint-ignore no-explicit-any
export async function loadDocument(db: any, documentId: string, userId: string): Promise<LoadedDocument> {
  const { data: doc } = await db.from('documents').select('id, user_id, bucket, storage_path, size_bytes').eq('id', documentId).maybeSingle();
  if (!doc || doc.user_id !== userId || !doc.storage_path.startsWith(`${userId}/`)) throw new HttpError(404, 'not_found', 'Document not found.');
  if (doc.size_bytes > 15 * 1024 * 1024) throw new HttpError(413, 'too_large', 'Documents must be 15 MB or smaller to read automatically.');
  const { data: blob, error } = await adminClient().storage.from(doc.bucket).download(doc.storage_path);
  if (error || !blob) throw new HttpError(404, 'not_found', 'File not found.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = sniffMime(bytes);
  if (!mime) {
    await adminClient().from('documents').update({ extraction_status: 'failed' }).eq('id', doc.id);
    throw new HttpError(415, 'bad_type', 'This file is not a valid PDF, JPEG, PNG or WEBP.');
  }
  return { id: doc.id, user_id: doc.user_id, bucket: doc.bucket, storage_path: doc.storage_path, mime, bytes };
}

/** Claude content block for a PDF or image. */
export function attachmentFor(doc: LoadedDocument): Record<string, unknown> {
  const data = encodeBase64(doc.bytes);
  return doc.mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'image', source: { type: 'base64', media_type: doc.mime, data } };
}
