import { cleanOtp, displayIdentifier, normalizePhone, parseIdentifier } from './identifier';

describe('auth identifiers', () => {
  it('normalises Indian mobile numbers to E.164', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('098765-43210')).toBe('+919876543210');
    expect(normalizePhone('+91 98765 43210')).toBe('+919876543210');
    expect(normalizePhone('919876543210')).toBe('+919876543210');
    expect(normalizePhone('+14155550123')).toBe('+14155550123');
  });

  it('rejects numbers that are not mobiles', () => {
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('+91 12345 67890')).toBeNull();
    expect(normalizePhone('abc')).toBeNull();
  });

  it('tells an email from a mobile number', () => {
    expect(parseIdentifier(' Me@Example.com ')).toEqual({ kind: 'email', value: 'me@example.com' });
    expect(parseIdentifier('9876543210')).toEqual({ kind: 'phone', value: '+919876543210' });
    expect(parseIdentifier('me@')).toBeNull();
    expect(displayIdentifier({ kind: 'phone', value: '+919876543210' })).toBe('+91 98765 43210');
  });

  it('accepts 6–10 digit codes', () => {
    expect(cleanOtp('123 456')).toBe('123456');
    expect(cleanOtp('12345')).toBeNull();
  });
});
