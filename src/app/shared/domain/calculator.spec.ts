import { emiCalc, evaluate, fdCalc, formatNumber, gstCalc, lumpsumCalc, rdCalc, sipCalc } from './calculator';

describe('calculator keypad', () => {
  it('follows operator precedence and brackets', () => {
    expect(evaluate('2+3×4')).toBe(14);
    expect(evaluate('(2+3)×4')).toBe(20);
    expect(evaluate('10÷4')).toBe(2.5);
    expect(evaluate('-5+2')).toBe(-3);
    expect(evaluate('2×-3')).toBe(-6);
    expect(evaluate('1,00,000+1')).toBe(100001);
  });

  it('removes floating-point noise', () => {
    expect(evaluate('0.1+0.2')).toBe(0.3);
    expect(evaluate('1.1×3')).toBe(3.3);
  });

  it('handles % like a phone calculator', () => {
    expect(evaluate('200+10%')).toBe(220);
    expect(evaluate('200−10%')).toBe(180);
    expect(evaluate('200×10%')).toBe(20);
    expect(evaluate('10%')).toBe(0.1);
    expect(evaluate('50%×200')).toBe(100);
  });

  it('returns null for incomplete or invalid input', () => {
    expect(evaluate('')).toBeNull();
    expect(evaluate('2+')).toBeNull();
    expect(evaluate('(2+3')).toBeNull();
    expect(evaluate('5÷0')).toBeNull();
    expect(evaluate('1.2.3')).toBeNull();
    expect(evaluate('alert(1)')).toBeNull();
  });

  it('formats in Indian grouping', () => {
    expect(formatNumber(1234567.891)).toBe('12,34,567.891');
    expect(formatNumber(-42)).toBe('-42');
  });
});

describe('money calculators', () => {
  it('EMI matches the standard formula', () => {
    const r = emiCalc(1_000_000, 8.5, 240)!;
    expect(Math.round(r.emi)).toBe(8678);
    expect(r.schedule).toHaveLength(20);
    expect(r.schedule[19].balance).toBe(0);
    expect(Math.round(r.total - r.interest)).toBe(1_000_000);
    expect(emiCalc(120_000, 0, 12)!.emi).toBe(10_000);
    expect(emiCalc(0, 8, 12)).toBeNull();
  });

  it('SIP and lump sum growth', () => {
    const s = sipCalc(5000, 12, 10)!;
    expect(s.invested).toBe(600_000);
    expect(Math.round(s.value)).toBe(1_161_695);
    expect(sipCalc(1000, 0, 1)!.value).toBe(12_000);
    expect(Math.round(lumpsumCalc(100_000, 10, 2)!.value)).toBe(121_000);
  });

  it('FD and RD maturity', () => {
    expect(Math.round(fdCalc(100_000, 7, 12)!.value)).toBe(107_186);
    const rd = rdCalc(1000, 7, 12)!;
    expect(rd.invested).toBe(12_000);
    expect(rd.value).toBeGreaterThan(12_400);
    expect(rd.value).toBeLessThan(12_500);
  });

  it('GST add and remove', () => {
    expect(gstCalc(1000, 18, 'add')).toEqual({ base: 1000, gst: 180, total: 1180, half: 90 });
    expect(gstCalc(1180, 18, 'remove')).toEqual({ base: 1000, gst: 180, total: 1180, half: 90 });
  });
});
