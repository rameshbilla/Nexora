import { computed, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway, isQueued } from '../../core/data/data-gateway';
import { ChitCycle, ChitGroup, ChitHistoryRow, ChitPayMode, ChitRequestStatus } from '../../shared/domain/chit-group';
import { IsoDate, Paise } from '../../shared/models/domain';

export interface PaymentInput { id: string; member_id: string; cycle_id: string; amount: Paise; paid_on: IsoDate; method: ChitPayMode; reference: string; notes: string }

/** Owner side of chit groups. The server checks the owner, the rules and every amount again. */
@Injectable({ providedIn: 'root' })
export class ChitGroupsService {
  private readonly gw = inject(DataGateway);
  private readonly auth = inject(AuthService);
  /** Kept with the account it belongs to, so another sign-in on this phone never sees it. */
  private readonly state = signal<{ user: string; list: ChitGroup[] } | null>(null);
  private running: Promise<void> | null = null;

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly loaded = computed(() => this.state() !== null && this.state()!.user === this.auth.userId());
  readonly groups = computed(() => (this.loaded() ? this.state()!.list : []));
  readonly waiting = computed(() => this.groups().reduce((n, g) => n + g.requests.filter((q) => q.status === 'submitted').length, 0));

  load(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = null));
    return this.running;
  }

  private async run(): Promise<void> {
    const user = this.auth.userId();
    if (!user) return;
    this.loading.set(true);
    try {
      const r = await this.gw.rpc<ChitGroup[]>('chit_owner_data');
      if (user === this.auth.userId()) this.state.set({ user, list: isQueued(r) ? [] : r });
      this.error.set(null);
    } catch (e) {
      this.error.set(e instanceof Error && e.message ? e.message : 'Could not load your chit groups.');
    } finally {
      this.loading.set(false);
    }
  }

  group(id: string): ChitGroup | undefined {
    return this.groups().find((g) => g.id === id);
  }

  private async call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const r = await this.gw.rpc<T>(fn, args);
    if (isQueued(r)) throw new Error('You are offline. Connect to the internet to change a chit group.');
    await this.running; // a load already on its way may hold the old figures
    await this.load();
    return r;
  }

  saveGroup(p: Record<string, unknown>): Promise<string> { return this.call('chit_group_save', { p }); }
  setStatus(id: string, status: 'active' | 'completed' | 'cancelled', reason = '', confirmed = false): Promise<void> { return this.call('chit_group_set_status', { p_group: id, p_status: status, p_reason: reason, p_confirmed: confirmed }); }
  deleteGroup(id: string): Promise<void> { return this.call('chit_group_delete', { p_group: id }); }
  saveMember(p: Record<string, unknown>): Promise<string> { return this.call('chit_member_save', { p }); }
  importMembers(id: string, rows: Record<string, string>[]): Promise<number> { return this.call('chit_members_import', { p_group: id, p_rows: rows }); }
  removeMember(id: string): Promise<void> { return this.call('chit_member_remove', { p_member: id }); }
  /** Links the customer who has the member's mobile number, or makes a new one. */
  createLogin(member: string, username: string): Promise<string> { return this.call('chit_member_login', { p_member: member, p_username: username }); }
  linkLogin(member: string, customer: string): Promise<string> { return this.call('chit_member_login', { p_member: member, p_customer: customer }); }
  unlinkLogin(member: string): Promise<void> { return this.call('chit_member_unlink', { p_member: member }); }
  savePayment(p: PaymentInput): Promise<string> { return this.call('chit_payment_save', { p }); }
  reversePayment(id: string, reason: string): Promise<void> { return this.call('chit_payment_reverse', { p_payment: id, p_reason: reason }); }
  saveCycle(c: Pick<ChitCycle, 'id' | 'due_date' | 'auction_date' | 'selection' | 'member_id'>): Promise<void> {
    return this.call('chit_cycle_save', { p_cycle: c.id, p_due: c.due_date, p_auction: c.auction_date, p_selection: c.selection, p_member: c.member_id });
  }
  decide(id: string, status: ChitRequestStatus, remarks: string): Promise<void> { return this.call('chit_request_decide', { p_request: id, p_status: status, p_remarks: remarks }); }
  saveResult(p: Record<string, unknown>): Promise<string> { return this.call('chit_result_save', { p }); }
  publish(id: string): Promise<void> { return this.call('chit_result_publish', { p_result: id }); }
  savePayout(id: string, status: 'pending' | 'paid', date: IsoDate | null, method: ChitPayMode | '', reference: string): Promise<void> {
    return this.call('chit_payout_save', { p_result: id, p_status: status, p_date: date, p_method: method, p_reference: reference });
  }
  async history(id: string): Promise<ChitHistoryRow[]> {
    return (await this.gw.rpc<ChitHistoryRow[]>('chit_group_history', { p_group: id })) as ChitHistoryRow[];
  }
}
