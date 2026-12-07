import { duplicateCopies, transactionDedupeKey } from './dedupe';
import { txn } from './testing/factories';

describe('duplicateCopies', () => {
  it('sets aside a second copy with the same reference, keeping the categorised one', () => {
    const a = txn({ id: 'a', amount: 500_00, reference: '633612345678', created_at: '2026-12-01T10:00:00Z', txn_at: '2026-12-01T10:00:00Z' });
    const b = txn({ id: 'b', amount: 500_00, reference: '633612345678', category_id: 'c1', created_at: '2026-12-01T10:05:00Z', txn_at: '2026-12-01T10:01:00Z' });
    expect(duplicateCopies([a, b])).toEqual(['a']);
  });

  it('keeps payments with different or missing references, or other amounts', () => {
    const a = txn({ id: 'a', amount: 500_00, reference: '633612345678' });
    expect(duplicateCopies([a, txn({ id: 'b', amount: 500_00, reference: '633612345679' })])).toEqual([]);
    expect(duplicateCopies([a, txn({ id: 'c', amount: 600_00, reference: '633612345678' })])).toEqual([]);
    expect(duplicateCopies([txn({ id: 'd', amount: 500_00, reference: null }), txn({ id: 'e', amount: 500_00, reference: null })])).toEqual([]);
  });

  it('keeps two same-amount ATM withdrawals on one day that each came by SMS', () => {
    const a = txn({ id: 'a', source: 'sms', amount: 2000_00, counterparty: 'ATM', txn_at: '2026-12-01T05:00:00.000Z' });
    const b = txn({ id: 'b', source: 'sms', amount: 2000_00, counterparty: 'ATM', txn_at: '2026-12-01T05:04:00.000Z' });
    expect(duplicateCopies([a, b])).toEqual([]);
  });

  it('sets aside the e-mail copy of an SMS alert without a reference', () => {
    const sms = txn({ id: 's', source: 'sms', amount: 850_00, counterparty: 'Swiggy', txn_at: '2026-12-01T05:00:00.000Z', created_at: '2026-12-01T05:00:10Z' });
    const mail = txn({ id: 'm', source: 'email', amount: 850_00, counterparty: 'SWIGGY LTD', txn_at: '2026-12-01T05:02:00.000Z', created_at: '2026-12-01T05:03:00Z' });
    expect(duplicateCopies([sms, mail])).toEqual(['m']);
  });

  it('keeps copies through other channels when the time, payee or account differ', () => {
    const sms = txn({ id: 's', source: 'sms', amount: 850_00, counterparty: 'Swiggy', txn_at: '2026-12-01T05:00:00.000Z' });
    expect(duplicateCopies([sms, txn({ id: 'm', source: 'email', amount: 850_00, counterparty: 'Swiggy', txn_at: '2026-12-01T09:00:00.000Z' })])).toEqual([]);
    expect(duplicateCopies([sms, txn({ id: 'm', source: 'email', amount: 850_00, counterparty: 'Zomato', txn_at: '2026-12-01T05:01:00.000Z' })])).toEqual([]);
    expect(duplicateCopies([sms, txn({ id: 'm', source: 'email', amount: 850_00, counterparty: 'Swiggy', bank_account_id: 'a2', txn_at: '2026-12-01T05:01:00.000Z' })])).toEqual([]);
  });

  it('pairs each copy only once: two withdrawals each by SMS and e-mail leave two', () => {
    const rows = [
      txn({ id: 's1', source: 'sms', amount: 2000_00, counterparty: 'ATM', txn_at: '2026-12-01T05:00:00.000Z' }),
      txn({ id: 's2', source: 'sms', amount: 2000_00, counterparty: 'ATM', txn_at: '2026-12-01T05:05:00.000Z' }),
      txn({ id: 'm1', source: 'email', amount: 2000_00, counterparty: 'ATM', txn_at: '2026-12-01T05:01:00.000Z' }),
      txn({ id: 'm2', source: 'email', amount: 2000_00, counterparty: 'ATM', txn_at: '2026-12-01T05:06:00.000Z' }),
    ];
    expect(duplicateCopies(rows).sort()).toEqual(['m1', 'm2']);
  });
});

describe('transactionDedupeKey', () => {
  const base = { accountLast4: '4521', direction: 'debit' as const, amount: 2000_00, txnAt: '2026-12-01T05:00:00.000Z', reference: null };

  it('gives two alert messages for the same amount on one day different keys', () => {
    expect(transactionDedupeKey({ ...base, messageId: 'm1' })).not.toBe(transactionDedupeKey({ ...base, messageId: 'm2' }));
  });

  it('without a message, tells apart different times and payees', () => {
    expect(transactionDedupeKey(base)).not.toBe(transactionDedupeKey({ ...base, txnAt: '2026-12-01T07:30:00.000Z' }));
    expect(transactionDedupeKey({ ...base, counterparty: 'A' })).not.toBe(transactionDedupeKey({ ...base, counterparty: 'B' }));
  });

  it('a bank reference wins over the message', () => {
    expect(transactionDedupeKey({ ...base, reference: '412300011122', messageId: 'm1' })).toBe(transactionDedupeKey({ ...base, reference: '412300011122', messageId: 'm2' }));
  });
});
