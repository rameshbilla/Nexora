import { amountTokens, ease, frameText, rupeeText, shouldCount } from './count-anim';

describe('count animation', () => {
  it('finds rupee amounts with Indian grouping and paise', () => {
    expect(amountTokens('Payable ₹1,44,761').map((t) => t.value)).toEqual([14476100]);
    expect(amountTokens('−₹1,250.50').map((t) => [t.value, t.decimals])).toEqual([[125050, true]]);
    expect(amountTokens('₹999 of ₹12,000').map((t) => t.value)).toEqual([99900, 1200000]);
    expect(amountTokens('₹ • • • • •')).toEqual([]);
    expect(amountTokens('no money')).toEqual([]);
  });

  it('builds frames and ends on the exact text', () => {
    const text = 'Spent ₹1,000.50 today';
    const tokens = amountTokens(text);
    expect(frameText(text, tokens, 0)).toBe('Spent ₹0 today');
    expect(frameText(text, tokens, 1)).toBe(text);
    expect(frameText('₹200', amountTokens('₹200'), 0, [10000])).toBe('₹100');
    expect(rupeeText(14476100, false)).toBe('₹1,44,761');
    expect(ease(0.5)).toBeCloseTo(0.875);
  });

  it('skips zero amounts and long paragraphs', () => {
    expect(shouldCount('₹0')).toBe(false);
    expect(shouldCount('₹5,000')).toBe(true);
    expect(shouldCount('A long explanation that mentions ₹5,000 among many other words and goes on and on')).toBe(false);
  });
});
