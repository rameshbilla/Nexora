import { describe, expect, it } from 'vitest';
import { lastLoanDue, loanStatement, loanView, periodsToBill, PortalAgreement, PortalCustomer, PortalLoan, portalOverview, remindersFor, rentStatement, rentView } from './portal';

const S = { days_before: [3, 1], on_due_day: true, overdue_every: 3 };
const R = (n: number) => n * 100;

function agreement(over: Partial<PortalAgreement> = {}): PortalAgreement {
  return {
    agreement: { id: 'A', status: 'active', monthly_rent: R(10000), deposit_amount: 0, deposit_received: 0, billing_frequency: 'monthly', billing_cycle_type: 'calendar_month', rent_due_day: 5, month_end_fallback: 'last_day',
      start_date: '2026-10-01', end_date: null, first_billing_date: null, grace_days: 2, late_fee_type: 'none', late_fee_amount: 0, late_fee_percent_bps: 0, proration: 'full_period', responsibility_type: 'joint', ended_on: null },
    property: { name: 'Sai Nilayam', type: 'apartment_building', address: 'Hyderabad' },
    unit: { code: 'F1', house_number: '', floor: 1, bedrooms: 2, bathrooms: 1, area_sqft: null },
    stay: { from: '2026-10-01', to: null, primary: true, share_amount: null, share_bps: null, tenants: 1 },
    revisions: [],
    dues: [due('d10', '2026-10', R(10000)), due('d11', '2026-11', R(4000)), due('d12', '2026-12', 0)],
    payments: [pay('p1', '2026-10-05', R(10000), 'd10'), pay('p2', '2026-11-10', R(4000), 'd11')],
    ...over,
  };
}
const due = (id: string, ym: string, paid: number) => ({ id, period_start: `${ym}-01`, period_end: `${ym}-28`, due_date: `${ym}-05`, rent_amount: R(10000), late_fee: 0, adjustment: 0, status: 'open' as const, paid });
const pay = (id: string, on: string, amount: number, to: string) => ({ id, payment_date: on, amount, payment_mode: 'upi' as const, txn_reference: 'X', bank_name: '', upi_app: '', verification: 'verified' as const, status: 'active' as const, reversal_reason: '', created_at: `${on}T10:00:00Z`, remarks: '', allocations: [{ due_id: to, amount }] });

function loan(over: Partial<PortalLoan['record']> = {}, payments: PortalLoan['payments'] = []): PortalLoan {
  return { record: { id: 'L', kind: 'lent', principal: R(100000), rate_bps: 200, method: 'simple', frequency: 'monthly', start_date: '2026-09-10', due_date: null, schedule: 'monthly_interest', tenure_months: null, closed_on: null, ...over }, rates: [], payments };
}
const repay = (on: string, principal: number, interest: number) => ({ id: on, kind: 'payment' as const, paid_on: on, amount: principal + interest, principal_part: principal, interest_part: interest, method: 'upi' as const, reference: '', created_at: `${on}T10:00:00Z`, remarks: '' });
const customer = (over: Partial<PortalCustomer>): PortalCustomer => ({ id: 'C', code: 'NX-0001', name: 'Kiran', mobile: '+919000000001', email: '', username: 'kiran', roles: ['tenant'], status: 'active', prefs: { rent: true, loan: true, payments: true }, owner: { name: 'O', phone: '', address: '', signature: '' }, agreements: [], loans: [], receipts: [], ...over });

describe('rent for a customer', () => {
  it('adds up pending, overdue and paid, and finds the next month', () => {
    const v = rentView(agreement(), '2026-12-06');
    expect([v.pending, v.overdue, v.paid]).toEqual([R(16000), R(6000), R(14000)]); // December is inside its 2 grace days
    expect(v.next).toEqual({ date: '2027-01-05', amount: R(10000) });
    expect(v.dues.map((d) => d.state)).toEqual(['due', 'overdue', 'paid']);
  });

  it('counts December as overdue after the grace days, and not before it is due', () => {
    expect(rentView(agreement(), '2026-12-08').overdue).toBe(R(16000));
    const before = rentView(agreement(), '2026-12-01');
    expect(before.pending).toBe(R(6000));
    expect(before.next).toEqual({ date: '2026-12-05', amount: R(10000) });
  });

  it('shows no next rent after the tenant has left', () => {
    expect(rentView(agreement({ stay: { ...agreement().stay, to: '2026-12-31' } }), '2027-01-02').next).toBeNull();
  });

  it('gives only this tenant’s share of a split rent', () => {
    const split = (type: 'equal' | 'custom' | 'joint', stay: Partial<PortalAgreement['stay']>) =>
      rentView(agreement({ agreement: { ...agreement().agreement, responsibility_type: type }, stay: { ...agreement().stay, ...stay } }), '2026-12-06').share;
    expect(split('joint', { tenants: 2 })).toBeNull();
    expect(split('equal', { tenants: 3, primary: true })).toBe(333334);
    expect(split('equal', { tenants: 3, primary: false })).toBe(333333);
    expect(split('custom', { tenants: 2, share_bps: 6000 })).toBe(R(6000));
  });

  it('bills missing months with the owner’s rules, once', () => {
    const p = periodsToBill(agreement(), '2026-12-27');
    expect(p.map((x) => [x.start, x.due, x.rent])).toEqual([['2027-01-01', '2027-01-05', R(10000)]]);
    expect(periodsToBill(agreement(), '2026-12-20')).toEqual([]);
  });
});

describe('statements', () => {
  it('rent: closing = opening + rent − payments', () => {
    const s = rentStatement(agreement(), '2026-11-01', '2026-12-31');
    expect([s.opening, s.charged, s.paid, s.closing, s.overdue]).toEqual([0, R(20000), R(4000), R(16000), R(16000)]);
    const dec = rentStatement(agreement(), '2026-12-01', '2026-12-31');
    expect([dec.opening, dec.closing]).toEqual([R(6000), R(16000)]);
  });

  it('leaves out payments that are not verified, and shows co-tenants’ part separately', () => {
    const a = agreement({ payments: [pay('p1', '2026-10-05', R(10000), 'd10'), { ...pay('p2', '2026-11-10', R(1000), 'd11') }, { ...pay('p3', '2026-11-12', R(500), 'd11'), verification: 'unverified', allocations: [] }] });
    const s = rentStatement(a, '2026-11-01', '2026-11-30');
    expect([s.paid, s.others, s.closing, s.payments.length]).toEqual([R(1000), R(3000), R(6000), 1]);
  });

  it('loan: the parts add up to the closing balance', () => {
    const l = loan({}, [repay('2026-10-10', 0, R(2000)), repay('2026-11-10', R(20000), R(2000))]);
    const s = loanStatement(l, '2026-11-01', '2026-12-10');
    expect(s.openingPrincipal).toBe(R(100000));
    expect([s.principalRepaid, s.interestPaid, s.principal, s.interestPending]).toEqual([R(20000), R(2000), R(80000), R(1600)]);
    expect(Math.abs(s.openingInterest + s.interestCharged - s.interestPaid - s.interestPending)).toBeLessThanOrEqual(1);
    expect(s.closing).toBe(s.principal + s.interestPending);
    expect(s.rows).toHaveLength(1);
    expect(loanStatement(l, '2026-09-01', '2026-10-09')).toMatchObject({ openingPrincipal: 0, given: R(100000) });
  });
});

describe('combined dashboard', () => {
  it('adds rent and loans of every owner and sorts what is next', () => {
    const o = portalOverview([customer({ agreements: [agreement()] }), customer({ id: 'C2', roles: ['borrower'], loans: [loan()] })], '2026-12-06');
    expect([o.tenant, o.borrower, o.pendingRent, o.outstandingLoan]).toEqual([true, true, R(16000), R(100000)]);
    expect(o.upcoming.map((u) => [u.kind, u.date])).toEqual([['loan', '2026-12-10'], ['rent', '2027-01-05']]);
    expect(o.overdueLoan).toBe(R(4000));
  });

  it('shows a settled loan as fully repaid and leaves it out of the totals', () => {
    const l = loan({ closed_on: '2026-10-10' }, [repay('2026-10-10', R(100000), R(2000))]);
    expect(loanView(l, '2026-12-06').progress).toBe(100);
    expect(portalOverview([customer({ loans: [l] })], '2026-12-06').outstandingLoan).toBe(0);
  });
});

describe('reminders', () => {
  const at = (today: string, a = agreement()) => remindersFor({ id: 'C', agreements: [a], loans: [] }, S, today).map((n) => `${n.kind} ${n.key}`);

  it('goes out before, on and after the due day, once per stage', () => {
    const paidNov = agreement({ dues: [due('d10', '2026-10', R(10000)), due('d11', '2026-11', R(10000)), due('d12', '2026-12', 0)] });
    expect(at('2026-12-01', paidNov)).toEqual([]);
    expect(at('2026-12-02', paidNov)).toEqual(['rent_upcoming C:rent:d12:before:3']);
    expect(at('2026-12-03', paidNov)).toEqual(['rent_upcoming C:rent:d12:before:3']); // same key: not sent again
    expect(at('2026-12-04', paidNov)).toEqual(['rent_upcoming C:rent:d12:before:1']);
    expect(at('2026-12-05', paidNov)).toEqual(['rent_due C:rent:d12:today']);
    expect(at('2026-12-07', paidNov)).toEqual([]); // grace days
    expect(at('2026-12-08', paidNov)).toEqual(['rent_overdue C:rent:d12:late:0']);
    expect(at('2026-12-10', paidNov)).toEqual(['rent_overdue C:rent:d12:late:0']);
    expect(at('2026-12-11', paidNov)).toEqual(['rent_overdue C:rent:d12:late:1']);
    expect(at('2027-02-20', paidNov)).toEqual([]); // stops after ten
  });

  it('sends one reminder for several late months, and none when all is paid', () => {
    expect(at('2026-12-20', agreement({ dues: [due('d11', '2026-11', 0), due('d12', '2026-12', 0)] }))).toEqual(['rent_overdue C:rent:d12:late:4']);
    expect(at('2026-12-20', agreement({ dues: [due('d11', '2026-11', R(10000))] }))).toEqual([]);
  });

  it('says a part is paid, and never shows an amount', () => {
    const [n] = remindersFor({ id: 'C', agreements: [agreement({ dues: [due('d11', '2026-11', R(4000))] })], loans: [] }, S, '2026-11-08');
    expect(n.body).toContain('Part of it is paid');
    expect(`${n.title} ${n.body}`).not.toMatch(/₹|4,?000|6,?000|10,?000/);
  });

  it('covers loan interest dates and final dates', () => {
    const on = (l: PortalLoan, today: string) => remindersFor({ id: 'C', agreements: [], loans: [l] }, S, today).map((n) => `${n.kind} ${n.key}`);
    const l = loan({}, [repay('2026-10-10', 0, R(2000)), repay('2026-11-10', 0, R(2000))]);
    expect(on(l, '2026-12-07')).toEqual(['loan_upcoming C:loan:L:2026-12-10:before:3']);
    expect(on(l, '2026-12-10')).toEqual(['loan_due C:loan:L:2026-12-10:today']);
    expect(on(l, '2026-12-11')).toEqual(['loan_overdue C:loan:L:2026-12-10:late:0']);
    expect(on(loan({ schedule: 'one_time', due_date: '2026-12-10' }), '2026-12-10')).toEqual(['loan_due C:loan:L:2026-12-10:today']);
    expect(on(loan({ closed_on: '2026-10-10' }), '2026-12-11')).toEqual([]);
    expect(lastLoanDue(loan({ schedule: 'emi', tenure_months: 12 }).record, '2026-12-11')).toBe('2026-12-10');
  });

  it('can be switched off by the owner', () => {
    expect(remindersFor({ id: 'C', agreements: [agreement()], loans: [] }, { days_before: [], on_due_day: false, overdue_every: 0 }, '2026-12-05')).toEqual([]);
  });
});
