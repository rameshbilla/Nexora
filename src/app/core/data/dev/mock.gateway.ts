/**
 * DEVELOPMENT-ONLY gateway. Provided only when environment.useMockData is true.
 * Keeps synthetic data in memory and imitates the Edge Functions locally so every
 * screen can be built and tested without a Supabase project.
 */
import { Injectable } from '@angular/core';
import { Observable, Subject, filter, map } from 'rxjs';
import { NewRow, Row, TableName } from '../../../shared/models/domain';
import { DataError, DataGateway, ListOptions, StorageBucket } from '../data-gateway';
import { buildDevSeed, DEV_USER_ID } from './dev-seed';
import { answerLocally } from './local-assistant';

const LATENCY_MS = 220;
const wait = (ms = LATENCY_MS) => new Promise((r) => setTimeout(r, ms));

@Injectable()
export class MockGateway extends DataGateway {
  private db = buildDevSeed();
  private readonly changed = new Subject<TableName>();

  private rows<K extends TableName>(table: K): Row<K>[] {
    return this.db[table] as Row<K>[];
  }

  async list<K extends TableName>(table: K, opts: ListOptions = {}): Promise<Row<K>[]> {
    await wait();
    let rows = [...this.rows(table)];
    if (!opts.includeDeleted) rows = rows.filter((r) => !(r as { deleted_at?: string | null }).deleted_at);
    for (const [col, val] of Object.entries(opts.eq ?? {})) rows = rows.filter((r) => (r as unknown as Record<string, unknown>)[col] === val);
    if (opts.orderBy) {
      const key = opts.orderBy;
      const dir = opts.ascending ? 1 : -1;
      rows.sort((a, b) => {
        const av = (a as unknown as Record<string, string | number>)[key];
        const bv = (b as unknown as Record<string, string | number>)[key];
        return av > bv ? dir : av < bv ? -dir : 0;
      });
    }
    return opts.limit ? rows.slice(0, opts.limit) : rows;
  }

  async get<K extends TableName>(table: K, id: string): Promise<Row<K> | null> {
    await wait(80);
    return this.rows(table).find((r) => (r as { id: string }).id === id) ?? null;
  }

  async insert<K extends TableName>(table: K, row: NewRow<K>): Promise<Row<K>> {
    await wait();
    const dedupe = (row as { dedupe_key?: string }).dedupe_key;
    if (dedupe && this.rows(table).some((r) => (r as { dedupe_key?: string }).dedupe_key === dedupe)) {
      throw new DataError('This item already exists.', 'conflict');
    }
    // Mirrors unique (user_id, channel, external_id) on messages.
    const ext = (row as { external_id?: string }).external_id;
    if (table === 'messages' && ext && this.rows('messages').some((m) => m.external_id === ext)) {
      throw new DataError('This item already exists.', 'conflict');
    }
    const now = new Date().toISOString();
    const full = { ...row, id: crypto.randomUUID(), user_id: DEV_USER_ID, created_at: now, updated_at: now, deleted_at: null } as unknown as Row<K>;
    this.rows(table).unshift(full);
    this.changed.next(table);
    return full;
  }

  async insertMany<K extends TableName>(table: K, rows: NewRow<K>[], ignoreDuplicatesOn?: string): Promise<Row<K>[]> {
    const out: Row<K>[] = [];
    for (const r of rows) {
      if (ignoreDuplicatesOn) {
        const v = (r as unknown as Record<string, unknown>)[ignoreDuplicatesOn.split(',').pop()!.trim()];
        if (this.rows(table).some((x) => (x as unknown as Record<string, unknown>)[ignoreDuplicatesOn.split(',').pop()!.trim()] === v)) continue;
      }
      out.push(await this.insert(table, r));
    }
    return out;
  }

  async update<K extends TableName>(table: K, id: string, patch: Partial<NewRow<K>>): Promise<Row<K>> {
    await wait(120);
    const list = this.rows(table);
    const i = list.findIndex((r) => (r as { id: string }).id === id);
    if (i < 0) throw new DataError('That item no longer exists.', 'not_found');
    list[i] = { ...list[i], ...patch, updated_at: new Date().toISOString() };
    this.changed.next(table);
    return list[i];
  }

  async remove<K extends TableName>(table: K, id: string): Promise<void> {
    await this.update(table, id, { deleted_at: new Date().toISOString() } as unknown as Partial<NewRow<K>>);
  }

  async invoke<T>(fn: string, body: unknown): Promise<T> {
    await wait(600);
    const b = (body ?? {}) as Record<string, unknown>;
    switch (fn) {
      case 'financial-assistant':
        return answerLocally(String(b['question'] ?? ''), this.db) as T;
      case 'email-connect':
        return { url: null, message: 'Email connection needs a Supabase project. In development, sample mailboxes are already connected.' } as T;
      case 'email-sync':
        for (const a of this.db.connected_accounts) a.last_synced_at = new Date().toISOString();
        this.changed.next('connected_accounts');
        return { synced: 0 } as T;
      case 'email-disconnect': {
        const acc = this.db.connected_accounts.find((a) => a.id === b['connected_account_id']);
        if (acc) acc.status = 'disconnected';
        if (b['delete_messages']) this.db.messages = this.db.messages.filter((m) => m.connected_account_id !== b['connected_account_id']);
        return { ok: true } as T;
      }
      case 'data-export':
        return { url: null, message: 'Export is generated by the data-export Edge Function in staging and production.' } as T;
      case 'account-deletion':
        this.db = buildDevSeed();
        return { deleted: true } as T;
      case 'extract-policy':
      case 'analyze-document':
        return {
          status: 'needs_review',
          draft: {
            insurer: 'Star Health',
            policy_type: 'health',
            plan_name: 'Family Health Optima',
            policy_no_last4: '4471',
            sum_insured: 30_000_000,
            premium: 2_150_000,
            premium_frequency: 'yearly',
            renewal_date: new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10),
            nominee_name: null,
          },
          confidence: 0.82,
        } as T;
      default:
        throw new DataError(`"${fn}" is not available in development mode.`, 'server');
    }
  }

  async upload(_bucket: StorageBucket, _path: string, file: Blob): Promise<void> {
    await wait(400);
    if (file.size > 20 * 1024 * 1024) throw new DataError('Files must be 20 MB or smaller.', 'validation');
  }

  async signedUrl(): Promise<string> {
    return 'about:blank';
  }

  changes(table: TableName): Observable<void> {
    return this.changed.pipe(
      filter((t) => t === table),
      map(() => undefined),
    );
  }
}
