import { Message } from '../models/domain';
import { answerQuestion, AssistantData, parsePeriod } from './assistant-engine';
import { bill, payment, txn } from './testing/factories';

const today = new Date(2026, 10, 30, 12); // 30 Nov 2026

function msg(p: Partial<Message>): Message {
  return {
    id: 'm1',
    user_id: 'u1',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    deleted_at: null,
    connected_account_id: null,
    channel: 'sms',
    external_id: 'x',
    sender: 'HDFCBK',
    subject: '',
    snippet: '',
    received_at: new Date(2026, 9, 5).toISOString(),
    category: 'banking',
    category_source: 'rule',
    confidence: null,
    is_important: false,
    is_read: false,
    is_archived: false,
    ...p,
  };
}

function data(p: Partial<AssistantData> = {}): AssistantData {
  return {
    transactions: [],
    messages: [],
    transaction_categories: [
      { id: 'c-food', user_id: null, name: 'Food & Dining', kind: 'expense', icon: 'restaurant-outline', color: 'orange' },
      { id: 'c-util', user_id: null, name: 'Utilities', kind: 'expense', icon: 'flash-outline', color: 'blue' },
    ],
    bank_accounts: [
      { id: 'a1', user_id: 'u1', created_at: '', updated_at: '', bank_name: 'HDFC Bank', account_type: 'savings', last4: '4521', nickname: null, is_own: true, credit_limit: null, opening_balance: 0 },
      { id: 'cc1', user_id: 'u1', created_at: '', updated_at: '', bank_name: 'ICICI Bank', account_type: 'credit_card', last4: '9001', nickname: null, is_own: true, credit_limit: 100_000_00, opening_balance: 0 },
    ],
    bills: [],
    bill_payments: [],
    loans: [],
    subscriptions: [],
    insurance_policies: [],
    expenses: [],
    ...p,
  };
}

const at = (y: number, m: number, d: number) => new Date(y, m, d, 10).toISOString();

describe('assistant engine: periods', () => {
  it('understands relative and named periods', () => {
    expect(parsePeriod('last 6 months', today)!.from).toEqual(new Date(2026, 5, 1));
    expect(parsePeriod('in the past six months', today)!.label).toBe('in the last 6 months');
    expect(parsePeriod('this year', today)!.from).toEqual(new Date(2026, 0, 1));
    expect(parsePeriod('last month', today)!.label).toBe('last month');
    expect(parsePeriod('spent in march', today)!.from).toEqual(new Date(2026, 2, 1));
    expect(parsePeriod('in december', today)!.from).toEqual(new Date(2025, 11, 1));
    expect(parsePeriod('in 2025', today)!.to.getFullYear()).toBe(2025);
    expect(parsePeriod('how much did I spend', today)).toBeNull();
  });
});

describe('assistant engine: questions', () => {
  it('answers "how much I paid internet bill this year" from transactions and their SMS', () => {
    const d = data({
      transactions: [
        txn({ counterparty: 'Airtel Xstream Fiber', amount: 999_00, txn_at: at(2026, 2, 3) }),
        txn({ counterparty: 'ACT', description: 'Broadband bill', amount: 1_178_00, txn_at: at(2026, 7, 3) }),
        txn({ counterparty: 'Swiggy', amount: 450_00, txn_at: at(2026, 7, 4), category_id: 'c-food' }),
        txn({ counterparty: 'Airtel Xstream Fiber', amount: 999_00, txn_at: at(2025, 10, 3) }), // last year
      ],
    });
    const r = answerQuestion('How much i paid internet bill amount in this year', d, today);
    expect(r.understood).toBe(true);
    expect(r.reply.total).toBe(999_00 + 1_178_00);
    expect(r.reply.items).toHaveLength(2);
    expect(r.reply.answer).toContain('internet');
  });

  it('limits "last 6 months" and counts bill payments recorded without a transaction', () => {
    const b = bill({ id: 'b-net', provider: 'Hathway', bill_type: 'internet' });
    const d = data({
      transactions: [txn({ counterparty: 'JioFiber', amount: 700_00, txn_at: at(2026, 9, 1) }), txn({ counterparty: 'JioFiber', amount: 700_00, txn_at: at(2026, 1, 1) })],
      bills: [b],
      bill_payments: [payment({ bill_id: 'b-net', transaction_id: null, paid_amount: 500_00, paid_at: at(2026, 8, 2) })],
    });
    const r = answerQuestion('internet bill last 6 months', d, today);
    expect(r.reply.total).toBe(700_00 + 500_00);
  });

  it('finds payments that exist only as messages', () => {
    const d = data({
      messages: [msg({ snippet: 'Rs.1499.00 debited from A/c XX4521 on 05-10-26 to VPA actfibernet@icici. UPI Ref 123456789012' })],
    });
    const r = answerQuestion('how much did I pay for broadband this year?', d, today);
    expect(r.reply.total).toBe(1499_00);
  });

  it('gives a category-wise breakdown, inferring a topic when no category is set', () => {
    const d = data({
      transactions: [
        txn({ counterparty: 'Swiggy', amount: 300_00, txn_at: at(2026, 10, 2), category_id: 'c-food' }),
        txn({ counterparty: 'Zomato', amount: 200_00, txn_at: at(2026, 10, 3) }),
        txn({ counterparty: 'Uber', amount: 150_00, txn_at: at(2026, 10, 4) }),
      ],
    });
    const r = answerQuestion('category wise spending this month', d, today);
    const labels = r.reply.items.map((i) => i.label);
    expect(labels).toContain('Food & Dining');
    expect(labels).toContain('Travel');
    expect(r.reply.total).toBe(650_00);
  });

  it('answers by payee keyword and by credit card', () => {
    const d = data({
      transactions: [
        txn({ counterparty: 'Decathlon', amount: 2_000_00, txn_at: at(2026, 10, 2), bank_account_id: 'cc1', channel: 'card' }),
        txn({ counterparty: 'Decathlon', amount: 500_00, txn_at: at(2026, 4, 2) }),
      ],
    });
    expect(answerQuestion('how much did I spend at decathlon this year', d, today).reply.total).toBe(2_500_00);
    expect(answerQuestion('how much did I spend on my credit card this month', d, today).reply.total).toBe(2_000_00);
  });

  it('separates income questions', () => {
    const d = data({ transactions: [txn({ direction: 'credit', counterparty: 'ACME Payroll', description: 'Salary', amount: 50_000_00, txn_at: at(2026, 10, 1) })] });
    const r = answerQuestion('how much salary did I receive this year', d, today);
    expect(r.reply.total).toBe(50_000_00);
    expect(r.reply.totalLabel).toBe('Total received');
  });

  it('still answers pending bills and falls back for unknown questions', () => {
    expect(answerQuestion('what are my pending bills?', data(), today).understood).toBe(true);
    expect(answerQuestion('tell me a joke', data(), today).understood).toBe(false);
  });
});
