import { InsurancePolicy, Message } from '../models/domain';
import { findPaymentCandidates, loanTarget, maskNumber, policyTarget, premiumSchedule } from './policy-schedule';
import { loan, txn } from './testing/factories';

function policy(p: Partial<InsurancePolicy> = {}): InsurancePolicy {
  return {
    id: 'p1', user_id: 'u1', created_at: '', updated_at: '', deleted_at: null,
    insurer: 'Life Insurance Corporation', policy_type: 'lic', plan_name: 'Jeevan Anand', policy_no_last4: '8756', policy_number: '915234878756',
    sum_insured: 500_000_00, premium: 24_000_00, premium_frequency: 'yearly',
    start_date: '2020-03-12', expiry_date: null, renewal_date: null, maturity_date: '2041-03-12', premium_end_date: '2035-03-12',
    nominee_name: null, status: 'confirmed', ...p,
  };
}

describe('premium schedule', () => {
  const today = new Date(2026, 10, 30); // 30 Nov 2026

  it('counts paid, due and remaining premiums for a savings policy', () => {
    const s = premiumSchedule(policy(), [], today)!;
    expect(s.total).toBe(15); // 2020..2034 yearly
    expect(s.dueSoFar).toBe(7); // 2020..2026
    expect(s.remaining).toBe(8);
    expect(s.nextDue).toBe('2027-03-12');
    expect(s.totalPayable).toBe(15 * 24_000_00);
    expect(s.status).toBe('active');
    expect(s.monthsToMaturity).toBe(171);
  });

  it('flags missed premiums once payments are being tracked', () => {
    const pays = Array.from({ length: 5 }, (_, i) => txn({ amount: 24_000_00, txn_at: `202${i}-03-12T10:00:00Z` }));
    const s = premiumSchedule(policy(), pays, today)!;
    expect(s.paid).toBe(5);
    expect(s.missed).toBe(2);
    expect(s.status).toBe('overdue');
    expect(s.pendingAmount).toBe((8 + 2) * 24_000_00);
  });

  it('knows when premiums are complete and when the policy has matured', () => {
    expect(premiumSchedule(policy({ premium_end_date: '2025-03-12' }), [], today)!.status).toBe('premiums_complete');
    expect(premiumSchedule(policy({ maturity_date: '2026-03-12', premium_end_date: null }), [], today)!.status).toBe('matured');
  });

  it('monthly premiums and renewable cover', () => {
    expect(premiumSchedule(policy({ premium_frequency: 'monthly', start_date: '2026-01-05', premium_end_date: '2027-01-05' }), [], today)!.total).toBe(12);
    expect(premiumSchedule(policy({ start_date: null }), [], today)).toBeNull();
    expect(premiumSchedule(policy({ policy_type: 'health', maturity_date: null, premium_end_date: null, expiry_date: null }), [], today)).toBeNull();
  });

  it('masks numbers to the last 4', () => {
    expect(maskNumber('8756')).toBe('•••• 8756');
    expect(maskNumber(null)).toBe('—');
  });
});

describe('policy / loan payment matching', () => {
  const msg = (id: string, snippet: string): Message => ({ id, user_id: 'u1', created_at: '', updated_at: '', deleted_at: null, connected_account_id: null, channel: 'sms', external_id: id, sender: 'HDFCBK', subject: '', snippet, received_at: '', category: 'banking', category_source: 'rule', confidence: null, is_important: false, is_read: false, is_archived: false });

  it('finds premium payments by amount + insurer or policy number, debits only', () => {
    const list = [
      txn({ id: 'a', amount: 24_000_00, counterparty: 'LIC OF INDIA', direction: 'debit' }),
      txn({ id: 'b', amount: 24_000_00, counterparty: 'Some shop', direction: 'debit', source_message_id: 'm1' }),
      txn({ id: 'c', amount: 24_000_00, counterparty: 'LIC refund', direction: 'credit' }),
      txn({ id: 'd', amount: 24_000_00, counterparty: 'Grocery', direction: 'debit' }),
      txn({ id: 'e', amount: 24_000_00, counterparty: 'LIC', direction: 'debit', linked_policy_id: 'other' }),
    ];
    const messages = new Map([['m1', msg('m1', 'Rs 24000 debited towards premium for policy 915234878756')]]);
    const ids = findPaymentCandidates(policyTarget(policy({ insurer: 'LIC' })), list, messages).map((c) => c.transaction.id);
    expect(ids).toContain('a');
    expect(ids).toContain('b');
    expect(ids).not.toContain('c'); // never income
    expect(ids).not.toContain('d'); // amount alone is not enough
    expect(ids).not.toContain('e'); // already linked
  });

  it('finds EMI payments for a loan', () => {
    const l = loan({ lender: 'HDFC Bank', emi_amount: 43_000_00, account_last4: '0123' });
    const list = [txn({ id: 'x', amount: 43_000_00, counterparty: 'HDFC BANK LOAN EMI', direction: 'debit' }), txn({ id: 'y', amount: 999_00, counterparty: 'HDFC Bank', direction: 'debit' })];
    expect(findPaymentCandidates(loanTarget(l), list).map((c) => c.transaction.id)).toEqual(['x']);
  });
});
