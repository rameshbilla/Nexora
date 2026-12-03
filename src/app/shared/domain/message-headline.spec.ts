import { messageHeadline } from './txn-label';

// Made-up alerts in common Indian bank formats.
describe('messageHeadline', () => {
  it('names the payee of a debit and the sender of a credit', () => {
    expect(messageHeadline({ subject: '', snippet: 'Rs.500.00 debited from A/c XX1234 on 02-12-26 trf to RAMESH B Ref 6123. Not you? Call 1800' })).toBe('Debited to Ramesh B');
    expect(messageHeadline({ subject: '', snippet: 'Your A/c XX1234 credited with Rs.2,000.00 on 02-12-26 from SUSMITHA via UPI Ref 6124' })).toBe('Credited from Susmitha');
  });

  it('returns null for messages that are not money alerts', () => {
    expect(messageHeadline({ subject: 'Hello', snippet: 'Your OTP is 123456' })).toBeNull();
  });
});
