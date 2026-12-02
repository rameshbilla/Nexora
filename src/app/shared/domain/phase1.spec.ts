import { AutomationRule, Budget, Transaction } from '../models/domain';
import { parseBankAlert } from './bank-alert-parser';
import { activeBudgets, budgetAlertKey, budgetStatuses } from './budget-status';
import { looksLikeCardDue, parseCardPayment, parseCardStatement } from './card-statement';
import { learnedCategory, payeeKey, sameUncategorisedPayee } from './category-rules';
import { buildReminderDrafts } from './reminders';
import { txn } from './testing/factories';

const nov20 = new Date(2026, 10, 20, 10);

describe('credit card statements and payments', () => {
  it('reads total, minimum and due date from common statement SMS', () => {
    const h = parseCardStatement('HDFC Bank Credit Card XX1234 Statement: Total Amt Due: Rs 12,345.00, Min Amt Due: Rs 620.00, Due Date: 15-12-2026.', nov20, 'VM-HDFCBK')!;
    expect(h).toEqual({ cardLast4: '1234', bank: 'HDFC Bank', totalDue: 12_345_00, minDue: 620_00, dueDate: '2026-12-15' });

    const s = parseCardStatement('E-statement of SBI Credit Card ending 5678 dated 18/11/2026 has been sent. Total Amt Due Rs.5,432; Min Amt Due Rs.271; Payable by 08/12/2026', nov20, 'SBICRD')!;
    expect(s).toMatchObject({ cardLast4: '5678', totalDue: 5_432_00, minDue: 271_00, dueDate: '2026-12-08' });

    const i = parseCardStatement('ICICI Bank Credit Card XX9001 statement is generated. Total due: INR 8,765.43, Min due: INR 440.00. Due date: 05-DEC-26.', nov20)!;
    expect(i).toMatchObject({ cardLast4: '9001', totalDue: 8_765_43, dueDate: '2026-12-05' });

    // No year: the next occurrence of that date.
    const a = parseCardStatement('Payment of INR 3,456 for Axis Bank Credit Card XX7788 is due on 7 Jan. Min amount due INR 200.', new Date(2026, 11, 20))!;
    expect(a).toMatchObject({ totalDue: 3_456_00, minDue: 200_00, dueDate: '2027-01-07' });
  });

  it('is not income or expense, and payment messages are not statements', () => {
    const text = 'HDFC Bank Credit Card XX1234 Statement: Total Amt Due: Rs 12,345.00, Min Amt Due: Rs 620.00, Due Date: 15-12-2026.';
    expect(parseBankAlert(text, nov20)).toBeNull();
    const pay = 'Payment of Rs 12,345.00 received towards your HDFC Bank Credit Card XX1234. Thank you.';
    expect(parseCardStatement(pay, nov20)).toBeNull();
    expect(parseCardPayment(pay, 'HDFCBK')).toEqual({ cardLast4: '1234', bank: 'HDFC Bank', amount: 12_345_00 });
    expect(parseBankAlert(pay, nov20)).toBeNull();
    expect(parseCardPayment('Your payment of Rs 500 for card XX1234 has failed', null)).toBeNull();
  });
});

describe('credit card bill reminders', () => {
  it('reminds 3 days, 1 day and on the due date, with the minimum due', () => {
    const bill = { id: 'b1', user_id: 'u', created_at: '', updated_at: '', provider: 'HDFC Bank Credit Card ••1234', bill_type: 'credit_card' as const, consumer_ref_last4: '1234', expected_amount: 12_345_00, min_due: 620_00, due_date: '2026-12-15', recurrence: 'none' as const, autopay: false, status: 'confirmed' as const };
    const drafts = buildReminderDrafts({ bills: [{ bill, status: 'upcoming', paidAmount: 0 } as never], loans: [], policies: [], subscriptions: [] }, [3, 0], nov20);
    expect(drafts.map((d) => d.remind_at.slice(0, 10)).length).toBe(3);
    expect(drafts[0].subtitle).toContain('minimum');
    expect(drafts[0].title).toContain('payment due');
  });
});

describe('budgets', () => {
  const b = (p: Partial<Budget>): Budget => ({ id: 'b', user_id: 'u', created_at: '', updated_at: '', category_id: 'food', month: '2026-10-01', limit_amount: 1_000_00, alert_at_pct: 80, ...p });
  const cats = [{ id: 'food', user_id: null, name: 'Food & Dining', kind: 'expense' as const, icon: 'x', color: 'orange' as const }];

  it('repeat every month: the newest limit set on or before the month applies', () => {
    const list = [b({ id: 'oct', month: '2026-10-01' }), b({ id: 'nov', month: '2026-11-01', limit_amount: 2_000_00 }), b({ id: 'jan', month: '2027-01-01' })];
    expect(activeBudgets(list, new Date(2026, 11, 1)).map((x) => x.id)).toEqual(['nov']);
  });

  it('warn at the alert %, over at 100%, once per month and level', () => {
    const t = (amount: number): Transaction => txn({ amount, category_id: 'food', txn_at: new Date(2026, 10, 5, 12).toISOString() });
    const warn = budgetStatuses({ budgets: [b({})], transactions: [t(850_00)], expenses: [], categories: cats }, nov20)[0];
    expect(warn).toMatchObject({ level: 'warn', pct: 85, left: 150_00, name: 'Food & Dining' });
    expect(warn.perDayLeft).toBe(Math.floor(150_00 / 11));
    expect(budgetAlertKey(warn, nov20)).toBe('food:2026-11:warn');
    const over = budgetStatuses({ budgets: [b({})], transactions: [t(1_200_00)], expenses: [], categories: cats }, nov20)[0];
    expect(over.level).toBe('over');
    expect(budgetAlertKey(over, nov20)).toBe('food:2026-11:over');
    const ok = budgetStatuses({ budgets: [b({})], transactions: [t(100_00)], expenses: [], categories: cats }, nov20)[0];
    expect(budgetAlertKey(ok, nov20)).toBeNull();
  });
});

describe('category learning', () => {
  it('keys payees so branches, order ids and UPI ids match', () => {
    expect(payeeKey('Swiggy Bangalore')).toBe('swiggy bangalore');
    expect(payeeKey('SWIGGY')).toBe('swiggy');
    expect(payeeKey('swiggy@icici')).toBe('swiggy');
    expect(payeeKey('Debit')).toBeNull();
    expect(payeeKey('UPI-ZOMATO LTD-1234')).toBe('zomato');
  });

  it('applies the learned category to new and earlier uncategorised transactions', () => {
    const rule: AutomationRule = { id: 'r', user_id: 'u', created_at: '', updated_at: '2026-11-01', match: { kind: 'category', payee: 'zomato' }, action: { category_id: 'food' }, enabled: true, priority: 100 };
    expect(learnedCategory([rule], 'ZOMATO LTD')).toBe('food');
    expect(learnedCategory([rule], 'Uber')).toBeNull();
    expect(learnedCategory([{ ...rule, match: { kind: 'category', payee: 'swiggy' } }], 'Swiggy Bangalore')).toBe('food');
    const src = txn({ id: 's', counterparty: 'Zomato' });
    const others = sameUncategorisedPayee([src, txn({ id: 'a', counterparty: 'ZOMATO LTD', category_id: null }), txn({ id: 'b', counterparty: 'zomato', category_id: 'x' }), txn({ id: 'c', counterparty: 'Uber', category_id: null })], src);
    expect(others.map((t) => t.id)).toEqual(['a']);
  });
});

describe('more credit card statement formats', () => {
  it('reads short "Stmt / Amt due" and "Payment Due Date" formats', () => {
    expect(parseCardStatement('Stmt for Card XX4455: Amt due Rs 5,210.40, Min amt due Rs 261. Due by 12-Dec-26. -Kotak', nov20)).toMatchObject({ cardLast4: '4455', totalDue: 5_210_40, minDue: 261_00, dueDate: '2026-12-12' });
    expect(parseCardStatement('Your Axis Bank Credit Card XX7788 statement: Total Amount Due INR 18,900.00 Minimum Amount Due INR 945.00 Payment Due Date 10/12/2026', nov20)).toMatchObject({ totalDue: 18_900_00, minDue: 945_00, dueDate: '2026-12-10' });
    expect(parseCardStatement('Reminder: payment of Rs 3,400 on your SBI Card ending 5678 is due on 08 Dec 2026. Min amt due Rs 170.', nov20)).toMatchObject({ totalDue: 3_400_00, minDue: 170_00, dueDate: '2026-12-08' });
  });
});

describe('card due reminders that also mention spends or only a day', () => {
  it('reads them as bills, not spends', () => {
    const t = 'You spent Rs 8,200 on your ICICI Bank Credit Card XX9001 this cycle. Total amount due Rs 12,050, payable by 18th. Min due Rs 610.';
    expect(parseCardStatement(t, nov20)).toMatchObject({ cardLast4: '9001', totalDue: 12_050_00, minDue: 610_00, dueDate: '2026-11-18' });
    expect(parseCardStatement('Total amount due Rs 4,000 on card XX1111, payable by 5th', nov20)).toMatchObject({ dueDate: '2026-12-05' });
  });

  it('recognises card due messages it cannot fully read, for manual tracking', () => {
    expect(looksLikeCardDue('Your HDFC Credit Card bill of Rs 5,600 is due soon. Pay now to avoid charges')).toBe(true);
    expect(looksLikeCardDue('Payment of Rs 5,600 received on your credit card XX1234')).toBe(false);
    expect(looksLikeCardDue('Rs 499 spent on card XX1234 at AMAZON')).toBe(false);
  });
});
