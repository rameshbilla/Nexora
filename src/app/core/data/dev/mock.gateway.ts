/**
 * DEVELOPMENT-ONLY gateway. Provided only when environment.useMockData is true.
 * Keeps synthetic data in memory and imitates the Edge Functions locally so every
 * screen can be built and tested without a Supabase project.
 */
import { Injectable } from '@angular/core';
import { Observable, Subject, filter, map } from 'rxjs';
import { NewRow, Row, TableName } from '../../../shared/models/domain';
import { DataError, DataGateway, ListOptions, QueuedResult, SelectOptions, StorageBucket, SyncIssue } from '../data-gateway';
import { MockTrips } from './mock-trips';
import { buildDevSeed, DEV_USER_ID } from './dev-seed';
import { answerLocally } from './local-assistant';

const LATENCY_MS = 220;
const wait = (ms = LATENCY_MS) => new Promise((r) => setTimeout(r, ms));

@Injectable()
export class MockGateway extends DataGateway {
  private db = buildDevSeed();
  private readonly changed = new Subject<TableName>();
  private readonly trips = new MockTrips(DEV_USER_ID, 'Rahul');
  private readonly tripChanged = new Subject<string>();
  /** Keeps uploaded files in memory so receipts can be viewed in development. */
  private readonly files = new Map<string, string>();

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
      case 'admin': {
        // Development only: any username/password opens the console with this one sample user.
        if (b['action'] === 'login') return { token: 'dev.admin.token', expires_at: new Date(Date.now() + 2 * 3600_000).toISOString() } as T;
        const now = new Date();
        const count = (t: 'transactions' | 'messages' | 'bills' | 'documents') => this.db[t].filter((r) => !r.deleted_at).length;
        const user = {
          id: 'dev-user', email: 'demo@nexora.dev', full_name: 'Demo User', plan: 'free', created_at: new Date(now.getTime() - 20 * 86_400_000).toISOString(),
          last_sign_in_at: now.toISOString(), last_active: now.toISOString(), confirmed: true,
          transactions: count('transactions'), messages: count('messages'), sms: this.db.messages.filter((m) => m.channel === 'sms').length,
          emails: this.db.messages.filter((m) => m.channel === 'email').length, bills: count('bills'), accounts: this.db.bank_accounts.length,
          documents: count('documents'), devices: 0, mailboxes: [...new Set(this.db.connected_accounts.map((a) => a.provider))], consents: ['terms', 'privacy', 'ai_processing'],
        };
        return {
          generated_at: now.toISOString(),
          totals: { users: 1, confirmed: 1, premium: 0, new_today: 0, new_7d: 0, new_30d: 1, active_1d: 1, active_7d: 1, active_30d: 1, transactions: user.transactions, messages: user.messages, bills: user.bills, documents: user.documents, mailboxes: user.mailboxes.length, devices: 0 },
          signups: Array.from({ length: 30 }, (_, i) => {
            const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29 + i);
            return { day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, count: i === 9 ? 1 : 0 };
          }),
          users: [user],
          events: [],
        } as T;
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

  async upload(bucket: StorageBucket, path: string, file: Blob): Promise<void> {
    await wait(400);
    if (file.size > 20 * 1024 * 1024) throw new DataError('Files must be 20 MB or smaller.', 'validation');
    this.files.set(`${bucket}/${path}`, URL.createObjectURL(file));
  }

  async signedUrl(bucket?: StorageBucket, path?: string): Promise<string> {
    return this.files.get(`${bucket}/${path}`) ?? 'about:blank';
  }

  async removeFile(bucket: StorageBucket, path: string): Promise<void> {
    await wait(120);
    this.files.delete(`${bucket}/${path}`);
  }

  async select<T>(table: string, opts: SelectOptions = {}): Promise<T[]> {
    await wait(120);
    // The change history is written by database triggers; the in-memory dev data has none.
    if (table === 'finance_audit') return [];
    if (!this.trips.handles(table)) throw new DataError('Unknown table.', 'not_found');
    return this.trips.select<T>(table, opts.eq ?? {}, opts.excludeDeleted, opts.orderBy, opts.ascending);
  }

  async insertRow<T>(table: string, row: Record<string, unknown>): Promise<T> {
    await wait();
    const r = this.trips.insert<T>(table, row);
    this.tripChanged.next(table);
    return r;
  }

  async updateRow<T>(table: string, id: string, patch: Record<string, unknown>): Promise<T> {
    await wait();
    const r = this.trips.update<T>(table, id, patch);
    this.tripChanged.next(table);
    return r;
  }

  async deleteRow(table: string, id: string): Promise<void> {
    await wait();
    if (!this.trips.handles(table) && table in this.db) {
      const rows = this.db[table as TableName] as Array<{ id: string }>;
      const i = rows.findIndex((r) => r.id === id);
      if (i >= 0) rows.splice(i, 1);
      if (table === 'warranty_products') {
        for (const child of ['warranty_coverages', 'warranty_documents', 'warranty_service_history', 'warranty_claims'] as const) {
          const list = this.db[child] as Array<{ product_id: string }>;
          for (let j = list.length - 1; j >= 0; j--) if (list[j].product_id === id) list.splice(j, 1);
        }
      }
      // Personal Vault: mirrors the foreign keys (cascade / set null).
      const nullify = (t: TableName, col: string) => (this.db[t] as unknown as Array<Record<string, unknown>>).forEach((r) => r[col] === id && (r[col] = null));
      const cascade = (t: TableName, col: string) => {
        const list = this.db[t] as unknown as Array<Record<string, unknown>>;
        for (let j = list.length - 1; j >= 0; j--) if (list[j][col] === id) list.splice(j, 1);
      };
      if (table === 'vault_documents') {
        cascade('vault_document_sources', 'document_id');
        cascade('vault_document_tags', 'document_id');
      }
      if (table === 'vault_tags') cascade('vault_document_tags', 'tag_id');
      if (table === 'vault_entities') nullify('vault_documents', 'entity_id');
      if (table === 'vault_categories') nullify('vault_documents', 'custom_category_id');
      if (table === 'vault_persons') {
        nullify('vault_documents', 'person_id');
        nullify('vault_entities', 'person_id');
      }
      if (table === 'documents') {
        const links = this.db.warranty_documents;
        for (let j = links.length - 1; j >= 0; j--) if (links[j].document_id === id) links.splice(j, 1);
        cascade('note_attachments', 'document_id');
        cascade('finance_attachments', 'document_id');
      }
      // Finance manager: mirrors the foreign keys and the receipt-cleanup triggers.
      if (table === 'chit_funds') cascade('chit_installments', 'chit_id');
      if (table === 'lending_records') {
        cascade('lending_payments', 'record_id');
        cascade('lending_rate_changes', 'record_id');
      }
      if (table === 'interest_accounts') cascade('bank_interest_entries', 'account_id');
      // Paid-from links: on delete set null.
      if (table === 'transactions') {
        nullify('chit_installments', 'transaction_id');
        nullify('lending_payments', 'transaction_id');
      }
      if (table === 'bank_accounts') {
        nullify('chit_installments', 'bank_account_id');
        nullify('lending_payments', 'bank_account_id');
      }
      if (table === 'calendar_events') {
        cascade('calendar_event_exceptions', 'event_id');
        cascade('finance_attachments', 'entity_id');
        nullify('calendar_events', 'series_id');
      }
      if (['transactions', 'chit_funds', 'chit_installments', 'lending_records', 'lending_payments', 'bank_interest_entries'].includes(table)) cascade('finance_attachments', 'entity_id');
      // Notes: mirrors the foreign keys (cascade / set null).
      if (table === 'notes') cascade('note_attachments', 'note_id');
      if (table === 'note_folders') {
        nullify('notes', 'folder_id');
        nullify('notes', 'category_id');
      }
      this.changed.next(table as TableName);
      return;
    }
    this.trips.remove(table, id);
    this.tripChanged.next(table);
  }

  async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T | QueuedResult> {
    await wait();
    const r = this.trips.rpc<T>(fn, args);
    this.tripChanged.next(fn);
    return r;
  }

  watch(): Observable<void> {
    return this.tripChanged.pipe(map(() => undefined));
  }

  syncIssues(): SyncIssue[] {
    return [];
  }

  changes(table: TableName): Observable<void> {
    return this.changed.pipe(
      filter((t) => t === table),
      map(() => undefined),
    );
  }
}
