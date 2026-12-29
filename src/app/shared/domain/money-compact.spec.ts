import { formatInr, formatInrCompact } from './money';

const rs = (n: number) => Math.round(n * 100);

describe('formatInrCompact', () => {
  it.each([
    [161_778, '₹1.62L'], [12_45_678, '₹12.46L'], [17_017, '₹17,017'], [1_25_00_000, '₹1.25Cr'],
    [0, '₹0'], [99_999, '₹99,999'], [1_00_000, '₹1L'], [1_50_000, '₹1.5L'], [1_234_56_78_901, '₹1,234.57Cr'],
  ])('%i → %s', (rupees, text) => expect(formatInrCompact(rs(rupees))).toBe(text));

  it('carries rounding over to the next unit', () => {
    expect(formatInrCompact(rs(99_999.6))).toBe('₹1L');
    expect(formatInrCompact(rs(99_99_999))).toBe('₹1Cr');
    expect(formatInrCompact(rs(99_99_000))).toBe('₹99.99L');
  });

  it('keeps the sign, and never shows "-₹0"', () => {
    expect(formatInrCompact(rs(-2_50_000))).toBe('-₹2.5L');
    expect(formatInrCompact(rs(-500))).toBe(formatInr(rs(-500)));
    expect(formatInrCompact(-20)).toBe('₹0');
    expect(formatInrCompact(NaN)).toBe('—');
  });

  it('keeps whole rupees while they fit the given room', () => {
    expect(formatInrCompact(rs(161_778), 9)).toBe('₹1,61,778');
    expect(formatInrCompact(rs(161_778.5), 9)).toBe('₹1,61,779');
    expect(formatInrCompact(rs(12_45_678), 9)).toBe('₹12.46L');
  });
});
