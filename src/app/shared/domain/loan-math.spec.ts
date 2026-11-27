import { emiFor, firstEmiDate, nextEmiDate, paidPercent, remainingInstallments } from './loan-math';
import { loan } from './testing/factories';

describe('loan math', () => {
  it('computes a reducing-balance EMI', () => {
    // ₹10,00,000 at 12% for 12 months ≈ ₹88,849
    expect(Math.round(emiFor(10_00_000_00, 1200, 12) / 100)).toBe(88849);
    expect(emiFor(12_000_00, 0, 12)).toBe(1_000_00);
  });

  it('schedules EMIs from the month after the start date', () => {
    const l = loan({ start_date: '2026-01-15', emi_day: 5, tenure_months: 12 });
    expect(firstEmiDate(l)).toBe('2026-02-05');
    expect(nextEmiDate(l, new Date(2026, 1, 1))).toBe('2026-02-05');
    expect(nextEmiDate(l, new Date(2026, 1, 6))).toBe('2026-03-05');
    expect(remainingInstallments(l, new Date(2026, 1, 6))).toBe(11);
    expect(nextEmiDate(l, new Date(2027, 5, 1))).toBeNull();
  });

  it('reports repaid percent', () => {
    expect(paidPercent(loan({ principal: 100, outstanding: 25 }))).toBe(75);
  });
});
