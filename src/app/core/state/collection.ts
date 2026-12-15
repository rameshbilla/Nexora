import { computed, signal } from '@angular/core';
import { NewRow, Row, TableName } from '../../shared/models/domain';
import { DataGateway, ListOptions } from '../data/data-gateway';

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Signal-backed cache of one table for the signed-in user.
 * Writes update the local signal immediately after the server confirms them.
 */
export class Collection<K extends TableName> {
  private readonly _items = signal<Row<K>[]>([]);
  private readonly _status = signal<LoadStatus>('idle');
  private readonly _error = signal<string | null>(null);
  private inflight: Promise<void> | null = null;

  readonly items = this._items.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  readonly loading = computed(() => this._status() === 'loading' && this._items().length === 0);

  constructor(
    private readonly gateway: DataGateway,
    readonly table: K,
    private readonly opts: ListOptions = {},
  ) {}

  /** Loads once; pass `force` to refresh. Concurrent calls share one request. */
  load(force = false): Promise<void> {
    if (!force && (this._status() === 'ready' || this.inflight)) return this.inflight ?? Promise.resolve();
    this._status.set('loading');
    this._error.set(null);
    // First open: show the copy saved on this phone straight away; the server list replaces it.
    if (!this._items().length) {
      void this.gateway
        .cachedList(this.table, this.opts)
        .then((rows) => {
          if (rows.length && this._status() === 'loading' && !this._items().length) this._items.set(this.ordered(rows));
        })
        .catch(() => undefined);
    }
    this.inflight = this.gateway
      .list(this.table, this.opts)
      .then((rows) => {
        this._items.set(this.ordered(rows));
        this._status.set('ready');
      })
      .catch((err: unknown) => {
        this._error.set(err instanceof Error ? err.message : 'Could not load data.');
        this._status.set('error');
      })
      .finally(() => (this.inflight = null));
    return this.inflight;
  }

  async add(row: NewRow<K>): Promise<Row<K>> {
    const saved = await this.gateway.insert(this.table, row);
    this._items.update((list) => this.ordered([saved, ...list]));
    return saved;
  }

  /** Adds rows already saved on the server (batch inserts). */
  addSaved(rows: Row<K>[]): void {
    if (rows.length) this._items.update((list) => this.ordered([...rows, ...list]));
  }

  async patch(id: string, patch: Partial<NewRow<K>>): Promise<Row<K>> {
    const saved = await this.gateway.update(this.table, id, patch);
    // Merge: offline, the gateway may return only the patched fields of a row created offline.
    this._items.update((list) => this.ordered(list.map((r) => ((r as { id: string }).id === id ? ({ ...r, ...saved } as Row<K>) : r))));
    return saved;
  }

  /**
   * Keeps rows in the collection's order (e.g. latest date/time first) after loads, inserts and
   * edits, so a new or re-dated item lands where it belongs instead of always at the top.
   */
  private ordered(rows: Row<K>[]): Row<K>[] {
    const key = this.opts.orderBy;
    if (!key) return rows;
    const dir = this.opts.ascending ? 1 : -1;
    const val = (r: Row<K>) => (r as unknown as Record<string, unknown>)[key];
    const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v));
    // Same date / time: the row saved last comes first (when sorting newest first).
    const created = (r: Row<K>) => String((r as unknown as Record<string, unknown>)['created_at'] ?? '');
    const tie = (a: Row<K>, b: Row<K>) => (key === 'created_at' ? 0 : created(b).localeCompare(created(a)));
    return [...rows].sort((a, b) => {
      const av = val(a);
      const bv = val(b);
      if (av === bv) return tie(a, b);
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'string' && typeof bv === 'string') {
        if (isDate(av) && isDate(bv)) return Math.sign(Date.parse(av) - Date.parse(bv)) * dir || tie(a, b);
        return av.localeCompare(bv, undefined, { sensitivity: 'base' }) * dir;
      }
      return (av > bv ? 1 : -1) * dir;
    });
  }

  async remove(id: string): Promise<void> {
    await this.gateway.remove(this.table, id);
    this._items.update((list) => list.filter((r) => (r as { id: string }).id !== id));
  }

  /** Forgets rows already deleted on the server (hard deletes and their cascades). */
  drop(ids: readonly string[]): void {
    if (!ids.length) return;
    const gone = new Set(ids);
    this._items.update((list) => list.filter((r) => !gone.has((r as { id: string }).id)));
  }

  byId(id: string): Row<K> | undefined {
    return this._items().find((r) => (r as { id: string }).id === id);
  }

  reset(): void {
    this._items.set([]);
    this._status.set('idle');
    this._error.set(null);
  }
}
