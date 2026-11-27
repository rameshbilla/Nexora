import { Observable } from 'rxjs';
import { NewRow, Row, TableName } from '../../shared/models/domain';

export type FilterValue = string | number | boolean | null;

export interface ListOptions {
  orderBy?: string;
  ascending?: boolean;
  limit?: number;
  /** Equality filters, e.g. `{ status: 'confirmed' }`. */
  eq?: Record<string, FilterValue>;
  /** Include soft-deleted rows. Default false. */
  includeDeleted?: boolean;
}

export type StorageBucket = 'policy-documents' | 'bills-and-receipts' | 'bank-statements' | 'personal-documents' | 'profile-images';

/**
 * The only way features reach data. Two implementations exist:
 *  - SupabaseGateway (staging/production): Postgres + RLS, with an encrypted local cache.
 *  - MockGateway (development only): in-memory synthetic data.
 * Components never use this directly; feature services do.
 */
export abstract class DataGateway {
  abstract list<K extends TableName>(table: K, opts?: ListOptions): Promise<Row<K>[]>;
  abstract get<K extends TableName>(table: K, id: string): Promise<Row<K> | null>;
  abstract insert<K extends TableName>(table: K, row: NewRow<K>): Promise<Row<K>>;
  abstract insertMany<K extends TableName>(table: K, rows: NewRow<K>[], ignoreDuplicatesOn?: string): Promise<Row<K>[]>;
  abstract update<K extends TableName>(table: K, id: string, patch: Partial<NewRow<K>>): Promise<Row<K>>;
  /** Soft delete (sets deleted_at). */
  abstract remove<K extends TableName>(table: K, id: string): Promise<void>;
  /** Calls an authenticated Supabase Edge Function. */
  abstract invoke<T>(fn: string, body: unknown): Promise<T>;
  abstract upload(bucket: StorageBucket, path: string, file: Blob, contentType: string): Promise<void>;
  /** Short-lived (60 s) signed URL for a private file. */
  abstract signedUrl(bucket: StorageBucket, path: string): Promise<string>;
  /** Emits whenever rows in `table` change on the server (Supabase Realtime). */
  abstract changes(table: TableName): Observable<void>;
}

/** Error shape surfaced to the UI. `message` is safe to show to the user. */
export class DataError extends Error {
  constructor(
    message: string,
    readonly code: 'offline' | 'unauthorized' | 'not_found' | 'conflict' | 'validation' | 'rate_limited' | 'server',
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'DataError';
  }
}
