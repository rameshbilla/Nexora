import { computed, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { DataGateway, isQueued } from '../../core/data/data-gateway';
import { todayIso } from '../../shared/domain/day-math';
import { PortalCustomer, portalOverview, ReceiptKind } from '../../shared/domain/portal';
import { IssuedReceipt } from './portal-pdf';

/**
 * A signed-in tenant's or borrower's own rent, loans and receipts. The server works out who is
 * asking from the session (portal_data); nothing here says which customer to load.
 */
@Injectable({ providedIn: 'root' })
export class PortalService {
  private readonly gw = inject(DataGateway);
  private readonly auth = inject(AuthService);
  /** Kept with the account it belongs to, so another sign-in on this phone never sees it. */
  private readonly state = signal<{ user: string; list: PortalCustomer[] } | null>(null);
  private running: Promise<void> | null = null;

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly customers = computed(() => (this.state()?.user === this.auth.userId() ? this.state()!.list : []));
  readonly loaded = computed(() => this.state()?.user === this.auth.userId() && this.state() !== null);
  readonly isCustomer = computed(() => this.customers().length > 0);
  readonly overview = computed(() => portalOverview(this.customers(), todayIso()));
  readonly receipts = computed(() => this.customers().flatMap((c) => c.receipts.map((r) => ({ ...r, owner: c.owner.name }))));

  ensure(): Promise<void> {
    return this.loaded() ? Promise.resolve() : this.load();
  }

  load(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = null));
    return this.running;
  }

  private async run(): Promise<void> {
    const user = this.auth.userId();
    if (!user) return;
    this.loading.set(true);
    try {
      const r = await this.gw.rpc<PortalCustomer[]>('portal_data');
      if (user !== this.auth.userId()) return; // signed out or switched meanwhile
      this.state.set({ user, list: isQueued(r) || !Array.isArray(r) ? [] : r });
      this.error.set(null);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load your details.');
    } finally {
      this.loading.set(false);
    }
  }

  agreement(id: string) {
    return this.overview().rents.find((r) => r.ag.agreement.id === id);
  }

  loan(id: string) {
    return this.overview().loans.find((l) => l.loan.record.id === id);
  }

  /** The customer profile (and owner) an agreement or loan belongs to. */
  customerOf(id: string): PortalCustomer | undefined {
    return this.customers().find((c) => c.agreements.some((a) => a.agreement.id === id) || c.loans.some((l) => l.record.id === id));
  }

  /** The payment's receipt; the server gives it a number the first time. */
  async receipt(kind: ReceiptKind, paymentId: string): Promise<IssuedReceipt> {
    const r = (await this.gw.rpc<IssuedReceipt>('portal_receipt', { p_kind: kind, p_payment: paymentId })) as IssuedReceipt;
    if (this.isCustomer() && !this.receipts().some((x) => x.id === r.id)) void this.load();
    return r;
  }

  async setPrefs(p: { rent: boolean; loan: boolean; payments: boolean }): Promise<void> {
    await this.gw.rpc('portal_set_prefs', { p_rent: p.rent, p_loan: p.loan, p_payments: p.payments });
    this.state.update((s) => (s ? { ...s, list: s.list.map((c) => ({ ...c, prefs: { ...p } })) } : s));
  }

  /** Joins an owner's invitation with the account already signed in. */
  async join(code: string): Promise<void> {
    await this.gw.rpc('customer_accept_invite', { p_code: code });
    await this.load();
  }
}
