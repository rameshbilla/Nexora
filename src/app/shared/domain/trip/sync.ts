/**
 * Offline replay rules for trip writes. Each queued write carries an idempotency key (so a
 * retry never creates a second expense or settlement) and, for edits, the version it was
 * based on (so an offline edit never silently overwrites someone else's newer change).
 */

export interface QueuedTripWrite {
  kind: 'create' | 'update' | 'delete';
  entityId: string;
  idempotencyKey: string;
  /** Version the edit started from (updates and deletes). */
  baseVersion?: number;
}

export interface ServerEntityState {
  id: string;
  version: number;
  deleted: boolean;
  idempotencyKey: string;
}

export type ReplayDecision =
  | { action: 'apply' }
  | { action: 'skip'; reason: 'already_applied' | 'already_deleted' }
  | { action: 'conflict'; reason: 'changed_on_server' | 'deleted_on_server' };

export function decideReplay(w: QueuedTripWrite, server: ServerEntityState | null, appliedKeys: ReadonlySet<string>): ReplayDecision {
  if (appliedKeys.has(w.idempotencyKey)) return { action: 'skip', reason: 'already_applied' };
  if (w.kind === 'create') return server ? { action: 'skip', reason: 'already_applied' } : { action: 'apply' };
  if (!server) return { action: 'conflict', reason: 'deleted_on_server' };
  if (server.deleted) return w.kind === 'delete' ? { action: 'skip', reason: 'already_deleted' } : { action: 'conflict', reason: 'deleted_on_server' };
  if (w.baseVersion !== undefined && w.baseVersion !== server.version) return { action: 'conflict', reason: 'changed_on_server' };
  return { action: 'apply' };
}

/** Collapses a queue so each idempotency key is replayed once, keeping the first occurrence. */
export function dedupeQueue<T extends Pick<QueuedTripWrite, 'idempotencyKey'>>(queue: readonly T[]): T[] {
  const seen = new Set<string>();
  return queue.filter((w) => (seen.has(w.idempotencyKey) ? false : (seen.add(w.idempotencyKey), true)));
}
