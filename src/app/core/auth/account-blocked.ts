import { Subject } from 'rxjs';

/** Why a customer's account cannot be used, and whom to call (sent by the server). */
export interface BlockedInfo {
  status: 'suspended' | 'deactivated';
  reason: string;
  owner: { name: string; phone: string };
}

/** Emits when the server refuses a request because the signed-in account is suspended. */
export const accountBlocked$ = new Subject<BlockedInfo>();

export function parseBlocked(v: unknown): BlockedInfo | null {
  let x = v;
  if (typeof x === 'string') {
    try {
      x = JSON.parse(x);
    } catch {
      return null;
    }
  }
  const o = x as Partial<BlockedInfo> | null;
  if (!o || typeof o !== 'object' || (o.status !== 'suspended' && o.status !== 'deactivated')) return null;
  return { status: o.status, reason: String(o.reason ?? ''), owner: { name: String(o.owner?.name ?? ''), phone: String(o.owner?.phone ?? '') } };
}

/** `fetch` that watches for the "account suspended" answer (portal_request_check in migration 0041). */
export async function watchedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 403) {
    const body = (await res.clone().json().catch(() => null)) as { hint?: string; details?: string } | null;
    if (body?.hint === 'account_suspended') accountBlocked$.next(parseBlocked(body.details) ?? { status: 'suspended', reason: '', owner: { name: '', phone: '' } });
  }
  return res;
}
