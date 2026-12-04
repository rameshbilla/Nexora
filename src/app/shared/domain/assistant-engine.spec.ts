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

  it('answers about cards without revealing secrets, with links', () => {
    const d = data({ transactions: [txn({ bank_account_id: 'cc1', amount: 2_000_00, txn_at: at(2026, 10, 5), counterparty: 'Amazon' })] });
    const r = answerQuestion('show my credit cards', d, today);
    expect(r.reply.items[0].label).toContain('ICICI');
    expect(r.reply.items[0].amount).toBe(2_000_00);
    expect(r.reply.items[0].link).toBe('/finance/cards/cc1');
    expect(r.reply.items[0].detail).toContain('available');
    const s = answerQuestion('what is my card cvv', d, today);
    expect(s.reply.answer).toContain('never show');
  });

  it('answers about trips: list, and who owes whom in a named trip', () => {
    const trip = { id: 'T1', name: 'Goa Friends Trip', destination: 'Goa', description: '', start_date: '2026-11-01', end_date: '2026-11-05', cover_path: null, base_currency: 'INR', budget: null, status: 'completed' as const, created_by: 'me', updated_by: null, version: 1, created_at: '', updated_at: '', deleted_at: null };
    const m = (id: string, name: string, user: string | null) => ({ id, trip_id: 'T1', user_id: user, display_name: name, phone: null, email: null, avatar_path: null, role: 'member' as const, status: 'active' as const, sort_order: 0, joined_at: null, removed_at: null, created_by: 'me', created_at: '', updated_at: '' });
    const exp = {
      id: 'E1', trip_id: 'T1', title: 'Hotel', category: 'accommodation' as const, notes: '', spent_at: at(2026, 10, 2), location: null, currency: 'INR', amount: 1_000_00, fx_rate: '1', fx_at: null, amount_base: 1_000_00,
      split_method: 'equal' as const, reference: null, idempotency_key: 'k', version: 1, created_by: 'me', updated_by: null, created_at: '', updated_at: '', deleted_at: null,
      payers: [{ id: 'p', expense_id: 'E1', member_id: 'M1', amount: 1_000_00, amount_base: 1_000_00, status: 'paid' as const, paid_at: at(2026, 10, 2), method: 'upi' as const, reference: null }],
      splits: [{ id: 's1', expense_id: 'E1', member_id: 'M1', input: null, share_base: 500_00 }, { id: 's2', expense_id: 'E1', member_id: 'M2', input: null, share_base: 500_00 }],
    };
    const d = data({ me: 'me', trips: { trips: [trip], members: [m('M1', 'Rahul', 'me'), m('M2', 'Amit', null)], expenses: [exp], settlements: [] } });
    const list = answerQuestion('my trips', d, today);
    expect(list.reply.items[0].link).toBe('/trips/T1');
    expect(list.reply.items[0].detail).toContain('you get back');
    const owe = answerQuestion('who owes whom in goa trip', d, today);
    expect(owe.reply.items[0]).toMatchObject({ label: 'Amit pays Rahul', amount: 500_00 });
  });

  it('finds messages by keyword and lists recent transactions with links', () => {
    const d = data({
      messages: [msg({ id: 'nf', sender: 'AXISBK', snippet: 'INR 649.00 charged on Axis Bank Card XX7788 at NETFLIX on 01-12-26.', received_at: new Date(2026, 11, 1, 0, 24).toISOString() })],
      transactions: [txn({ id: 'tx1', counterparty: 'Swiggy', txn_at: at(2026, 10, 29) })],
    });
    const r = answerQuestion('messages about netflix', d, new Date(2026, 11, 1, 9));
    expect(r.reply.items[0]).toMatchObject({ amount: 649_00, link: '/messages/nf' });
    const t = answerQuestion('recent transactions', d, today);
    expect(t.reply.items[0]).toMatchObject({ label: 'Debited to Swiggy', link: '/finance/transactions/tx1' });
  });

  it('still answers pending bills and falls back for unknown questions', () => {
    expect(answerQuestion('what are my pending bills?', data(), today).understood).toBe(true);
    expect(answerQuestion('tell me a joke', data(), today).understood).toBe(false);
  });
});

describe('assistant engine: people and loans', () => {
  it('totals money sent to a person named only in the bank SMS', () => {
    const m1 = msg({ id: 'mS1', snippet: 'Sent Rs.500.00 From HDFC Bank A/C *0522 To Susmitha Billa On 02/11/26 Ref 1' });
    const m2 = msg({ id: 'mS2', snippet: 'Sent Rs.700.00 From HDFC Bank A/C *0522 To Ramesh Kumar On 03/11/26 Ref 2' });
    const d = data({
      messages: [m1, m2],
      transactions: [
        txn({ id: 'tS1', direction: 'debit', amount: 500_00, counterparty: 'Debit', description: 'HDFC alert', source_message_id: 'mS1', txn_at: at(2026, 10, 2) }),
        txn({ id: 'tS2', direction: 'debit', amount: 700_00, counterparty: 'Debit', description: 'HDFC alert', source_message_id: 'mS2', txn_at: at(2026, 10, 3) }),
      ],
    });
    const r = answerQuestion('How much did I send to Susmitha this month?', d, today);
    expect(r.understood).toBe(true);
    expect(r.reply.total).toBe(500_00);
  });

  it('counts payments linked to a loan as EMI even without the word "loan"', () => {
    const d = data({
      transactions: [
        txn({ id: 'tL1', direction: 'debit', amount: 25_000_00, counterparty: 'HDFC LTD', description: 'ACH D', linked_loan_id: 'L1', txn_at: at(2026, 9, 5) }),
        txn({ id: 'tL2', direction: 'debit', amount: 25_000_00, counterparty: 'HDFC LTD', description: 'ACH D', linked_loan_id: 'L1', txn_at: at(2026, 10, 5) }),
        txn({ id: 'tX', direction: 'debit', amount: 300_00, counterparty: 'Swiggy', txn_at: at(2026, 10, 6) }),
      ],
    });
    const r = answerQuestion('How much EMI did I pay this year?', d, today);
    expect(r.reply.total).toBe(50_000_00);
  });
});
