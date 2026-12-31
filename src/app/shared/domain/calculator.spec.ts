import { emiCalc, evaluate, fdCalc, formatNumber, gstCalc, lumpsumCalc, rdCalc, sipCalc, typeKey } from './calculator';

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

describe('typeKey', () => {
  /** "|" marks the cursor. */
  const type = (from: string, ...keys: string[]) => {
    let s = { expr: from.replace('|', ''), at: from.indexOf('|') };
    for (const k of keys) s = typeKey(s, k);
    return s.expr.slice(0, s.at) + '|' + s.expr.slice(s.at);
  };

  it('types at the end as before', () => {
    expect(type('|', '1', '2', '+', '×', '3', '.', '5', '.', '%')).toBe('12×3.5%|');
    expect(type('|', '( )', '1', '+', '2', '( )', '4')).toBe('(1+2)×4|');
    expect(type('|', '+', '−', '5')).toBe('−5|');
    expect(type('5×|', '−', '3')).toBe('5×−3|');
  });

  it('inserts and deletes in the middle of a number', () => {
    expect(type('9|56', '1')).toBe('91|56');
    expect(type('95|6', '⌫', '7')).toBe('97|6');
    expect(type('|956', '⌫')).toBe('|956');
    expect(type('9|56', '.')).toBe('9.|56');
    expect(type('9|5.6', '.')).toBe('9|5.6');
    expect(type('9|56', '+')).toBe('9+|56');
  });

  it('changes an operator next to the cursor and keeps minus signs', () => {
    expect(type('12|+3', '×')).toBe('12×|3');
    expect(type('12+|3', '×')).toBe('12×|3');
    expect(type('12×|−3', '+')).toBe('12+|−3');
    expect(type('|−3', '−')).toBe('|−3');
    expect(type('−|3', '×')).toBe('−|3');
  });

  it('keeps brackets and percent valid', () => {
    expect(type('(1|2', '( )')).toBe('(1)|×2');
    expect(type('(1+2|+3)', '( )')).toBe('(1+2×(|+3)');
    expect(type('|(1+2)', '5')).toBe('5|×(1+2)');
    expect(type('1|2', '%')).toBe('1|2');
  });
});
