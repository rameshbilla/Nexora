import { InsurancePolicy, Reminder, Subscription } from '../models/domain';
import { buildDueEvents, CalendarInput, matchPayments } from './calendar-events';
import { bill, loan, payment, txn } from './testing/factories';

const today = new Date(2026, 11, 15); // 15 Dec 2026
const from = new Date(2026, 11, 1);
const to = new Date(2026, 11, 31);

const empty = (): CalendarInput => ({ bills: [], billPayments: [], loans: [], policies: [], subscriptions: [], reminders: [], transactions: [] });

function policy(p: Partial<InsurancePolicy> = {}): InsurancePolicy {
  return {
    id: 'pol1', user_id: 'u1', created_at: '', updated_at: '', deleted_at: null, insurer: 'LIC', policy_type: 'lic', plan_name: 'Jeevan Anand', policy_no_last4: '8756',
    sum_insured: 500_000_00, premium: 2_000_00, premium_frequency: 'monthly', start_date: '2026-01-10', expiry_date: null, renewal_date: null, maturity_date: '2036-01-10',
    premium_end_date: '2031-01-10', nominee_name: null, status: 'confirmed', ...p,
  };
}

describe('calendar due events', () => {
  it('marks EMIs paid from linked payments, overdue when tracked and unpaid', () => {
    const l = loan({ id: 'L1', lender: 'HDFC', emi_day: 5, start_date: '2026-01-20', tenure_months: 36, emi_amount: 43_000_00 });
    const pays = [txn({ id: 't1', amount: 43_000_00, txn_at: '2026-11-05T10:00:00Z', linked_loan_id: 'L1', direction: 'debit' })];
    const ev = buildDueEvents({ ...empty(), loans: [l], transactions: pays }, new Date(2026, 10, 1), to, today);
    expect(ev.map((e) => [e.date, e.status])).toEqual([
      ['2026-11-05', 'paid'],
      ['2026-12-05', 'overdue'],
    ]);
  });

  it('EMIs without any recorded payments are not called overdue', () => {
    const l = loan({ id: 'L2', emi_day: 5, start_date: '2026-01-20', tenure_months: 36 });
    expect(buildDueEvents({ ...empty(), loans: [l] }, from, to, today)[0].status).toBe('unknown');
  });

  it('EMI day 31 falls on the last day of shorter months', () => {
    const l = loan({ id: 'L3', emi_day: 31, start_date: '2026-10-15', tenure_months: 6 });
    const ev = buildDueEvents({ ...empty(), loans: [l] }, new Date(2026, 10, 1), new Date(2027, 1, 28), today);
    expect(ev.map((e) => e.date)).toEqual(['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28']);
  });

  it('shows each premium of a savings policy with its paid status', () => {
    const p = policy();
    const pays = [txn({ amount: 2_000_00, txn_at: '2026-12-09T10:00:00Z', linked_policy_id: 'pol1', direction: 'debit' })];
    const ev = buildDueEvents({ ...empty(), policies: [p], transactions: pays }, from, to, today);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ date: '2026-12-10', kind: 'premium', status: 'paid', paidOn: '2026-12-09' });
  });

  it('bills: paid status from payments and projected next dates for recurring bills', () => {
    const b = bill({ id: 'B1', provider: 'Airtel', bill_type: 'internet', expected_amount: 999_00, due_date: '2026-12-10', recurrence: 'monthly' });
    const paid = payment({ bill_id: 'B1', paid_amount: 999_00, confirmed: true });
    const ev = buildDueEvents({ ...empty(), bills: [b], billPayments: [paid] }, from, new Date(2027, 1, 28), today);
    expect(ev.map((e) => [e.date, e.status])).toEqual([
      ['2026-12-10', 'paid'],
      ['2027-01-10', 'upcoming'],
      ['2027-02-10', 'upcoming'],
    ]);
  });

  it('a paid bill rolled forward is not listed again as an unpaid projection', () => {
    const dec = bill({ id: 'B1', provider: 'Airtel', bill_type: 'internet', expected_amount: 999_00, due_date: '2026-12-10', recurrence: 'monthly' });
    const jan = bill({ id: 'B2', provider: 'Airtel', bill_type: 'internet', expected_amount: 999_00, due_date: '2027-01-10', recurrence: 'monthly' });
    const paid = payment({ bill_id: 'B1', paid_amount: 999_00, confirmed: true });
    const ev = buildDueEvents({ ...empty(), bills: [dec, jan], billPayments: [paid] }, from, new Date(2027, 0, 31), today);
    expect(ev.map((e) => [e.date, e.status])).toEqual([
      ['2026-12-10', 'paid'],
      ['2027-01-10', 'upcoming'],
    ]);
  });

  it('a bill saved without an amount is paid once a payment is recorded', () => {
    const b = bill({ id: 'B1', expected_amount: 0, due_date: '2026-12-10', recurrence: 'none' });
    const ev = buildDueEvents({ ...empty(), bills: [b], billPayments: [payment({ bill_id: 'B1', paid_amount: 500_00, confirmed: true })] }, from, to, today);
    expect(ev[0].status).toBe('paid');
  });

  it('subscriptions repeat by cycle; personal reminders follow done', () => {
    const s: Subscription = { id: 'S1', user_id: 'u1', created_at: '', updated_at: '', deleted_at: null, service: 'Netflix', amount: 649_00, cycle: 'weekly', next_renewal: '2026-12-03', active: true, status: 'confirmed' };
    const r: Reminder = { id: 'R1', user_id: 'u1', created_at: '', updated_at: '', deleted_at: null, entity_type: 'personal', entity_id: null, title: 'PUC', subtitle: '', amount: null, remind_at: '', due_date: '2026-12-20', done: false, dedupe_key: 'x' };
    const ev = buildDueEvents({ ...empty(), subscriptions: [s], reminders: [r] }, from, to, today);
    expect(ev.filter((e) => e.kind === 'subscription').map((e) => e.date)).toEqual(['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31']);
    expect(ev.find((e) => e.kind === 'reminder')!.status).toBe('upcoming');
  });

  it('matches each payment to one due date only', () => {
    const m = matchPayments(['2026-11-05', '2026-12-05'], [txn({ txn_at: '2026-11-20T00:00:00Z' })], 15);
    expect(m.size).toBe(1);
    expect(m.has('2026-11-05') !== m.has('2026-12-05')).toBe(true);
  });
});

describe('calendar: guesses waiting in Review', () => {
  it('does not list subscriptions the app only suggested', () => {
    const s: Subscription = { id: 'S2', user_id: 'u1', created_at: '', updated_at: '', deleted_at: null, service: 'Gym', amount: 999_00, cycle: 'monthly', next_renewal: '2026-12-20', active: true, status: 'suggested' };
    expect(buildDueEvents({ ...empty(), subscriptions: [s] }, from, to, today)).toEqual([]);
  });
});

describe('calendar: EMIs marked by the user', () => {
  it('shows an EMI paid when marked paid on the Loan screen', () => {
    const l = loan({ id: 'L9', start_date: '2026-10-20', emi_day: 10, tenure_months: 12 });
    const mark = { id: 'e1', user_id: 'u1', created_at: '', updated_at: '', deleted_at: null, loan_id: 'L9', installment_no: 2, due_date: '2026-12-10', amount: l.emi_amount, transaction_id: null, paid: true };
    const ev = buildDueEvents({ ...empty(), loans: [l], emiPayments: [mark] }, from, to, today);
    expect(ev.find((e) => e.date === '2026-12-10')).toMatchObject({ status: 'paid', subtitle: 'Marked paid' });
  });
});
