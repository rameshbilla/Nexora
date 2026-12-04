import { canAutoMatch, findPaymentCandidates, providerTokens } from './payment-matching';
import { bill, txn } from './testing/factories';

describe('payment matching', () => {
  const b = bill({ provider: 'BSES Rajdhani Power Ltd', expected_amount: 1850_00, due_date: '2026-04-20', consumer_ref_last4: '3301' });

  it('tokenises provider names without filler words', () => {
    expect(providerTokens('BSES Rajdhani Power Ltd')).toEqual(['bses', 'rajdhani', 'power']);
  });

  it('auto-matches only with exact amount, provider name AND consumer number', () => {
    const good = txn({ amount: 1850_00, counterparty: 'BSES Rajdhani Power', description: 'CA 3301 electricity', txn_at: '2026-04-18T10:00:00Z' });
    const vague = txn({ amount: 1860_00, counterparty: 'Someone', txn_at: '2026-04-18T10:00:00Z' });
    const [first, second] = findPaymentCandidates(b, [vague, good]);
    expect(first.transaction.id).toBe(good.id);
    expect(canAutoMatch(b, first)).toBe(true);
    expect(canAutoMatch(b, second)).toBe(false);
  });

  it('asks the user when the consumer number is missing, even if amount and name match', () => {
    const named = txn({ amount: 1850_00, counterparty: 'BSES Rajdhani Power', txn_at: '2026-04-18T10:00:00Z' });
    const [c] = findPaymentCandidates(b, [named]);
    expect(c.score).toBeLessThan(90);
    expect(canAutoMatch(b, c)).toBe(false);
  });

  it('rejects credits, unconfirmed, self-transfers, wrong amounts and far dates', () => {
    const list = [
      txn({ amount: 1850_00, direction: 'credit' }),
      txn({ amount: 1850_00, status: 'suggested' }),
      txn({ amount: 1850_00, is_self_transfer: true }),
      txn({ amount: 2500_00, txn_at: '2026-04-18T10:00:00Z' }),
      txn({ amount: 1850_00, txn_at: '2026-03-01T10:00:00Z' }),
    ];
    expect(findPaymentCandidates(b, list)).toHaveLength(0);
  });

  it('does not auto-match an amount that is only close', () => {
    const near = txn({ amount: 1840_00, counterparty: 'BSES Rajdhani Power', txn_at: '2026-04-19T10:00:00Z' });
    const [c] = findPaymentCandidates(b, [near]);
    expect(c).toBeDefined();
    expect(canAutoMatch(b, c)).toBe(false);
  });
});

describe('payment matching with the bank message', () => {
  it('finds the provider and consumer number in the original SMS, so the bill auto-matches', () => {
    const cc = bill({ provider: 'HDFC Bank Credit Card', bill_type: 'credit_card', expected_amount: 12_500_00, due_date: '2026-12-10', consumer_ref_last4: '9001' });
    const t = txn({ amount: 12_500_00, counterparty: 'Debit', description: 'HDFC alert', txn_at: '2026-12-08T10:00:00Z', source_message_id: 'm1' });
    const sms = 'Rs.12,500.00 paid from A/c XX0522 to HDFC Credit Card XX9001 via NetBanking';
    const [c] = findPaymentCandidates(cc, [t], () => sms);
    expect(canAutoMatch(cc, c)).toBe(true);
  });
});
