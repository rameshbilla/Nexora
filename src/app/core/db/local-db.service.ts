import { Injectable } from '@angular/core';
import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { isNative } from '../native/platform';
import { SecureStore } from '../native/secure-storage';

const DB_NAME = 'nexora';
const DB_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cache_rows (
  table_name TEXT NOT NULL,
  id TEXT NOT NULL,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (table_name, id)
);
CREATE TABLE IF NOT EXISTS outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  op TEXT NOT NULL,
  table_name TEXT NOT NULL,
  row_id TEXT,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS otp_local (
  id TEXT PRIMARY KEY,
  sender TEXT NOT NULL,
  code TEXT NOT NULL,
  received_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
`;

export interface OutboxEntry {
  seq: number;
  op: 'insert' | 'update' | 'delete' | 'rpc';
  table_name: string;
  row_id: string | null;
  payload: string;
  attempts: number;
}

/**
 * Encrypted on-device store (SQLCipher on Android). Holds:
 *  - cache_rows: last synced copy of each table, so the app opens offline;
 *  - outbox: writes made offline, flushed by SyncService when the network returns;
 *  - otp_local: OTPs from shared SMS, purged after 48 hours.
 * In the browser (development) an in-memory map stands in.
 */
@Injectable({ providedIn: 'root' })
export class LocalDbService {
  private db: SQLiteDBConnection | null = null;
  private opening: Promise<void> | null = null;
  private readonly memory = new Map<string, Map<string, string>>();
  private memoryOutbox: OutboxEntry[] = [];
  private seq = 0;

  private async open(): Promise<void> {
    if (!isNative() || this.db) return;
    this.opening ??= (async () => {
      const sqlite = new SQLiteConnection(CapacitorSQLite);
      const stored = await sqlite.isSecretStored();
      if (!stored.result) {
        let secret = (await SecureStore.get({ key: 'db.passphrase' })).value;
        if (!secret) {
          const bytes = crypto.getRandomValues(new Uint8Array(32));
          secret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
          await SecureStore.set({ key: 'db.passphrase', value: secret });
        }
        await sqlite.setEncryptionSecret(secret);
      }
      const exists = (await sqlite.isConnection(DB_NAME, false)).result;
      const db = exists
        ? await sqlite.retrieveConnection(DB_NAME, false)
        : await sqlite.createConnection(DB_NAME, true, 'secret', DB_VERSION, false);
      await db.open();
      await db.execute(SCHEMA);
      this.db = db;
    })();
    await this.opening;
  }

  async cacheRows(table: string, rows: ReadonlyArray<{ id: string; updated_at?: string }>): Promise<void> {
    await this.open();
    if (!this.db) {
      const m = new Map<string, string>();
      rows.forEach((r) => m.set(r.id, JSON.stringify(r)));
      this.memory.set(table, m);
      return;
    }
    const stmts = [{ statement: 'DELETE FROM cache_rows WHERE table_name = ?', values: [table] }];
    for (const r of rows) {
      stmts.push({
        statement: 'INSERT OR REPLACE INTO cache_rows (table_name, id, json, updated_at) VALUES (?, ?, ?, ?)',
        values: [table, r.id, JSON.stringify(r), r.updated_at ?? new Date().toISOString()],
      });
    }
    await this.db.executeSet(stmts, true);
  }

  async cachedRows<T>(table: string): Promise<T[]> {
    await this.open();
    if (!this.db) return [...(this.memory.get(table)?.values() ?? [])].map((j) => JSON.parse(j) as T);
    const res = await this.db.query('SELECT json FROM cache_rows WHERE table_name = ?', [table]);
    return (res.values ?? []).map((r: { json: string }) => JSON.parse(r.json) as T);
  }

  async enqueue(op: OutboxEntry['op'], table: string, rowId: string | null, payload: unknown): Promise<void> {
    await this.open();
    const json = JSON.stringify(payload);
    if (!this.db) {
      this.memoryOutbox.push({ seq: ++this.seq, op, table_name: table, row_id: rowId, payload: json, attempts: 0 });
      return;
    }
    await this.db.run('INSERT INTO outbox (op, table_name, row_id, payload, created_at) VALUES (?, ?, ?, ?, ?)', [
      op,
      table,
      rowId,
      json,
      new Date().toISOString(),
    ]);
  }

  async pendingOutbox(): Promise<OutboxEntry[]> {
    await this.open();
    if (!this.db) return [...this.memoryOutbox];
    const res = await this.db.query('SELECT seq, op, table_name, row_id, payload, attempts FROM outbox ORDER BY seq');
    return (res.values ?? []) as OutboxEntry[];
  }

  async ackOutbox(seq: number): Promise<void> {
    await this.open();
    if (!this.db) {
      this.memoryOutbox = this.memoryOutbox.filter((e) => e.seq !== seq);
      return;
    }
    await this.db.run('DELETE FROM outbox WHERE seq = ?', [seq]);
  }

  async bumpAttempt(seq: number): Promise<void> {
    await this.open();
    if (!this.db) {
      const e = this.memoryOutbox.find((x) => x.seq === seq);
      if (e) e.attempts++;
      return;
    }
    await this.db.run('UPDATE outbox SET attempts = attempts + 1 WHERE seq = ?', [seq]);
  }

  /** Deletes OTPs whose 48-hour window has passed. Returns how many were removed. */
  async purgeExpiredOtps(now: Date = new Date()): Promise<number> {
    await this.open();
    if (!this.db) return 0;
    const res = await this.db.run('DELETE FROM otp_local WHERE expires_at <= ?', [now.toISOString()]);
    return res.changes?.changes ?? 0;
  }

  /** Wipes every local table: used on sign-out and account deletion. */
  async wipe(): Promise<void> {
    this.memory.clear();
    this.memoryOutbox = [];
    await this.open();
    if (!this.db) return;
    await this.db.execute('DELETE FROM cache_rows; DELETE FROM outbox; DELETE FROM otp_local;');
  }
}
