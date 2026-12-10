import { canCheckBalance, cleanPhone, parseBalanceReply, suggestedNumber } from './balance-enquiry';

describe('balance enquiry: reading the bank reply', () => {
  it('reads common reply formats', () => {
    expect(parseBalanceReply('Dear Customer, Avl Bal in A/c XX1234 as on 09-DEC-26 10:15 is INR 12,345.67. -HDFC Bank')).toEqual({ balance: 1234567, accountLast4: '1234' });
    expect(parseBalanceReply('Your A/C XXXXX5678 has an available balance of Rs 5,000.00 as on 09/12/2026. -SBI')).toEqual({ balance: 500000, accountLast4: '5678' });
    expect(parseBalanceReply('Avl Bal: Rs.2,10,000.50 Clr Bal: Rs.2,10,000.50 for Acct No XX4321 - Axis Bank')).toEqual({ balance: 21000050, accountLast4: '4321' });
    expect(parseBalanceReply('Available balance is ₹ 870 in your account ending 9999')).toEqual({ balance: 87000, accountLast4: '9999' });
    // Axis Bank's reply (made-up numbers).
    expect(parseBalanceReply('Bal for your Axis Bank A/c no. XX1234 - INR 54321.50. Click https://example.com/x to avail special benefits.')).toEqual({ balance: 5432150, accountLast4: '1234' });
  });

  it('reads a negative (overdrawn) balance', () => {
    expect(parseBalanceReply('Avl Bal for A/c XX1234 is INR -1,500.00')?.balance).toBe(-150000);
  });

  it('ignores transaction alerts (the alert parser handles those)', () => {
    expect(parseBalanceReply('Rs 500 debited from A/c XX1234 on 09-12-26. Avl Bal Rs 12,000')).toBeNull();
    expect(parseBalanceReply('INR 2,000 credited to A/c XX1234. Avl Bal INR 14,000')).toBeNull();
  });

  it('ignores offers and rules that mention a balance', () => {
    expect(parseBalanceReply('Maintain a minimum balance of Rs 10,000 in A/c XX1234 to avoid charges')).toBeNull();
    expect(parseBalanceReply('Average monthly balance of Rs 5,000 required for your account XX1234')).toBeNull();
    expect(parseBalanceReply('Get a pre-approved loan up to Rs 5,00,000. Available balance offer!')).toBeNull();
  });

  it('needs an account number or "available / clear" wording', () => {
    expect(parseBalanceReply('Balance is Rs 100')).toBeNull();
    expect(parseBalanceReply('Avl Bal Rs 100')).toEqual({ balance: 10000, accountLast4: null });
  });
});

describe('balance enquiry: numbers and accounts', () => {
  it('suggests numbers only for banks with an agreed number', () => {
    expect(suggestedNumber({ bank_name: 'HDFC Bank' })).toBe('18002703333');
    expect(suggestedNumber({ bank_name: 'State Bank of India' })).toBe('09223766666');
    expect(suggestedNumber({ bank_name: 'IDFC FIRST Bank' })).toBe('18002700720');
    expect(suggestedNumber({ bank_name: 'Canara Bank' })).toBeNull();
    // Equitas is recognised, but no number is agreed on: the user enters it.
    expect(suggestedNumber({ bank_name: 'Equitas Small Finance Bank' })).toBeNull();
    expect(suggestedNumber({ bank_name: 'My local co-op' })).toBeNull();
  });

  it('cleans phone numbers', () => {
    expect(cleanPhone(' 1800 270 3333 ')).toBe('18002703333');
    expect(cleanPhone('+91 (922) 376-6666')).toBe('+919223766666');
    expect(cleanPhone('12345')).toBeNull();
    expect(cleanPhone('tel:123456789')).toBeNull();
  });

  it('offers the check for accounts that hold money only', () => {
    expect(canCheckBalance({ account_type: 'savings', is_own: true })).toBe(true);
    expect(canCheckBalance({ account_type: 'debit_card', is_own: true })).toBe(true);
    expect(canCheckBalance({ account_type: 'credit_card', is_own: true })).toBe(false);
    expect(canCheckBalance({ account_type: 'savings', is_own: false })).toBe(false);
  });
});
