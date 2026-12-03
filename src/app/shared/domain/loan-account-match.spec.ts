import { Transaction } from '../models/domain';
import { matchesLoanAccount } from './policy-schedule';

const txn = (description: string, direction: 'debit' | 'credit' = 'debit') => ({ counterparty: '', description, reference: null, direction }) as unknown as Transaction;
const loan = { account_last4: '5678', account_number: 'HL00125678' };

describe('matchesLoanAccount', () => {
  it('matches the full loan account number anywhere in the text', () => {
    expect(matchesLoanAccount(loan, txn('Rs 25,000 debited towards HL-0012-5678'), undefined)).toBe(true);
  });

  it('matches the last 4 digits only next to a loan word', () => {
    expect(matchesLoanAccount(loan, txn('EMI of Rs 25,000 for Loan A/c XX5678 received'), undefined)).toBe(true);
    expect(matchesLoanAccount(loan, txn('Loan disbursal credited, loan a/c xx5678', 'credit'), undefined)).toBe(true);
    expect(matchesLoanAccount(loan, txn('Rs 500 debited from A/c XX5678 at Swiggy'), undefined)).toBe(false);
  });

  it("ignores digits that are the user's own bank account", () => {
    expect(matchesLoanAccount(loan, txn('EMI debited from A/c XX5678'), undefined, '5678')).toBe(false);
  });
});
