import { formatInr, parseRupees, percentChange } from './money';

describe('money', () => {
  it('formats with Indian digit grouping', () => {
    expect(formatInr(1_45_760_00)).toBe('₹1,45,760');
    expect(formatInr(32_50_000_00)).toBe('₹32,50,000');
    expect(formatInr(1850_50)).toBe('₹1,850.50');
  });

  it('parses rupee strings into paise', () => {
    expect(parseRupees('1,850')).toBe(185000);
    expect(parseRupees('₹ 1850.5')).toBe(185050);
    expect(parseRupees('Rs.799')).toBe(79900);
    expect(parseRupees('12.345')).toBeNull();
    expect(parseRupees('abc')).toBeNull();
    expect(parseRupees('')).toBeNull();
  });

  it('computes percent change', () => {
    expect(percentChange(112, 100)).toBe(12);
    expect(percentChange(90, 100)).toBe(-10);
    expect(percentChange(5, 0)).toBeNull();
  });
});
