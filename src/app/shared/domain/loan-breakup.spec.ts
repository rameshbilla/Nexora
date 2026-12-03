import { emiFor, loanBreakup, prepaymentEffect } from './loan-math';

describe('loan breakup and prepayment', () => {
  // ₹30 lakh at 8.5% for 20 years.
  const P = 30_00_000_00;
  const emi = emiFor(P, 850, 240);

  it('splits paid EMIs into principal and interest; the whole term repays the principal', () => {
    const none = loanBreakup(P, 850, emi, 240, 0);
    expect(none.principalPaid).toBe(0);
    const half = loanBreakup(P, 850, emi, 240, 120);
    expect(half.principalPaid + half.balance).toBe(P);
    expect(half.interestPaid).toBeGreaterThan(half.principalPaid); // early EMIs are mostly interest
    const all = loanBreakup(P, 850, emi, 240, 240);
    expect(all.balance).toBeLessThan(100_00);
    expect(all.interestLeft).toBe(0);
  });

  it('a prepayment shortens the loan and saves interest', () => {
    const r = prepaymentEffect(P, 850, emi, 2_00_000_00);
    expect(r.monthsSaved).toBeGreaterThan(12);
    expect(r.interestSaved).toBeGreaterThan(2_00_000_00);
  });
});
