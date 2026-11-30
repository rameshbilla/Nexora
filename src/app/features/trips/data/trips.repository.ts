import { inject, Injectable } from '@angular/core';
import { DataGateway, QueuedResult } from '../../../core/data/data-gateway';
import { Trip, TripActivity, TripBudget, TripExpense, TripMember, TripReceipt, TripSettlement, TripSettlementEvent } from '../../../shared/models/trips';

export type SettlementWithEvents = TripSettlement & { events: TripSettlementEvent[] };

export interface TripInvite {
  invitation_id: string;
  trip_id: string;
  trip_name: string;
  destination: string;
  start_date: string;
  end_date: string;
  invited_by_name: string;
  created_at: string;
}

export interface WriteResult {
  id: string;
  version?: number;
  status?: string;
  replayed?: boolean;
}

/**
 * All server access for Trip Expenses. Reads go through RLS (members only); financial writes
 * go through the checked, idempotent Postgres functions in migration 0010.
 */
@Injectable({ providedIn: 'root' })
export class TripsRepository {
  private readonly gw = inject(DataGateway);

  // ---- reads ---------------------------------------------------------------------------------

  trips() {
    return this.gw.select<Trip>('trips', { excludeDeleted: true, orderBy: 'start_date', cacheKey: 'trips' });
  }

  /** Member rows of every trip I belong to (used for per-trip balances on the landing screen). */
  allMembers() {
    return this.gw.select<TripMember>('trip_members', { orderBy: 'sort_order', ascending: true, cacheKey: 'trip_members:all' });
  }

  members(tripId: string) {
    return this.gw.select<TripMember>('trip_members', { eq: { trip_id: tripId }, orderBy: 'sort_order', ascending: true, cacheKey: `trip_members?${tripId}` });
  }

  expenses(tripId: string) {
    return this.gw.select<TripExpense>('trip_expenses', {
      columns: '*, payers:trip_expense_payers(*), splits:trip_expense_splits(*)',
      eq: { trip_id: tripId },
      orderBy: 'spent_at',
      cacheKey: `trip_expenses?${tripId}`,
    });
  }

  /** Expenses of all my trips (landing screen totals). */
  allExpenses() {
    return this.gw.select<TripExpense>('trip_expenses', { columns: '*, payers:trip_expense_payers(*), splits:trip_expense_splits(*)', excludeDeleted: true, cacheKey: 'trip_expenses:all' });
  }

  settlements(tripId: string) {
    return this.gw.select<SettlementWithEvents>('trip_settlements', { columns: '*, events:trip_settlement_events(*)', eq: { trip_id: tripId }, orderBy: 'paid_at', cacheKey: `trip_settlements?${tripId}` });
  }

  allSettlements() {
    return this.gw.select<TripSettlement>('trip_settlements', { cacheKey: 'trip_settlements:all' });
  }

  activity(tripId: string) {
    return this.gw.select<TripActivity>('trip_activity_logs', { eq: { trip_id: tripId }, orderBy: 'created_at', limit: 300, cacheKey: `trip_activity?${tripId}` });
  }

  budgets(tripId: string) {
    return this.gw.select<TripBudget>('trip_budgets', { eq: { trip_id: tripId }, cacheKey: `trip_budgets?${tripId}` });
  }

  receipts(tripId: string) {
    return this.gw.select<TripReceipt>('trip_receipts', { eq: { trip_id: tripId }, excludeDeleted: true, cacheKey: `trip_receipts?${tripId}` });
  }

  async invitations(): Promise<TripInvite[]> {
    const r = await this.gw.rpc<TripInvite[]>('trip_my_invitations');
    return Array.isArray(r) ? r : [];
  }

  watch(tripId: string) {
    return this.gw.watch(['trip_expenses', 'trip_settlements', 'trip_members', 'trip_activity_logs', 'trips'], `trip_id=eq.${tripId}`);
  }

  syncIssues() {
    return this.gw.syncIssues().filter((i) => i.fn.startsWith('trip_'));
  }

  // ---- trip ------------------------------------------------------------------------------------

  createTrip(row: Pick<Trip, 'name' | 'destination' | 'description' | 'start_date' | 'end_date' | 'base_currency' | 'budget' | 'status'> & { cover_path?: string | null }) {
    return this.gw.insertRow<Trip>('trips', row);
  }

  updateTrip(id: string, patch: Partial<Pick<Trip, 'name' | 'destination' | 'description' | 'start_date' | 'end_date' | 'base_currency' | 'budget' | 'status' | 'cover_path' | 'deleted_at'>>) {
    return this.gw.updateRow<Trip>('trips', id, patch);
  }

  saveBudget(b: { id?: string; trip_id: string; category: string | null; amount: number }) {
    return b.id ? this.gw.updateRow<TripBudget>('trip_budgets', b.id, { amount: b.amount }) : this.gw.insertRow<TripBudget>('trip_budgets', b);
  }

  deleteBudget(id: string) {
    return this.gw.deleteRow('trip_budgets', id);
  }

  // ---- members ---------------------------------------------------------------------------------

  saveMember(p: { trip_id: string; id?: string; display_name: string; email?: string | null; phone?: string | null; role: string; invite?: boolean }) {
    return this.gw.rpc<TripMember>('trip_save_member', { p }) as Promise<TripMember>;
  }

  removeMember(memberId: string) {
    return this.gw.rpc<{ id: string; removed: 'soft' | 'deleted' }>('trip_remove_member', { p_member: memberId }) as Promise<{ id: string; removed: 'soft' | 'deleted' }>;
  }

  respondInvitation(invitationId: string, accept: boolean) {
    return this.gw.rpc<{ trip_id: string; accepted: boolean }>('trip_respond_invitation', { p_invitation: invitationId, p_accept: accept }) as Promise<{ trip_id: string; accepted: boolean }>;
  }

  // ---- money (idempotent, queued when offline) ----------------------------------------------

  saveExpense(p: Record<string, unknown>): Promise<WriteResult | QueuedResult> {
    return this.gw.rpc<WriteResult>('trip_save_expense', { p }, { offline: 'queue' });
  }

  deleteExpense(id: string, baseVersion: number | null, key: string): Promise<WriteResult | QueuedResult> {
    return this.gw.rpc<WriteResult>('trip_delete_expense', { p_id: id, p_base_version: baseVersion, p_key: key }, { offline: 'queue' });
  }

  recordSettlement(p: Record<string, unknown>): Promise<WriteResult | QueuedResult> {
    return this.gw.rpc<WriteResult>('trip_record_settlement', { p }, { offline: 'queue' });
  }

  setSettlementStatus(id: string, status: string, note = '') {
    return this.gw.rpc<WriteResult>('trip_set_settlement_status', { p_id: id, p_status: status, p_note: note }) as Promise<WriteResult>;
  }

  // ---- files ---------------------------------------------------------------------------------

  /** Uploads a receipt, payment proof or cover into `{tripId}/…` and returns its storage path. */
  async uploadFile(tripId: string, file: File): Promise<{ path: string; sha256: string }> {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) throw new Error('Use a JPG, PNG, WebP or PDF file.');
    if (file.size > 10 * 1024 * 1024) throw new Error('Files must be 10 MB or smaller.');
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[file.type];
    const path = `${tripId}/${crypto.randomUUID()}.${ext}`;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    const sha256 = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
    await this.gw.upload('trip-receipts', path, file, file.type);
    return { path, sha256 };
  }

  async addReceipt(tripId: string, file: File, link: { expense_id?: string; settlement_id?: string }) {
    const { path, sha256 } = await this.uploadFile(tripId, file);
    return this.gw.insertRow<TripReceipt>('trip_receipts', { trip_id: tripId, ...link, storage_path: path, mime_type: file.type, size_bytes: file.size, sha256 });
  }

  hideReceipt(id: string) {
    return this.gw.updateRow<TripReceipt>('trip_receipts', id, { deleted_at: new Date().toISOString() });
  }

  fileUrl(path: string) {
    return this.gw.signedUrl('trip-receipts', path);
  }
}
