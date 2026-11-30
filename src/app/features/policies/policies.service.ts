import { computed, inject, Injectable } from '@angular/core';
import { DataGateway } from '../../core/data/data-gateway';
import { DataStore } from '../../core/state/data-store';
import { daysBetween, fromIsoDate } from '../../shared/domain/dates';
import { nextEmiDate, paidPercent, remainingInstallments } from '../../shared/domain/loan-math';
import { findPaymentCandidates, loanTarget, policyTarget, premiumSchedule } from '../../shared/domain/policy-schedule';
import { InsurancePolicy, Loan, NewRow, Paise, Subscription, Transaction } from '../../shared/models/domain';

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
  readonly loans = computed(() => this.store.loans.items().filter((l) => l.status !== 'rejected'));
  readonly subscriptions = computed(() => this.store.subscriptions.items().filter((s) => s.status !== 'rejected'));
  readonly loading = computed(() => this.store.policies.loading() || this.store.loans.loading());

  readonly totalOutstanding = computed(() => this.loans().reduce((s, l) => s + l.outstanding, 0));
  readonly monthlyEmi = computed(() => this.loans().reduce((s, l) => s + l.emi_amount, 0));
  readonly subscriptionMonthly = computed(() => this.subscriptions().filter((s) => s.active && s.status === 'confirmed').reduce((t, s) => t + monthlyCost(s), 0));
  readonly subscriptionYearly = computed(() => this.subscriptionMonthly() * 12);

  load(force = false) {
    return Promise.all([
      this.store.policies.load(force),
      this.store.loans.load(force),
      this.store.subscriptions.load(force),
      this.store.transactions.load(force),
      this.store.messages.load(force),
    ]);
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

  unlinkPayment(transactionId: string) {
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

  addLoan(row: NewRow<'loans'>) {
    return this.store.loans.add(row);
  }
  updateLoan(id: string, patch: Partial<NewRow<'loans'>>) {
    return this.store.loans.patch(id, patch);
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
