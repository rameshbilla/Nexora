import { amountsIn, searchAmount } from './amount-search';

describe('amount search', () => {
  it('reads amounts typed in a search box', () => {
    expect(searchAmount('500')).toBe(500_00);
    expect(searchAmount('₹1,250')).toBe(1_250_00);
    expect(searchAmount('Rs 99.50')).toBe(99_50);
    expect(searchAmount('1.2k')).toBe(1_200_00);
    expect(searchAmount('swiggy')).toBeNull();
  });

  it('finds amounts written in a message', () => {
    expect(amountsIn('Sent Rs.1,250.00 From HDFC Bank A/C *0522. Avl Bal INR 5,000')).toEqual([1_250_00, 5_000_00]);
  });
});
