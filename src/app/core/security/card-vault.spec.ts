import { cardDigits, detectNetwork, expiryValid, formatCardNumber, luhnValid } from './card-vault.service';

// Standard public test numbers (not real cards).
describe('card number helpers', () => {
  it('validates with the Luhn checksum', () => {
    expect(luhnValid('4111 1111 1111 1111')).toBe(true);
    expect(luhnValid('5555555555554444')).toBe(true);
    expect(luhnValid('378282246310005')).toBe(true);
    expect(luhnValid('4111 1111 1111 1112')).toBe(false);
    expect(luhnValid('1234')).toBe(false);
  });

  it('formats and detects the network', () => {
    expect(formatCardNumber('4111111111111111')).toBe('4111 1111 1111 1111');
    expect(formatCardNumber('378282246310005')).toBe('3782 822463 10005');
    expect(detectNetwork('4111111111111111')).toBe('Visa');
    expect(detectNetwork('5555555555554444')).toBe('Mastercard');
    expect(detectNetwork('378282246310005')).toBe('Amex');
    expect(detectNetwork('6521123412341234')).toBe('RuPay');
    expect(cardDigits('4111-1111 1111')).toBe('411111111111');
  });

  it('checks expiry as MM/YY and not in the past', () => {
    const today = new Date(2026, 10, 30);
    expect(expiryValid('11/26', today)).toBe(true);
    expect(expiryValid('10/26', today)).toBe(false);
    expect(expiryValid('13/27', today)).toBe(false);
    expect(expiryValid('08/31', today)).toBe(true);
  });
});
