import { inject, Injectable } from '@angular/core';
import { FunctionsHttpError, PostgrestError } from '@supabase/supabase-js';
import { Observable } from 'rxjs';
import { NewRow, Row, TableName } from '../../shared/models/domain';
import { LocalDbService } from '../db/local-db.service';
import { SUPABASE } from '../supabase/supabase.client';
import { DataError, DataGateway, ListOptions, QueuedResult, RpcOptions, SelectOptions, StorageBucket, SyncIssue } from './data-gateway';

function toDataError(err: PostgrestError | Error | unknown, fallback = 'Something went wrong. Please try again.'): DataError {
  if (err instanceof DataError) return err;
  const e = err as Partial<PostgrestError> & { status?: number; message?: string };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return new DataError('You are offline. Changes will sync when you reconnect.', 'offline', err);
  // Trip functions raise PT4xx codes with messages written for users.
  if (e.code === 'PT403') return new DataError(e.message ?? 'You cannot do this.', 'unauthorized', err);
  if (e.code === 'PT404') return new DataError(e.message ?? 'That item no longer exists.', 'not_found', err);
  if (e.code === 'PT409') return new DataError(e.message ?? 'Someone else changed this. Reload and try again.', 'conflict', err);
  if (e.code === 'PT422') return new DataError(e.message ?? 'Some details are not valid.', 'validation', err);
  if (e.code === '23505') return new DataError('This item already exists.', 'conflict', err);
  if (e.code === '42501') return new DataError('The server refused this change (permission denied, error 42501). Please contact support.', 'unauthorized', err);
  if (e.code === 'PGRST301' || e.status === 401) return new DataError('Your session expired. Please sign in again.', 'unauthorized', err);
  if (e.code === 'PGRST116') return new DataError('That item no longer exists.', 'not_found', err);
  if (e.code === '23514' || e.code === '22P02') return new DataError('Some details are not valid. Check the form and try again.', 'validation', err);
  return new DataError(fallback, 'server', err);
}

function isNetworkFailure(err: unknown): boolean {
  return (typeof navigator !== 'undefined' && !navigator.onLine) || (err instanceof TypeError && /fetch|network/i.test(err.message));
}

/**
 * Production gateway. Every query runs with the signed-in user's JWT, so Postgres RLS
 * decides what is visible; the client never filters by user_id for security.
 * Reads fall back to the encrypted local cache when offline; writes made offline are
 * queued in the outbox and replayed by SyncService.
 */
@Injectable()
export class SupabaseGateway extends DataGateway {
  private readonly sb = inject(SUPABASE);
  private readonly local = inject(LocalDbService);

  async list<K extends TableName>(table: K, opts: ListOptions = {}): Promise<Row<K>[]> {
    try {
      let q = this.sb.from(table).select('*');
      if (!opts.includeDeleted && table !== 'transaction_categories') q = q.is('deleted_at', null);
      for (const [col, val] of Object.entries(opts.eq ?? {})) q = val === null ? q.is(col, null) : q.eq(col, val);
      if (opts.orderBy) q = q.order(opts.orderBy, { ascending: opts.ascending ?? false });
      if (opts.limit) q = q.limit(opts.limit);
      const { data, error } = await q;
      if (error) throw error;
      const rows = (data ?? []) as Row<K>[];
      if (!opts.eq && !opts.limit) await this.local.cacheRows(table, rows as Array<{ id: string; updated_at?: string }>);
      return rows;
    } catch (err) {
      if (isNetworkFailure(err)) return this.local.cachedRows<Row<K>>(table);
      throw toDataError(err, 'Could not load your data.');
    }
  }

  override async cachedList<K extends TableName>(table: K, opts: ListOptions = {}): Promise<Row<K>[]> {
    if (opts.eq || opts.limit) return [];
    const rows = await this.local.cachedRows<Row<K>>(table).catch(() => [] as Row<K>[]);
    const col = opts.orderBy;
    if (col) {
      const dir = opts.ascending ? 1 : -1;
      rows.sort((a, b) => String((a as unknown as Record<string, unknown>)[col] ?? '').localeCompare(String((b as unknown as Record<string, unknown>)[col] ?? '')) * dir);
    }
    return rows;
  }

  async get<K extends TableName>(table: K, id: string): Promise<Row<K> | null> {
    const { data, error } = await this.sb.from(table).select('*').eq('id', id).maybeSingle();
    if (error) throw toDataError(error);
    return (data as Row<K> | null) ?? null;
  }

  async insert<K extends TableName>(table: K, row: NewRow<K>): Promise<Row<K>> {
    try {
      const { data, error } = await this.sb.from(table).insert(row as never).select('*').single();
      if (error) throw error;
      return data as Row<K>;
    } catch (err) {
      if (isNetworkFailure(err)) {
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        const optimistic = { ...row, id, created_at: now, updated_at: now, deleted_at: null } as unknown as Row<K>;
        await this.local.enqueue('insert', table, id, { ...row, id });
        return optimistic;
      }
      throw toDataError(err, 'Could not save. Please try again.');
    }
  }

  async insertMany<K extends TableName>(table: K, rows: NewRow<K>[], ignoreDuplicatesOn?: string): Promise<Row<K>[]> {
    if (!rows.length) return [];
    const query = ignoreDuplicatesOn
      ? this.sb.from(table).upsert(rows as never[], { onConflict: ignoreDuplicatesOn, ignoreDuplicates: true })
      : this.sb.from(table).insert(rows as never[]);
    const { data, error } = await query.select('*');
    if (error) throw toDataError(error, 'Could not save. Please try again.');
    return (data ?? []) as Row<K>[];
  }

  async update<K extends TableName>(table: K, id: string, patch: Partial<NewRow<K>>): Promise<Row<K>> {
    try {
      const { data, error } = await this.sb.from(table).update(patch as never).eq('id', id).select('*').single();
      if (error) throw error;
      return data as Row<K>;
    } catch (err) {
      if (isNetworkFailure(err)) {
        await this.local.enqueue('update', table, id, patch);
        const cached = (await this.local.cachedRows<Row<K> & { id: string }>(table)).find((r) => r.id === id);
        return { ...(cached as object), ...patch } as Row<K>;
      }
      throw toDataError(err, 'Could not update. Please try again.');
    }
  }

  async remove<K extends TableName>(table: K, id: string): Promise<void> {
    try {
      const { error } = await this.sb.from(table).update({ deleted_at: new Date().toISOString() } as never).eq('id', id);
      if (error) throw error;
    } catch (err) {
      if (isNetworkFailure(err)) {
        await this.local.enqueue('delete', table, id, {});
        return;
      }
      throw toDataError(err, 'Could not delete. Please try again.');
    }
  }

  async invoke<T>(fn: string, body: unknown): Promise<T> {
    const { data, error } = await this.sb.functions.invoke<T>(fn, { body: body as Record<string, unknown> });
    if (error) {
      if (error instanceof FunctionsHttpError) {
        const status = error.context.status as number;
        let message = 'The request failed. Please try again.';
        let fromFunction = false;
        try {
          const parsed = (await error.context.json()) as { error?: { message?: string } };
          fromFunction = !!parsed.error?.message;
          message = parsed.error?.message ?? message;
        } catch {
          /* non-JSON body */
        }
        if (status === 404) throw new DataError('This feature is not set up on the server yet. Please try again later.', 'server', error);
        if (status === 429) throw new DataError(message, 'rate_limited', error);
        // Our functions send a specific message (e.g. the admin console's "Wrong username or password").
        if (status === 401) throw new DataError(fromFunction ? message : 'Your session expired. Please sign in again.', 'unauthorized', error);
        if (status === 400) throw new DataError(message, 'validation', error);
        throw new DataError(message, 'server', error);
      }
      throw toDataError(error);
    }
    return data as T;
  }

  async upload(bucket: StorageBucket, path: string, file: Blob, contentType: string): Promise<void> {
    const { error } = await this.sb.storage.from(bucket).upload(path, file, { contentType, upsert: false });
    if (error) throw new DataError('Upload failed. Check the file type and size, then try again.', 'server', error);
  }

  async signedUrl(bucket: StorageBucket, path: string, download?: string): Promise<string> {
    const { data, error } = await this.sb.storage.from(bucket).createSignedUrl(path, 60, download ? { download } : undefined);
    if (error || !data) throw new DataError('Could not open the file.', 'server', error);
    return data.signedUrl;
  }

  async removeFile(bucket: StorageBucket, path: string): Promise<void> {
    const { error } = await this.sb.storage.from(bucket).remove([path]);
    if (error) throw new DataError('Could not delete the file.', 'server', error);
  }

  changes(table: TableName): Observable<void> {
    return new Observable<void>((sub) => {
      const channel = this.sb
        .channel(`rt:${table}:${crypto.randomUUID()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table }, () => sub.next())
        .subscribe();
      return () => {
        void this.sb.removeChannel(channel);
      };
    });
  }

  async select<T>(table: string, opts: SelectOptions = {}): Promise<T[]> {
    try {
      let q = this.sb.from(table).select(opts.columns ?? '*');
      if (opts.excludeDeleted) q = q.is('deleted_at', null);
      for (const [col, val] of Object.entries(opts.eq ?? {})) q = val === null ? q.is(col, null) : q.eq(col, val);
      if (opts.orderBy) q = q.order(opts.orderBy, { ascending: opts.ascending ?? false });
      if (opts.limit) q = q.limit(opts.limit);
      const { data, error } = await q;
      if (error) throw error;
      const rows = (data ?? []) as unknown as T[];
      if (opts.cacheKey) await this.local.cacheRows(opts.cacheKey, rows as unknown as Array<{ id: string }>).catch(() => undefined);
      return rows;
    } catch (err) {
      if (isNetworkFailure(err) && opts.cacheKey) return this.local.cachedRows<T>(opts.cacheKey);
      throw toDataError(err, 'Could not load this.');
    }
  }

  async insertRow<T>(table: string, row: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.from(table).insert(row as never).select('*').single();
    if (error) throw toDataError(error, 'Could not save. Please try again.');
    return data as T;
  }

  async updateRow<T>(table: string, id: string, patch: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.from(table).update(patch as never).eq('id', id).select('*').single();
    if (error) throw toDataError(error, 'Could not update. Please try again.');
    return data as T;
  }

  async deleteRow(table: string, id: string): Promise<void> {
    const { error } = await this.sb.from(table).delete().eq('id', id);
    if (error) throw toDataError(error, 'Could not delete. Please try again.');
  }

  async rpc<T>(fn: string, args: Record<string, unknown> = {}, opts: RpcOptions = {}): Promise<T | QueuedResult> {
    try {
      const { data, error } = await this.sb.rpc(fn, args);
      if (error) throw error;
      return data as T;
    } catch (err) {
      if (isNetworkFailure(err) && opts.offline === 'queue') {
        await this.local.enqueue('rpc', fn, null, args);
        return { queued: true };
      }
      throw toDataError(err, 'Could not save. Please try again.');
    }
  }

  watch(tables: string[], filter?: string): Observable<void> {
    return new Observable<void>((sub) => {
      let channel = this.sb.channel(`rt:${tables.join(',')}:${crypto.randomUUID()}`);
      for (const table of tables) channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) }, () => sub.next());
      channel.subscribe();
      return () => {
        void this.sb.removeChannel(channel);
      };
    });
  }

  private readonly issues: SyncIssue[] = [];

  syncIssues(): SyncIssue[] {
    return [...this.issues];
  }

  /** Replays queued offline writes in order. Called by SyncService. */
  async flushOutbox(): Promise<number> {
    let flushed = 0;
    for (const entry of await this.local.pendingOutbox()) {
      const payload = JSON.parse(entry.payload) as Record<string, unknown>;
      try {
        if (entry.op === 'rpc') {
          // Trip functions are idempotent: a replay of an already-applied call returns the stored result.
          const { error } = await this.sb.rpc(entry.table_name, payload);
          if (error) {
            if (/^PT4\d\d$/.test(error.code ?? '')) {
              // Refused for a business reason (conflict, removed, archived): keep it visible, do not retry.
              this.issues.push({ fn: entry.table_name, message: error.message, at: new Date().toISOString() });
              await this.local.ackOutbox(entry.seq);
              continue;
            }
            throw error;
          }
        } else if (entry.op === 'insert') {
          const { error } = await this.sb.from(entry.table_name).upsert(payload as never, { onConflict: 'id', ignoreDuplicates: true });
          if (error) throw error;
        } else if (entry.op === 'update') {
          const { error } = await this.sb.from(entry.table_name).update(payload as never).eq('id', entry.row_id as string);
          if (error) throw error;
        } else {
          const { error } = await this.sb
            .from(entry.table_name)
            .update({ deleted_at: new Date().toISOString() } as never)
            .eq('id', entry.row_id as string);
          if (error) throw error;
        }
        await this.local.ackOutbox(entry.seq);
        flushed++;
      } catch (err) {
        if (isNetworkFailure(err)) break;
        await this.local.bumpAttempt(entry.seq);
        // A row that keeps failing validation is dropped after 5 attempts so it cannot block the queue.
        if (entry.attempts >= 4) await this.local.ackOutbox(entry.seq);
      }
    }
    return flushed;
  }
}
