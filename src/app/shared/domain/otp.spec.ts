import { extractOtp, isOtpExpired, looksLikeOtp, otpExpiry, otpTimeLeft } from './otp';

describe('otp', () => {
  it('detects and extracts codes', () => {
    expect(extractOtp('482913 is your OTP for login. Valid 10 mins.')).toBe('482913');
    expect(extractOtp('Your verification code is 7731')).toBe('7731');
    expect(extractOtp('Use OTP 660152 to verify')).toBe('660152');
    expect(looksLikeOtp('Rs 500 debited from your account')).toBe(false);
    expect(extractOtp('Rs 500 debited from your account')).toBeNull();
  });

  it('expires after 48 hours', () => {
    const received = new Date('2026-04-10T10:00:00Z');
    const exp = otpExpiry(received).toISOString();
    expect(exp).toBe('2026-04-12T10:00:00.000Z');
    expect(isOtpExpired(exp, new Date('2026-04-12T09:59:00Z'))).toBe(false);
    expect(isOtpExpired(exp, new Date('2026-04-12T10:00:00Z'))).toBe(true);
    expect(otpTimeLeft(exp, new Date('2026-04-11T07:00:00Z'))).toBe('Expires in 1d 3h');
    expect(otpTimeLeft(exp, new Date('2026-04-13T00:00:00Z'))).toBe('Expired');
  });
});
