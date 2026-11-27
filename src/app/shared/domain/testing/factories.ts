/** Synthetic test data builders. No real people, accounts or messages. */
import { Bill, BillPayment, Loan, Transaction } from '../../models/domain';

const base = { user_id: 'u1', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', deleted_at: null };
let seq = 0;

export function txn(p: Partial<Transaction> = {}): Transaction {
  seq++;
  return {
    ...base,
    id: `t${seq}`,
    bank_account_id: 'a1',
    direction: 'debit',
    amount: 100_00,
    txn_at: '2026-04-10T10:00:00.000Z',
    channel: 'upi',
    counterparty: 'Shop',
    description: 'Paid to Shop',
    reference: null,
    category_id: null,
    is_self_transfer: false,
    source: 'manual',
    source_message_id: null,
    status: 'confirmed',
    dedupe_key: `k${seq}`,
    ...p,
  };
}

export function bill(p: Partial<Bill> = {}): Bill {
  seq++;
  return {
    ...base,
    id: `b${seq}`,
    provider: 'BSES Rajdhani',
    bill_type: 'electricity',
    consumer_ref_last4: '3301',
    expected_amount: 1850_00,
    due_date: '2026-04-20',
    recurrence: 'monthly',
    autopay: false,
    status: 'confirmed',
    ...p,
  };
}

export function payment(p: Partial<BillPayment> = {}): BillPayment {
  seq++;
  return {
    ...base,
    id: `p${seq}`,
    bill_id: 'b1',
    transaction_id: null,
    paid_amount: 1850_00,
    paid_at: '2026-04-18T10:00:00Z',
    reference: null,
    match_method: 'user',
    confirmed: true,
    ...p,
  };
}

export function loan(p: Partial<Loan> = {}): Loan {
  seq++;
  return {
    ...base,
    id: `l${seq}`,
    lender: 'HDFC Bank',
    loan_type: 'home',
    account_last4: '7781',
    principal: 45_00_000_00,
    interest_rate_bps: 865,
    emi_amount: 28_000_00,
    emi_day: 5,
    tenure_months: 240,
    start_date: '2024-01-15',
    outstanding: 32_50_000_00,
    status: 'confirmed',
    ...p,
  };
}
