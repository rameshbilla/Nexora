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

export type StorageBucket = 'policy-documents' | 'bills-and-receipts' | 'bank-statements' | 'personal-documents' | 'profile-images' | 'trip-receipts' | 'warranty-documents' | 'note-attachments';

/** Options for `select`, used by features whose tables are shared between users (Trips). */
export interface SelectOptions {
  /** PostgREST select string, e.g. `*, payers:trip_expense_payers(*)`. Default `*`. */
  columns?: string;
  eq?: Record<string, FilterValue>;
  orderBy?: string;
  ascending?: boolean;
  limit?: number;
  /** Exclude rows with deleted_at set (only for tables that have the column). */
  excludeDeleted?: boolean;
  /** Cache the result under this key so the screen still opens offline. */
  cacheKey?: string;
}

export interface RpcOptions {
  /**
   * 'queue': when offline, store the call and replay it when the network returns (the
   * function must be idempotent). The call then resolves to `{ queued: true }`.
   */
  offline?: 'queue' | 'fail';
}

export interface QueuedResult {
  queued: true;
}

export function isQueued(v: unknown): v is QueuedResult {
  return typeof v === 'object' && v !== null && (v as QueuedResult).queued === true;
}

/** A queued offline write the server later refused (e.g. someone else changed the same expense). */
export interface SyncIssue {
  fn: string;
  message: string;
  at: string;
}

/**
 * The only way features reach data. Two implementations exist:
 *  - SupabaseGateway (staging/production): Postgres + RLS, with an encrypted local cache.
 *  - MockGateway (development only): in-memory synthetic data.
 * Components never use this directly; feature services do.
 */
export abstract class DataGateway {
  abstract list<K extends TableName>(table: K, opts?: ListOptions): Promise<Row<K>[]>;
  /** Rows saved on this phone by the last successful `list` (shown instantly while the server answers). */
  cachedList<K extends TableName>(_table: K, _opts?: ListOptions): Promise<Row<K>[]> {
    return Promise.resolve([]);
  }
  abstract get<K extends TableName>(table: K, id: string): Promise<Row<K> | null>;
  abstract insert<K extends TableName>(table: K, row: NewRow<K>): Promise<Row<K>>;
  abstract insertMany<K extends TableName>(table: K, rows: NewRow<K>[], ignoreDuplicatesOn?: string): Promise<Row<K>[]>;
  abstract update<K extends TableName>(table: K, id: string, patch: Partial<NewRow<K>>): Promise<Row<K>>;
  /** Soft delete (sets deleted_at). */
  abstract remove<K extends TableName>(table: K, id: string): Promise<void>;
  /** Calls an authenticated Supabase Edge Function. */
  abstract invoke<T>(fn: string, body: unknown): Promise<T>;
  abstract upload(bucket: StorageBucket, path: string, file: Blob, contentType: string): Promise<void>;
  /** Short-lived (60 s) signed URL for a private file. `download` makes the browser save it under that name. */
  abstract signedUrl(bucket: StorageBucket, path: string, download?: string): Promise<string>;
  /** Deletes a private file (owner only, enforced by the storage policy). */
  abstract removeFile(bucket: StorageBucket, path: string): Promise<void>;
  /** Emits whenever rows in `table` change on the server (Supabase Realtime). */
  abstract changes(table: TableName): Observable<void>;

  // Loosely-typed access for shared (non-owner) tables such as trips. RLS still applies.
  abstract select<T>(table: string, opts?: SelectOptions): Promise<T[]>;
  abstract insertRow<T>(table: string, row: Record<string, unknown>): Promise<T>;
  abstract updateRow<T>(table: string, id: string, patch: Record<string, unknown>): Promise<T>;
  abstract deleteRow(table: string, id: string): Promise<void>;
  /** Calls a Postgres function (RPC) as the signed-in user. */
  abstract rpc<T>(fn: string, args?: Record<string, unknown>, opts?: RpcOptions): Promise<T | QueuedResult>;
  /** Emits whenever rows in any of `tables` change on the server, optionally filtered (e.g. `trip_id=eq.<id>`). */
  abstract watch(tables: string[], filter?: string): Observable<void>;
  /** Offline writes the server refused when they were replayed. */
  abstract syncIssues(): SyncIssue[];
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
