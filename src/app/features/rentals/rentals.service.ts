import { computed, inject, Injectable } from '@angular/core';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { todayIso } from '../../shared/domain/day-math';
import {
  agreementBalance, agreementError, allocatePayment, AgreementBalance, allocatedByPayment, customSplitError, dueState, DueState,
  dueTotal, liveAllocations, missingPeriods, paidByDue, paymentCounts, paymentError, plusDays, splitShares, TenantShare, tenantsOn,
} from '../../shared/domain/rentals';
import {
  AgreementTenant, IsoDate, NewRow, Paise, RentDue, RentPayment, RentalAgreement, RentalProperty, RentalTenant, RentalUnit,
} from '../../shared/models/domain';

export interface DueView {
  due: RentDue;
  total: Paise;
  paid: Paise;
  outstanding: Paise;
  state: DueState;
}

export interface TenantLinkView {
  link: AgreementTenant;
  tenant: RentalTenant | undefined;
  current: boolean;
}

export interface UnitView {
  unit: RentalUnit;
  agreement: RentalAgreement | undefined;
  tenants: TenantLinkView[];
  balance: AgreementBalance | null;
}

export interface NewTenantLink {
  tenant_id: string;
  is_primary: boolean;
  contact_permission: boolean;
  rent_share_amount: Paise | null;
  rent_share_bps: number | null;
}

export type PaymentInput = Omit<NewRow<'rental_payments'>, 'verification' | 'verified_at' | 'status' | 'reversed_at' | 'reversal_reason'>;

/**
 * Rental Manager: properties, units, agreements, tenants, rent dues and payments.
 * Nothing is hard-deleted: agreements end, tenants move out, payments are reversed, and each of
 * those leaves an audit entry. Dues are generated idempotently (unique period key).
 */
@Injectable({ providedIn: 'root' })
export class RentalsService {
  private readonly store = inject(DataStore);
  private readonly gw = inject(DataGateway);
  private generating: Promise<number> | null = null;
  private advanceQueue: Promise<void> = Promise.resolve();

  readonly properties = computed(() => this.store.rentalProperties.items());
  readonly units = computed(() => this.store.rentalUnits.items());
  readonly tenants = computed(() => this.store.rentalTenants.items());
  readonly agreements = computed(() => this.store.rentalAgreements.items());
  readonly loading = computed(() => this.store.rentalProperties.loading() || this.store.rentalUnits.loading());

  private readonly paidMap = computed(() => paidByDue(this.store.paymentAllocations.items()));

  private readonly collections = () => [
    this.store.rentalProperties, this.store.rentalUnits, this.store.rentalTenants, this.store.rentalAgreements,
    this.store.rentRevisions, this.store.agreementTenants, this.store.rentDues, this.store.rentPayments,
    this.store.paymentAllocations, this.store.rentalAudit,
  ];

  /** Loads everything, then creates any rent dues that have come round. */
  async load(force = false): Promise<void> {
    await Promise.all(this.collections().map(c => c.load(force)));
    await this.generateDues().catch(() => 0);
  }

  // ------------------------------------------------------------------ lookups

  property(id: string): RentalProperty | undefined { return this.store.rentalProperties.byId(id); }
  unit(id: string): RentalUnit | undefined { return this.store.rentalUnits.byId(id); }
  tenant(id: string): RentalTenant | undefined { return this.store.rentalTenants.byId(id); }
  agreement(id: string): RentalAgreement | undefined { return this.store.rentalAgreements.byId(id); }
  payment(id: string): RentPayment | undefined { return this.store.rentPayments.byId(id); }

  unitsOf(propertyId: string): RentalUnit[] {
    return this.units().filter(u => u.property_id === propertyId).sort((a, b) => a.unit_code.localeCompare(b.unit_code, undefined, { numeric: true }));
  }

  /** Every agreement of a unit, newest first (history included). */
  agreementsOf(unitId: string): RentalAgreement[] {
    return this.agreements().filter(a => a.unit_id === unitId).sort((a, b) => b.start_date.localeCompare(a.start_date));
  }

  /** The unit's running agreement, or a draft if there is no running one. */
  currentAgreement(unitId: string): RentalAgreement | undefined {
    const list = this.agreementsOf(unitId);
    return list.find(a => a.status === 'active') ?? list.find(a => a.status === 'draft');
  }

  revisionsOf(agreementId: string) {
    return this.store.rentRevisions.items().filter(r => r.agreement_id === agreementId).sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  }

  tenantLinks(agreementId: string, on: IsoDate = todayIso()): TenantLinkView[] {
    const links = this.store.agreementTenants.items().filter(l => l.agreement_id === agreementId);
    const current = new Set(tenantsOn(links, on).map(l => l.id));
    return links
      .map(link => ({ link, tenant: this.tenant(link.tenant_id), current: current.has(link.id) }))
      .sort((a, b) => Number(b.current) - Number(a.current) || Number(b.link.is_primary) - Number(a.link.is_primary));
  }

  /** Agreements a tenant has been part of, newest first. */
  tenantHistory(tenantId: string): { link: AgreementTenant; agreement: RentalAgreement | undefined; unit: RentalUnit | undefined; property: RentalProperty | undefined }[] {
    return this.store.agreementTenants.items()
      .filter(l => l.tenant_id === tenantId)
      .sort((a, b) => b.occupancy_start.localeCompare(a.occupancy_start))
      .map(link => {
        const agreement = this.agreement(link.agreement_id);
        const unit = agreement ? this.unit(agreement.unit_id) : undefined;
        return { link, agreement, unit, property: unit ? this.property(unit.property_id) : undefined };
      });
  }

  duesOf(agreementId: string): RentDue[] {
    return this.store.rentDues.items().filter(d => d.agreement_id === agreementId).sort((a, b) => a.period_start.localeCompare(b.period_start));
  }

  dueViews(agreementId: string, today: IsoDate = todayIso()): DueView[] {
    const a = this.agreement(agreementId);
    const paid = this.paidMap();
    return this.duesOf(agreementId).map(due => {
      const total = dueTotal(due);
      const p = paid.get(due.id) ?? 0;
      return { due, total, paid: p, outstanding: Math.max(0, total - p), state: dueState(due, p, today, a?.grace_days ?? 0) };
    });
  }

  paymentsOf(agreementId: string): RentPayment[] {
    return this.store.rentPayments.items().filter(p => p.agreement_id === agreementId)
      .sort((a, b) => b.payment_date.localeCompare(a.payment_date) || b.created_at.localeCompare(a.created_at));
  }

  allocationsOfPayment(paymentId: string) {
    return liveAllocations(this.store.paymentAllocations.items()).filter(x => x.payment_id === paymentId);
  }

  balance(agreementId: string): AgreementBalance {
    const dues = this.duesOf(agreementId);
    const ids = new Set(dues.map(d => d.id));
    return agreementBalance(dues, this.store.paymentAllocations.items().filter(x => ids.has(x.due_id)), this.paymentsOf(agreementId));
  }

  shares(agreementId: string, total: Paise): TenantShare[] {
    const a = this.agreement(agreementId);
    if (!a) return [];
    return splitShares(total, a.responsibility_type, this.tenantLinks(agreementId).filter(t => t.current).map(t => t.link));
  }

  auditOf(agreementId: string) {
    return this.store.rentalAudit.items().filter(x => x.agreement_id === agreementId);
  }

  unitView(unitId: string): UnitView | undefined {
    const unit = this.unit(unitId);
    if (!unit) return undefined;
    const agreement = this.currentAgreement(unitId);
    return {
      unit,
      agreement,
      tenants: agreement ? this.tenantLinks(agreement.id).filter(t => t.current) : [],
      balance: agreement ? this.balance(agreement.id) : null,
    };
  }

  /** Dashboard figures for the month containing `today`. */
  readonly overview = computed(() => {
    const today = todayIso();
    const month = today.slice(0, 7);
    const paid = this.paidMap();
    const agreements = new Map(this.agreements().map(a => [a.id, a]));
    let expected = 0, collected = 0, outstanding = 0, overdue = 0;
    const attention: (DueView & { agreement: RentalAgreement })[] = [];
    for (const due of this.store.rentDues.items()) {
      const a = agreements.get(due.agreement_id);
      if (!a) continue;
      const total = dueTotal(due);
      const p = paid.get(due.id) ?? 0;
      const state = dueState(due, p, today, a.grace_days);
      if (due.due_date.slice(0, 7) === month) { expected += total; collected += Math.min(p, total); }
      outstanding += Math.max(0, total - p);
      if (state === 'overdue') overdue++;
      if (state === 'overdue' || state === 'due' || state === 'partial' || (state === 'upcoming' && due.due_date <= plusDays(today, 7))) {
        attention.push({ due, total, paid: p, outstanding: Math.max(0, total - p), state, agreement: a });
      }
    }
    attention.sort((x, y) => x.due.due_date.localeCompare(y.due.due_date));
    const units = this.units();
    const count = (s: RentalUnit['occupancy_status']) => units.filter(u => u.occupancy_status === s).length;
    const pending = this.store.rentPayments.items().filter(p => p.status === 'active' && p.verification === 'unverified');
    return {
      expected, collected, outstanding, overdue, attention,
      units: units.length, occupied: count('occupied'), vacant: count('vacant'), reserved: count('reserved'), maintenance: count('maintenance'),
      pending,
      rate: expected > 0 ? Math.round((collected / expected) * 100) : 0,
    };
  });

  /** Where a unit sits for display ("Green Villa · F2"). */
  unitLabel(unitId: string): string {
    const u = this.unit(unitId);
    if (!u) return 'Unit';
    const p = this.property(u.property_id);
    return p ? `${p.property_name} · ${u.unit_code}` : u.unit_code;
  }

  /** Primary (or first current) tenant's name for an agreement. */
  tenantNames(agreementId: string): string {
    const list = this.tenantLinks(agreementId).filter(t => t.current && t.tenant);
    if (!list.length) return 'No tenant';
    const first = list[0].tenant!.full_name;
    return list.length > 1 ? `${first} +${list.length - 1}` : first;
  }

  /** Everyone who was ever on an agreement (for past agreements, where nobody is current). */
  tenantNamesEver(agreementId: string): string {
    const names = this.tenantLinks(agreementId).map(t => t.tenant?.full_name).filter((n): n is string => !!n);
    if (!names.length) return 'No tenant';
    return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
  }

  // ------------------------------------------------------------------ properties, units, tenants

  saveProperty(id: string | null, row: NewRow<'rental_properties'>): Promise<RentalProperty> {
    return id ? this.store.rentalProperties.patch(id, row) : this.store.rentalProperties.add(row);
  }

  setPropertyArchived(id: string, archived: boolean): Promise<RentalProperty> {
    return this.store.rentalProperties.patch(id, { status: archived ? 'archived' : 'active', archived_at: archived ? new Date().toISOString() : null });
  }

  saveUnit(id: string | null, row: NewRow<'rental_units'>): Promise<RentalUnit> {
    return id ? this.store.rentalUnits.patch(id, row) : this.store.rentalUnits.add(row);
  }

  setUnitStatus(id: string, status: RentalUnit['occupancy_status']): Promise<RentalUnit> {
    return this.store.rentalUnits.patch(id, { occupancy_status: status });
  }

  saveTenant(id: string | null, row: NewRow<'rental_tenants'>): Promise<RentalTenant> {
    const clean = { ...row, id_proof_last4: row.id_proof_last4.replace(/\s/g, '').slice(-4) };
    return id ? this.store.rentalTenants.patch(id, clean) : this.store.rentalTenants.add(clean);
  }

  // ------------------------------------------------------------------ agreements

  /** A unit can have one running agreement at a time. */
  agreementBlocker(unitId: string, exceptId: string | null = null): string | null {
    const running = this.agreementsOf(unitId).find(a => a.status === 'active' && a.id !== exceptId);
    return running ? 'This unit already has a running agreement. End it first.' : null;
  }

  async createAgreement(row: NewRow<'rental_agreements'>, links: NewTenantLink[]): Promise<RentalAgreement> {
    const err = agreementError(row) ?? (row.status === 'active' ? this.agreementBlocker(row.unit_id) : null)
      ?? (row.responsibility_type === 'custom' ? customSplitError(row.monthly_rent, links) : null)
      ?? (links.length ? null : 'Add at least one tenant.');
    if (err) throw new Error(err);
    const a = await this.store.rentalAgreements.add(row);
    const linkRows: NewRow<'rental_agreement_tenants'>[] = links.map((l, i) => ({
      agreement_id: a.id, tenant_id: l.tenant_id, occupancy_start: row.start_date, occupancy_end: null,
      is_primary: links.some(x => x.is_primary) ? l.is_primary : i === 0, contact_permission: l.contact_permission,
      rent_share_amount: row.responsibility_type === 'custom' ? l.rent_share_amount : null,
      rent_share_bps: row.responsibility_type === 'custom' ? l.rent_share_bps : null, notes: '',
    }));
    this.store.agreementTenants.addSaved(await this.gw.insertMany('rental_agreement_tenants', linkRows));
    if (row.status === 'active') await this.setUnitStatus(row.unit_id, 'occupied');
    await this.audit(a.id, 'agreement', a.id, 'created', `Rent ${row.monthly_rent / 100}, from ${row.start_date}`);
    if (row.status === 'active') await this.generateDues();
    return a;
  }

  /** Changes terms. Dues already created keep their amounts; only new periods use the new terms. */
  async updateAgreement(id: string, patch: Partial<NewRow<'rental_agreements'>>): Promise<RentalAgreement> {
    const cur = this.agreement(id);
    if (!cur) throw new Error('That agreement no longer exists.');
    const next = { ...cur, ...patch };
    const err = agreementError(next) ?? (next.status === 'active' ? this.agreementBlocker(next.unit_id, id) : null);
    if (err) throw new Error(err);
    const saved = await this.store.rentalAgreements.patch(id, patch);
    if (cur.status === 'draft' && saved.status === 'active') {
      await this.setUnitStatus(saved.unit_id, 'occupied');
      await this.audit(id, 'agreement', id, 'activated', '');
    } else {
      await this.audit(id, 'agreement', id, 'updated', Object.keys(patch).join(', '));
    }
    await this.generateDues();
    return saved;
  }

  async reviseRent(agreementId: string, effective: IsoDate, rent: Paise, note: string): Promise<void> {
    if (!(rent > 0)) throw new Error('Enter the new rent.');
    const a = this.agreement(agreementId);
    if (a && effective < a.start_date) throw new Error('A revision cannot start before the agreement.');
    const r = await this.store.rentRevisions.add({ agreement_id: agreementId, effective_date: effective, monthly_rent: rent, note });
    await this.audit(agreementId, 'revision', r.id, 'rent revised', `${rent / 100} from ${effective}`);
  }

  /**
   * Ends an agreement on a date: tenants move out, the unit becomes vacant, and unpaid dues for
   * periods after that date are cancelled. Records stay for history.
   */
  async endAgreement(id: string, endedOn: IsoDate, reason: string): Promise<void> {
    const a = this.agreement(id);
    if (!a) throw new Error('That agreement no longer exists.');
    if (endedOn < a.start_date) throw new Error('The end date is before the start date.');
    await this.store.rentalAgreements.patch(id, { status: 'ended', ended_on: endedOn, end_reason: reason });
    for (const t of this.tenantLinks(id, endedOn)) {
      if (!t.link.occupancy_end || t.link.occupancy_end > endedOn) await this.store.agreementTenants.patch(t.link.id, { occupancy_end: endedOn });
    }
    for (const v of this.dueViews(id)) {
      if (v.due.status === 'open' && v.due.period_start > endedOn && v.paid === 0) {
        await this.store.rentDues.patch(v.due.id, { status: 'cancelled', notes: 'Agreement ended' });
      }
    }
    if (this.unit(a.unit_id)?.occupancy_status === 'occupied') await this.setUnitStatus(a.unit_id, 'vacant');
    await this.audit(id, 'agreement', id, 'ended', `${endedOn}${reason ? ' · ' + reason : ''}`);
  }

  async addTenant(agreementId: string, link: NewTenantLink, from: IsoDate): Promise<void> {
    if (this.tenantLinks(agreementId, from).some(t => t.current && t.link.tenant_id === link.tenant_id)) throw new Error('This tenant is already on the agreement.');
    const saved = await this.store.agreementTenants.add({
      agreement_id: agreementId, tenant_id: link.tenant_id, occupancy_start: from, occupancy_end: null, is_primary: link.is_primary,
      contact_permission: link.contact_permission, rent_share_amount: link.rent_share_amount, rent_share_bps: link.rent_share_bps, notes: '',
    });
    await this.audit(agreementId, 'tenant', saved.id, 'tenant added', this.tenant(link.tenant_id)?.full_name ?? '');
  }

  /** The tenant leaves on a date; their record and payments stay. */
  async moveOut(linkId: string, on: IsoDate): Promise<void> {
    const l = this.store.agreementTenants.byId(linkId);
    if (!l) return;
    if (on < l.occupancy_start) throw new Error('Move-out is before move-in.');
    await this.store.agreementTenants.patch(linkId, { occupancy_end: on });
    await this.audit(l.agreement_id, 'tenant', linkId, 'tenant moved out', `${this.tenant(l.tenant_id)?.full_name ?? ''} on ${on}`);
  }

  async setShare(linkId: string, patch: Pick<AgreementTenant, 'rent_share_amount' | 'rent_share_bps'>): Promise<void> {
    await this.store.agreementTenants.patch(linkId, patch);
  }

  // ------------------------------------------------------------------ dues

  /**
   * Creates the dues that have come round for every running or ended agreement. Safe to call any
   * number of times: existing period keys are skipped here and, on the server, by the unique key.
   */
  generateDues(today: IsoDate = todayIso()): Promise<number> {
    this.generating ??= this.runGenerate(today).finally(() => (this.generating = null));
    return this.generating;
  }

  private async runGenerate(today: IsoDate): Promise<number> {
    const keys = new Set(this.store.rentDues.items().map(d => d.period_key));
    const rows: NewRow<'rental_rent_dues'>[] = [];
    for (const a of this.agreements()) {
      for (const p of missingPeriods(a, this.revisionsOf(a.id), keys, today)) {
        rows.push({
          agreement_id: a.id, period_key: p.key, period_start: p.start, period_end: p.end, due_date: p.due,
          rent_amount: p.rent, late_fee: 0, adjustment: 0, status: 'open', notes: p.partial ? 'Part period' : '',
        });
      }
    }
    if (!rows.length) return 0;
    const saved = await this.gw.insertMany('rental_rent_dues', rows, 'period_key');
    // The server may have skipped keys another device already created: reload to see them.
    await this.store.rentDues.load(true);
    // Advances already received cover the new dues.
    for (const id of new Set(rows.map(r => r.agreement_id))) await this.applyAdvance(id);
    return saved.length;
  }

  async setLateFee(dueId: string, fee: Paise): Promise<void> {
    const d = this.store.rentDues.byId(dueId);
    if (!d) return;
    await this.store.rentDues.patch(dueId, { late_fee: Math.max(0, fee) });
    await this.audit(d.agreement_id, 'due', dueId, 'late fee set', String(fee / 100));
    await this.applyAdvance(d.agreement_id);
  }

  async setAdjustment(dueId: string, adjustment: Paise, note: string): Promise<void> {
    const d = this.store.rentDues.byId(dueId);
    if (!d) return;
    await this.store.rentDues.patch(dueId, { adjustment, notes: note });
    await this.audit(d.agreement_id, 'due', dueId, 'adjusted', `${adjustment / 100}${note ? ' · ' + note : ''}`);
    await this.applyAdvance(d.agreement_id);
  }

  async waiveDue(dueId: string, waive: boolean): Promise<void> {
    const d = this.store.rentDues.byId(dueId);
    if (!d) return;
    if (waive && (this.paidMap().get(dueId) ?? 0) > 0) throw new Error('Part of this rent is paid. Reverse or move that payment first.');
    await this.store.rentDues.patch(dueId, { status: waive ? 'waived' : 'open' });
    await this.audit(d.agreement_id, 'due', dueId, waive ? 'waived' : 'reopened', d.period_start);
    if (!waive) await this.applyAdvance(d.agreement_id);
  }

  // ------------------------------------------------------------------ payments

  /**
   * Records rent received. Manual entries count at once and go to the oldest unpaid dues.
   * UPI / bank references wait as "unverified" until the owner checks their own bank or UPI app.
   */
  async recordPayment(input: PaymentInput): Promise<RentPayment> {
    const err = paymentError(input);
    if (err) throw new Error(err);
    const reference = input.entry_type === 'reference';
    const p = await this.store.rentPayments.add({
      ...input, txn_reference: input.txn_reference.trim(),
      verification: reference ? 'unverified' : 'verified', verified_at: reference ? null : new Date().toISOString(),
      status: 'active', reversed_at: null, reversal_reason: '',
    });
    await this.audit(p.agreement_id, 'payment', p.id, 'recorded', `${p.amount / 100} by ${p.payment_mode}${reference ? ' (to verify)' : ''}`);
    if (!reference) await this.applyAdvance(p.agreement_id);
    return p;
  }

  async verifyPayment(id: string): Promise<void> {
    const p = this.payment(id);
    if (!p || p.status !== 'active') return;
    await this.store.rentPayments.patch(id, { verification: 'verified', verified_at: new Date().toISOString() });
    await this.audit(p.agreement_id, 'payment', id, 'verified by owner', p.txn_reference);
    await this.applyAdvance(p.agreement_id);
  }

  async rejectPayment(id: string, reason: string): Promise<void> {
    const p = this.payment(id);
    if (!p) return;
    await this.releaseAllocations(id);
    await this.store.rentPayments.patch(id, { verification: 'rejected', verified_at: new Date().toISOString(), reversal_reason: reason });
    await this.audit(p.agreement_id, 'payment', id, 'rejected', reason);
  }

  /** Undoes a payment (entered by mistake, bounced): its allocations are reversed, the record stays. */
  async reversePayment(id: string, reason: string): Promise<void> {
    const p = this.payment(id);
    if (!p || p.status === 'reversed') return;
    await this.releaseAllocations(id);
    await this.store.rentPayments.patch(id, { status: 'reversed', reversed_at: new Date().toISOString(), reversal_reason: reason });
    await this.audit(p.agreement_id, 'payment', id, 'reversed', `${p.amount / 100}${reason ? ' · ' + reason : ''}`);
    // Other advances may now cover what this payment had paid.
    await this.applyAdvance(p.agreement_id);
  }

  private async releaseAllocations(paymentId: string): Promise<void> {
    const now = new Date().toISOString();
    for (const x of this.allocationsOfPayment(paymentId)) await this.store.paymentAllocations.patch(x.id, { reversed_at: now });
  }

  /**
   * Puts any unallocated money of counted payments (oldest payment first) towards unpaid dues
   * (oldest due first). Allocations only ever add up to what a payment brought in.
   */
  applyAdvance(agreementId: string): Promise<void> {
    // One at a time, so two calls never pay the same due twice.
    const run = this.advanceQueue.then(() => this.runAdvance(agreementId));
    this.advanceQueue = run.catch(() => undefined);
    return run;
  }

  private async runAdvance(agreementId: string): Promise<void> {
    const payments = this.paymentsOf(agreementId).filter(paymentCounts).sort((a, b) => a.payment_date.localeCompare(b.payment_date) || a.created_at.localeCompare(b.created_at));
    if (!payments.length) return;
    const used = allocatedByPayment(this.store.paymentAllocations.items());
    const open = this.dueViews(agreementId).filter(v => v.due.status === 'open' && v.outstanding > 0)
      .map(v => ({ id: v.due.id, due_date: v.due.due_date, outstanding: v.outstanding }));
    const rows: NewRow<'rental_payment_allocations'>[] = [];
    for (const p of payments) {
      const free = p.amount - (used.get(p.id) ?? 0);
      if (free <= 0 || !open.some(d => d.outstanding > 0)) continue;
      const { allocations } = allocatePayment(free, open);
      for (const x of allocations) {
        rows.push({ payment_id: p.id, due_id: x.due_id, amount: x.amount, reversed_at: null });
        const d = open.find(o => o.id === x.due_id)!;
        d.outstanding -= x.amount;
      }
    }
    if (rows.length) this.store.paymentAllocations.addSaved(await this.gw.insertMany('rental_payment_allocations', rows));
  }

  // ------------------------------------------------------------------ audit

  private async audit(agreementId: string | null, entity: string, entityId: string | null, action: string, detail: string): Promise<void> {
    await this.store.rentalAudit.add({ agreement_id: agreementId, entity, entity_id: entityId, action, detail }).catch(() => undefined);
  }
}
