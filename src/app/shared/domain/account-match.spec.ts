import { BankAccount } from '../models/domain';
import { matchAccount, mentionsHolder } from './account-match';
import { parseBankAlert } from './bank-alert-parser';

function acct(p: Partial<BankAccount>): BankAccount {
  return {
    id: 'x', user_id: 'u1', created_at: '', updated_at: '', bank_name: 'HDFC Bank', account_type: 'savings', last4: '0000',
    nickname: null, is_own: true, credit_limit: null, opening_balance: 0, account_last4: null, holder_name: null, ...p,
  };
}

const hdfcDebit = acct({ id: 'dc', account_type: 'debit_card', last4: '7788', account_last4: '4521', holder_name: 'RAMESH BILLA' });
const iciciCredit = acct({ id: 'cc', bank_name: 'ICICI Bank', account_type: 'credit_card', last4: '9001' });
const sbiSavings = acct({ id: 'sb', bank_name: 'SBI', account_type: 'savings', last4: '3344' });

function match(text: string, accounts: BankAccount[], sender: string | null = null) {
  const p = parseBankAlert(text, new Date(2026, 10, 20))!;
  return matchAccount({ accountLast4: p.accountLast4, bank: p.bank, text, sender }, accounts)?.id ?? null;
}

describe('matching alerts to accounts and cards', () => {
  const all = [hdfcDebit, iciciCredit, sbiSavings];

  it('uses the card number for card spends', () => {
    expect(match('Rs 499 spent on HDFC Bank Card x7788 at AMAZON on 20-11-26', all)).toBe('dc');
    expect(match('INR 2,000 spent on ICICI Bank Card XX9001 at Decathlon', all)).toBe('cc');
  });

  it('matches the linked bank account number to the debit card (UPI / NEFT / IMPS)', () => {
    expect(match('Rs.1,200.00 debited from A/c XX4521 on 20-11-26 to VPA swiggy@icici. UPI Ref 123456789012', all, 'VM-HDFCBK')).toBe('dc');
    expect(match('Rs 15,000 credited to A/c XX4521 by NEFT from ACME PAYROLL', all, 'AD-HDFCBK')).toBe('dc');
  });

  it('matches a plain bank account by its own last 4', () => {
    expect(match('Your A/C XXXXX3344 debited by Rs 250 on 20Nov26 trf to SURESH', all, 'SBIINB')).toBe('sb');
  });

  it('uses bank and holder name for UPI alerts without digits, never guessing a credit card', () => {
    expect(match('Sent Rs.300.00 from HDFC Bank to RAMU STORES on 20-11-26 UPI Ref 334455667788', all, 'VM-HDFCBK')).toBe('dc');
    const twoHdfc = [hdfcDebit, acct({ id: 'sv2', account_type: 'savings', last4: '1111', holder_name: 'LAKSHMI DEVI' })];
    expect(match('Dear RAMESH BILLA, Rs.300 debited via UPI to RAMU STORES. -HDFC Bank', twoHdfc, 'HDFCBK')).toBe('dc');
    expect(match('Rs 300 sent via UPI to RAMU on 20-11-26. -ICICI Bank', all, 'ICICIB')).toBeNull();
  });

  it('finds the holder name in alert text', () => {
    expect(mentionsHolder('Dear Ramesh Billa, your a/c', 'RAMESH BILLA')).toBe(true);
    expect(mentionsHolder('Dear Customer', 'RAMESH BILLA')).toBe(false);
  });
});

describe('balance in alerts', () => {
  it('reads Avl Bal without mistaking it for the amount', () => {
    const p = parseBankAlert('Rs.649.00 debited from A/c XX4521 on 20-11-26 for NETFLIX. Avl Bal Rs 12,345.50', new Date(2026, 10, 20))!;
    expect(p.amount).toBe(649_00);
    expect(p.balance).toBe(12_345_50);
    const q = parseBankAlert('Avl bal: INR 9,000.00. Rs 100 debited from A/c XX4521 for UPI', new Date(2026, 10, 20))!;
    expect(q.amount).toBe(100_00);
    expect(q.balance).toBe(9_000_00);
    expect(parseBankAlert('Rs 100 debited from A/c XX4521 for UPI', new Date())!.balance).toBeNull();
  });
});
