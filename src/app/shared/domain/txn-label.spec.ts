import { Message } from '../models/domain';
import { detectBank, describeTransaction } from './txn-label';
import { txn } from './testing/factories';

const msg = (sender: string, snippet: string): Message => ({
  id: 'm', user_id: 'u', created_at: '', updated_at: '', deleted_at: null, connected_account_id: null, channel: 'sms', external_id: 'x',
  sender, subject: '', snippet, received_at: '', category: 'banking', category_source: 'rule', confidence: null, is_important: false, is_read: false, is_archived: false,
});

describe('transaction labels', () => {
  it('uses a real payee name as is', () => {
    expect(describeTransaction(txn({ direction: 'debit', counterparty: 'Swiggy' }), null, null).label).toBe('Debited to Swiggy');
    expect(describeTransaction(txn({ direction: 'credit', counterparty: 'Amit Kumar' }), null, null).label).toBe('Credited from Amit Kumar');
  });

  it('finds the other party in the original message when the payee is generic', () => {
    const d = describeTransaction(txn({ direction: 'debit', counterparty: 'Debit', channel: 'upi' }), msg('HDFCBK', 'Sent Rs.500.00 From HDFC Bank A/C x4521 To swiggy@icici On 12/11/26 Ref 6315'), null);
    expect(d.label).toBe('Debited to swiggy@icici');
    expect(d.bank?.short).toBe('HDFC');
  });

  it('reads SBI "trf to NAME" and other-account credits', () => {
    expect(describeTransaction(txn({ direction: 'debit', counterparty: 'Debit' }), msg('SBIUPI', 'Dear UPI user A/C X1234 debited by 50.0 on date 12Nov26 trf to SURESH STORES Refno 6315'), null).label).toBe('Debited to Suresh Stores');
    const c = describeTransaction(txn({ direction: 'credit', counterparty: 'Credit' }), msg('ICICIB', 'Rs 2,000 credited to your A/c XX1234 from A/c XX9876 on 12-11-26 IMPS Ref 1234'), null);
    expect(c.label).toBe('Credited from A/c ••9876');
    expect(c.bank?.short).toBe('ICICI');
  });

  it('falls back to Other, and labels ATM and own transfers', () => {
    expect(describeTransaction(txn({ direction: 'credit', counterparty: 'Credit' }), null, null).label).toBe('Credited from Other');
    expect(describeTransaction(txn({ direction: 'debit', counterparty: 'Debit', channel: 'atm' }), null, null).label).toBe('Cash withdrawn at ATM');
    expect(describeTransaction(txn({ direction: 'debit', counterparty: 'Credit', is_self_transfer: true }), null, null).label).toBe('Transferred to your account');
  });

  it('detects banks from sender ids and names', () => {
    expect(detectBank('VM-KOTAKB')?.key).toBe('kotak');
    expect(detectBank('SBI Card')?.key).toBe('sbicard');
    expect(detectBank('State Bank of India')?.key).toBe('sbi');
    expect(detectBank('some shop')).toBeNull();
  });
});
