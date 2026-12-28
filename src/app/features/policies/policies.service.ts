import { computed, inject, Injectable, signal } from '@angular/core';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { daysBetween, fromIsoDate } from '../../shared/domain/dates';
import { EmiRow, emiHistory, nextEmiDate, paidPercent, remainingInstallments } from '../../shared/domain/loan-math';
import { findPaymentCandidates, loanTarget, matchesLoanAccount, matchesLoanEmi, policyTarget, premiumSchedule } from '../../shared/domain/policy-schedule';
import { providerTokens } from '../../shared/domain/payment-matching';
import { DataError } from '../../core/data/data-gateway';
import { SecureStore } from '../../core/native/secure-storage';

/** Transactions the user removed from a loan: never matched to a loan again by account number. */
const LOAN_EXCLUDED_KEY = 'loan.excluded';
/** Loan types the server did not accept yet, kept on this phone: loan id → type. */
const LOAN_TYPES_KEY = 'loan.types';
import { InsurancePolicy, Loan, LoanSplit, LoanType, NewRow, Paise, Subscription, Transaction } from '../../shared/models/domain';

export interface PolicyDraft {
  insurer: string;
  policy_type: InsurancePolicy['policy_type'];
  plan_name: string;
  policy_no_last4: string | null;
  sum_insured: Paise;
  premium: Paise;
  premium_frequency: InsurancePolicy['premium_frequency'];
  renewal_date: string | null;
  nominee_name: string | null;
}

export interface ExtractResult {
  status: 'needs_review' | 'failed';
  draft: PolicyDraft | null;
  confidence: number;
}

export function monthlyCost(s: Subscription): Paise {
  switch (s.cycle) {
    case 'weekly':
      return Math.round((s.amount * 52) / 12);
    case 'monthly':
      return s.amount;
    case 'quarterly':
      return Math.round(s.amount / 3);
    case 'yearly':
      return Math.round(s.amount / 12);
  }
}

@Injectable({ providedIn: 'root' })
export class PoliciesService {
  private readonly store = inject(DataStore);
  private readonly gateway = inject(DataGateway);

  readonly policies = computed(() => this.store.policies.items().filter((p) => p.status !== 'rejected'));
  /** Loan types saved on this phone while the server did not accept them yet (see typeFallback). */
  private readonly typeOverrides = signal<Readonly<Record<string, LoanType>>>({});
  readonly loans = computed(() => {
    const o = this.typeOverrides();
    return this.store.loans.items().filter((l) => l.status !== 'rejected').map((l) => (o[l.id] && l.loan_type === 'other' ? { ...l, loan_type: o[l.id] } : l));
  });

  /** Loans grouped by lender (e.g. Tata Capital: home loan, loan against property, insurance loan). */
  readonly loanGroups = computed(() => {
    const groups = new Map<string, { lender: string; loans: Loan[]; monthlyEmi: Paise; outstanding: Paise }>();
    for (const l of this.loans()) {
      const key = providerTokens(l.lender).join(' ') || l.lender.toLowerCase();
      const g = groups.get(key) ?? { lender: l.lender, loans: [], monthlyEmi: 0, outstanding: 0 };
      g.loans.push(l);
      g.monthlyEmi += l.emi_amount;
      g.outstanding += l.outstanding;
      groups.set(key, g);
    }
    return [...groups.values()];
  });

  /** Other loans from the same lender. */
  sameLender(l: Loan): Loan[] {
    return this.loanGroups().find((g) => g.loans.some((x) => x.id === l.id))?.loans.filter((x) => x.id !== l.id) ?? [];
  }
  readonly subscriptions = computed(() => this.store.subscriptions.items().filter((s) => s.status !== 'rejected'));
  readonly loading = computed(() => this.store.policies.loading() || this.store.loans.loading());

  readonly totalOutstanding = computed(() => this.loans().reduce((s, l) => s + l.outstanding, 0));
  readonly monthlyEmi = computed(() => this.loans().reduce((s, l) => s + l.emi_amount, 0));
  readonly subscriptionMonthly = computed(() => this.subscriptions().filter((s) => s.active && s.status === 'confirmed').reduce((t, s) => t + monthlyCost(s), 0));
  readonly subscriptionYearly = computed(() => this.subscriptionMonthly() * 12);

  async load(force = false) {
    await Promise.all([
      this.store.policies.load(force),
      this.store.loans.load(force),
      this.store.subscriptions.load(force),
      this.store.transactions.load(force),
      this.store.messages.load(force),
      this.store.bankAccounts.load(force),
      this.loadExcluded(),
      this.loadOverrides(),
      this.store.emiPayments.load(force),
    ]);
    await this.autoLinkLoans().catch(() => 0);
  }

  // ---- loan transactions matched by loan account number

  private readonly excluded = signal<ReadonlySet<string>>(new Set());
  private excludedLoaded = false;

  private async loadExcluded(): Promise<void> {
    if (this.excludedLoaded) return;
    this.excludedLoaded = true;
    try {
      this.excluded.set(new Set(JSON.parse((await SecureStore.get({ key: LOAN_EXCLUDED_KEY })).value ?? '[]') as string[]));
    } catch {
      /* first run */
    }
  }

  private readonly ownLast4 = computed(() => new Map(this.store.bankAccounts.items().map((a) => [a.id, a.last4] as const)));

  /** Unlinked transactions (debits and credits) whose text names the loan's account number, per loan id. */
  private readonly accountMatches = computed(() => {
    const out = new Map<string, Transaction[]>();
    const loans = this.loans().filter((l) => l.account_last4 || (l.account_number ?? '').length >= 4);
    const emiLoans = this.loans().filter((l) => l.emi_amount > 0 && l.lender.trim());
    if (!loans.length && !emiLoans.length) return out;
    const ex = this.excluded();
    const msgs = this.messageMap();
    const own = this.ownLast4();
    for (const t of this.store.transactions.items()) {
      if (t.status === 'rejected' || t.deleted_at || t.linked_loan_id || t.linked_policy_id || ex.has(t.id)) continue;
      const m = t.source_message_id ? msgs.get(t.source_message_id) : undefined;
      const ownL4 = t.bank_account_id ? (own.get(t.bank_account_id) ?? null) : null;
      let hits = loans.filter((l) => matchesLoanAccount(l, t, m, ownL4));
      // No loan account in the SMS (e.g. "ACH D- TATACAPITAL…"): lender name + exact EMI amount.
      if (!hits.length) hits = emiLoans.filter((l) => matchesLoanEmi(l, t, m));
      if (hits.length === 1) out.set(hits[0].id, [...(out.get(hits[0].id) ?? []), t]);
    }
    return out;
  });

  /**
   * Every transaction for this loan, newest first: payments linked to it plus any debit or
   * credit whose SMS / note names the loan account number (EMIs, part-payments, disbursals, refunds).
   */
  loanTransactions(loanId: string): Transaction[] {
    const linked = this.store.transactions.items().filter((t) => t.linked_loan_id === loanId && t.status !== 'rejected' && !t.deleted_at);
    return [...linked, ...(this.accountMatches().get(loanId) ?? [])].sort((a, b) => b.txn_at.localeCompare(a.txn_at));
  }

  /** The user's paid / not-paid marks for a loan, by instalment number. */
  private readonly marksByLoan = computed(() => {
    const out = new Map<string, Map<number, boolean>>();
    for (const p of this.store.emiPayments.items()) {
      if (p.deleted_at) continue;
      const m = out.get(p.loan_id) ?? new Map<number, boolean>();
      m.set(p.installment_no, p.paid);
      out.set(p.loan_id, m);
    }
    return out;
  });

  /** EMI deduction status (newest first) from this loan's debits and the user's own marks. */
  emiRows(l: Loan, count = 6): EmiRow[] {
    return emiHistory(l, this.loanTransactions(l.id).filter((t) => t.direction === 'debit'), new Date(), count, this.marksByLoan().get(l.id));
  }

  /**
   * "Mark paid" (true) / "Mark not paid" (false) for one EMI, saved to the account so every
   * screen and phone agrees; null removes the mark and goes back to what the bank SMS show.
   */
  async setEmiPaid(l: Loan, row: EmiRow, paid: boolean | null): Promise<void> {
    const existing = this.store.emiPayments.items().find((p) => p.loan_id === l.id && p.installment_no === row.no && !p.deleted_at);
    if (paid === null) {
      if (existing) {
        await this.gateway.deleteRow('emi_payments', existing.id);
        await this.store.emiPayments.load(true);
      }
      return;
    }
    if (existing) await this.store.emiPayments.patch(existing.id, { paid });
    else await this.store.emiPayments.add({ loan_id: l.id, installment_no: row.no, due_date: row.date, amount: Math.max(1, row.amount), transaction_id: null, paid });
  }

  /** The latest EMI that is due or past (or the first upcoming one for a new loan). */
  latestEmi(l: Loan): EmiRow | null {
    const rows = this.emiRows(l, 2);
    return rows.find((r) => r.state !== 'upcoming') ?? rows[0] ?? null;
  }

  private autoLinking = false;

  /** Saves the loan link on debits matched by account number, so EMI counts and the calendar see them. */
  async autoLinkLoans(): Promise<number> {
    if (this.autoLinking) return 0;
    this.autoLinking = true;
    let n = 0;
    try {
      for (const [loanId, txns] of this.accountMatches()) {
        for (const t of txns.filter((x) => x.direction === 'debit')) {
          await this.store.transactions.patch(t.id, { linked_loan_id: loanId });
          n++;
        }
      }
    } finally {
      this.autoLinking = false;
    }
    return n;
  }

  private readonly messageMap = computed(() => new Map(this.store.messages.items().map((m) => [m.id, m])));
  private readonly liveDebits = computed(() => this.store.transactions.items().filter((t) => t.direction === 'debit' && t.status !== 'rejected' && !t.deleted_at));

  /** Expense transactions linked to this policy (newest first). Policies never have income. */
  policyPayments(policyId: string): Transaction[] {
    return this.liveDebits()
      .filter((t) => t.linked_policy_id === policyId)
      .sort((a, b) => b.txn_at.localeCompare(a.txn_at));
  }

  loanPayments(loanId: string): Transaction[] {
    return this.liveDebits()
      .filter((t) => t.linked_loan_id === loanId)
      .sort((a, b) => b.txn_at.localeCompare(a.txn_at));
  }

  policySuggestions(p: InsurancePolicy) {
    return findPaymentCandidates(policyTarget(p), this.store.transactions.items(), this.messageMap());
  }

  loanSuggestions(l: Loan) {
    return findPaymentCandidates(loanTarget(l), this.store.transactions.items(), this.messageMap());
  }

  schedule(p: InsurancePolicy) {
    return premiumSchedule(p, this.policyPayments(p.id));
  }

  linkPayment(transactionId: string, to: { policyId?: string; loanId?: string }) {
    return this.store.transactions.patch(transactionId, { linked_policy_id: to.policyId ?? null, linked_loan_id: to.loanId ?? null });
  }

  /** Removes a payment from its policy / loan; it is never matched to a loan by account number again. */
  async unlinkPayment(transactionId: string) {
    const next = new Set(this.excluded());
    next.add(transactionId);
    this.excluded.set(next);
    await SecureStore.set({ key: LOAN_EXCLUDED_KEY, value: JSON.stringify([...next].slice(-1000)) }).catch(() => undefined);
    const t = this.store.transactions.byId(transactionId);
    if (t && !t.linked_loan_id && !t.linked_policy_id) return t;
    return this.store.transactions.patch(transactionId, { linked_policy_id: null, linked_loan_id: null });
  }

  isActive(p: InsurancePolicy, today = new Date()): boolean {
    return !p.expiry_date || daysBetween(today, fromIsoDate(p.expiry_date)) >= 0;
  }

  loanInfo(l: Loan) {
    return { next: nextEmiDate(l), remaining: remainingInstallments(l), paidPct: paidPercent(l) };
  }

  addPolicy(row: NewRow<'insurance_policies'>) {
    return this.store.policies.add(row);
  }
  updatePolicy(id: string, patch: Partial<NewRow<'insurance_policies'>>) {
    return this.store.policies.patch(id, patch);
  }
  removePolicy(id: string) {
    return this.store.policies.remove(id);
  }

  async addLoan(row: NewRow<'loans'>) {
    try {
      return await this.store.loans.add(row);
    } catch (e) {
      if (!this.isNewType(row.loan_type, e)) throw e;
      const saved = await this.store.loans.add({ ...row, loan_type: 'other' });
      await this.setOverride(saved.id, row.loan_type);
      return saved;
    }
  }

  async updateLoan(id: string, patch: Partial<NewRow<'loans'>>) {
    try {
      const saved = await this.store.loans.patch(id, patch);
      if (patch.loan_type) await this.setOverride(id, null);
      return saved;
    } catch (e) {
      if (!patch.loan_type || !this.isNewType(patch.loan_type, e)) throw e;
      const saved = await this.store.loans.patch(id, { ...patch, loan_type: 'other' });
      await this.setOverride(id, patch.loan_type);
      return saved;
    }
  }

  /**
   * "Loan against property" / "Insurance loan" need the 2026-12-04 database migration. Until it
   * is applied the server refuses them: the loan is saved as "other" and its real type is kept
   * on this phone, so it still shows correctly.
   */
  private isNewType(type: LoanType, e: unknown): boolean {
    return (type === 'property' || type === 'insurance') && e instanceof DataError && e.code === 'validation';
  }

  private overridesLoaded = false;
  private async loadOverrides(): Promise<void> {
    if (this.overridesLoaded) return;
    this.overridesLoaded = true;
    try {
      this.typeOverrides.set(JSON.parse((await SecureStore.get({ key: LOAN_TYPES_KEY })).value ?? '{}') as Record<string, LoanType>);
    } catch {
      /* none */
    }
  }

  private async setOverride(id: string, type: LoanType | null): Promise<void> {
    await this.loadOverrides();
    const next = { ...this.typeOverrides() };
    if (type) next[id] = type;
    else delete next[id];
    this.typeOverrides.set(next);
    await SecureStore.set({ key: LOAN_TYPES_KEY, value: JSON.stringify(next) }).catch(() => undefined);
  }

  /** Saves how a loan is shared between people, payments included (null: not split any more). */
  async saveSplit(loanId: string, split: LoanSplit | null): Promise<void> {
    try {
      await this.store.loans.patch(loanId, { split });
    } catch (e) {
      // The column comes with the 2026-12-28 migration.
      if (e instanceof DataError && (e.cause as { code?: string } | undefined)?.code === 'PGRST204') {
        throw new DataError('Loan splitting is not switched on for the server yet. Nothing was saved.', 'server', e);
      }
      throw e;
    }
  }

  removeLoan(id: string) {
    return this.store.loans.remove(id);
  }

  addSubscription(row: NewRow<'subscriptions'>) {
    return this.store.subscriptions.add(row);
  }
  updateSubscription(id: string, patch: Partial<NewRow<'subscriptions'>>) {
    return this.store.subscriptions.patch(id, patch);
  }

  /**
   * Uploads a policy document to the private bucket and asks the `extract-policy`
   * Edge Function (OCR + Claude) for a draft. The draft is never saved until the user
   * reviews and confirms it.
   */
  async extractFromDocument(file: File, userId: string): Promise<{ result: ExtractResult; documentId: string }> {
    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) throw new Error('Upload a PDF, JPEG or PNG file.');
    if (file.size > 15 * 1024 * 1024) throw new Error('Policy documents must be 15 MB or smaller.');
    const ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : 'jpg';
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    await this.gateway.upload('policy-documents', path, file, file.type);
    const sha = await sha256Hex(file);
    const doc = await this.store.documents.add({
      bucket: 'policy-documents',
      storage_path: path,
      file_name: file.name,
      mime_type: file.type,
      size_bytes: file.size,
      sha256: sha,
      doc_type: 'policy',
      extraction_status: 'pending',
    });
    const result = await this.gateway.invoke<ExtractResult>('extract-policy', { document_id: doc.id });
    return { result, documentId: doc.id };
  }
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
