import { CardEmi } from '../models/domain';
import { emiEffect, emiError, emiSchedule, emiStatus, isCardPaymentCredit, suggestedEmi } from './card-emi';

const emi = (over: Partial<CardEmi> = {}): CardEmi => ({
  id: 'e1',
  user_id: 'u',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
  card_id: 'c1',
  transaction_id: 't1',
  title: 'Phone',
  principal: 6_000_000, // ₹60,000
  interest_rate_bps: 0,
  tenure_months: 6,
  emi_amount: 1_000_000,
  processing_fee: 0,
  first_emi_date: '2026-02-05',
  closed_on: null,
  notes: '',
  ...over,
});

const credit = (counterparty: string, description = counterparty, self = false) => ({ direction: 'credit' as const, counterparty, description, is_self_transfer: self });

describe('card EMI', () => {
  it('no-cost schedule: equal parts, monthly dates, nothing left', () => {
    const rows = emiSchedule(emi());
    expect(rows.length).toBe(6);
    expect(rows.map((r) => r.date)).toEqual(['2026-02-05', '2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05', '2026-07-05']);
    expect(rows.every((r) => r.amount === 1_000_000 && r.interest === 0)).toBe(true);
    expect(rows[5].balance).toBe(0);
  });

  it('with interest: the last instalment clears the balance', () => {
    const e = emi({ interest_rate_bps: 1500, tenure_months: 12, emi_amount: suggestedEmi(6_000_000, 1500, 12) });
    const rows = emiSchedule(e);
    expect(rows.length).toBe(12);
    expect(rows[11].balance).toBe(0);
    expect(rows.reduce((s, r) => s + r.principal, 0)).toBe(6_000_000);
    expect(rows[0].interest).toBe(75_000); // 15% / 12 of ₹60,000 = ₹750
  });

  it('status counts instalments whose date has come, plus the fee', () => {
    const st = emiStatus(emi({ processing_fee: 19_900 }), '2026-03-10');
    expect(st.billedCount).toBe(2);
    expect(st.billedAmount).toBe(2_000_000 + 19_900);
    expect(st.remaining).toBe(4_000_000);
    expect(st.next?.date).toBe('2026-04-05');
    expect(st.done).toBe(false);
  });

  it('before the first EMI nothing is billed and all of it blocks the limit', () => {
    const st = emiStatus(emi({ processing_fee: 19_900 }), '2026-01-20');
    expect(st.billedAmount).toBe(0);
    expect(st.remaining).toBe(6_000_000);
  });

  it('closed early bills the rest on the closing date', () => {
    const st = emiStatus(emi({ closed_on: '2026-03-20' }), '2026-04-01');
    expect(st.billedAmount).toBe(6_000_000);
    expect(st.remaining).toBe(0);
    expect(st.done).toBe(true);
    expect(st.next).toBeNull();
  });

  it('effect: the converted spend leaves the payable only when it was counted', () => {
    expect(emiEffect(emi(), true, '2026-03-10')).toEqual({ removed: 6_000_000, billed: 2_000_000, blocked: 4_000_000 });
    expect(emiEffect(emi({ transaction_id: null }), false, '2026-03-10').removed).toBe(0);
  });

  it('validates the form', () => {
    const ok = { title: 'Phone', principal: 6_000_000, rateBps: 0, tenure: 6, emi: 1_000_000, firstDate: '2026-02-05' };
    expect(emiError(ok)).toBeNull();
    expect(emiError({ ...ok, title: ' ' })).toContain('what');
    expect(emiError({ ...ok, emi: 500_000 })).toContain('less than');
    expect(emiError({ ...ok, tenure: 100 })).toContain('84');
  });
});

describe('card credits: payment or refund', () => {
  it('bill payments reduce the payable', () => {
    expect(isCardPaymentCredit(credit('Payment received'))).toBe(true);
    expect(isCardPaymentCredit(credit('SBI Card'), 'Payment of Rs 5,000 received towards your SBI Credit Card XX8830')).toBe(true);
    expect(isCardPaymentCredit(credit('CRED'))).toBe(true);
    expect(isCardPaymentCredit(credit('Anything', 'x', true))).toBe(true);
  });

  it('refunds, cashback and unknown credits do not', () => {
    expect(isCardPaymentCredit(credit('Amazon refund'))).toBe(false);
    expect(isCardPaymentCredit(credit('Amazon'), 'Refund of Rs 499 credited to your card XX8830')).toBe(false);
    expect(isCardPaymentCredit(credit('Cashback'))).toBe(false);
    expect(isCardPaymentCredit(credit('Flipkart'))).toBe(false);
    expect(isCardPaymentCredit({ ...credit('Payment'), direction: 'debit' })).toBe(false);
  });
});
