import { BankAccount } from '../models/domain';
import { balanceSheet } from './summary';
import { txn } from './testing/factories';

const acct = (p: Partial<BankAccount>): BankAccount =>
  ({ id: 'a1', user_id: 'u1', created_at: '', updated_at: '', bank_name: 'HDFC Bank', account_type: 'savings', last4: '0522', nickname: null, is_own: true, credit_limit: null, opening_balance: 0, ...p }) as BankAccount;

describe('balanceSheet', () => {
  const sav = acct({ id: 'sav', opening_balance: 10_000_00 });
  const cc = acct({ id: 'cc', account_type: 'credit_card', last4: '9001', opening_balance: 0 });

  it('adds bank accounts, deducts their expenses and leaves credit cards out', () => {
    const txns = [
      txn({ id: 't1', bank_account_id: 'sav', direction: 'debit', amount: 2_000_00 }),
      txn({ id: 't2', bank_account_id: 'sav', direction: 'credit', amount: 5_000_00 }),
      txn({ id: 't3', bank_account_id: 'cc', direction: 'debit', amount: 9_999_00 }),
      txn({ id: 't4', bank_account_id: 'sav', direction: 'debit', amount: 1_00, status: 'rejected' }),
    ];
    const s = balanceSheet([sav, cc], txns, () => null);
    expect(s.rows.map((r) => r.account.id)).toEqual(['sav']);
    expect(s.total).toBe(13_000_00);
  });

  it('starts from the balance the bank last quoted and applies later movements', () => {
    const txns = [
      txn({ id: 'old', bank_account_id: 'sav', direction: 'debit', amount: 50_00, txn_at: '2026-12-01T09:00:00Z' }),
      txn({ id: 'q', bank_account_id: 'sav', direction: 'debit', amount: 500_00, txn_at: '2026-12-02T10:00:00Z' }),
      txn({ id: 'new', bank_account_id: 'sav', direction: 'debit', amount: 300_00, txn_at: '2026-12-03T10:00:00Z' }),
    ];
    const s = balanceSheet([sav], txns, () => ({ balance: 7_000_00, at: '2026-12-02T10:00:00Z', txnId: 'q' }));
    expect(s.rows[0].source).toBe('alert');
    expect(s.total).toBe(6_700_00);
  });

  it('reports alerts not linked to an account apart (not in the total), and counts one quote shared by a debit card and its account once', () => {
    const dc = acct({ id: 'dc', account_type: 'debit_card', last4: '4455' });
    const quote = { balance: 5_000_00, at: '2026-12-02T10:00:00Z', txnId: 'x' };
    const s = balanceSheet([sav, dc], [txn({ id: 'u', bank_account_id: null, direction: 'debit', amount: 100_00 })], () => quote);
    expect(s.unlinked).toBe(-100_00);
    expect(s.total).toBe(5_000_00);
  });
});
