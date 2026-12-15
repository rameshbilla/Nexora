import { consumerRefs, parseUtilityMessage, refLast4 } from './utility-bill';

/** Synthetic biller messages. */
const at = new Date('2026-12-10T10:00:00');

describe('utility bill messages', () => {
  it.each([
    ['Dear Consumer, TSSPDCL bill for USC No 112233445 for Nov-26 is Rs.850.00. Due date 20-12-2026. Pay online.', 85000, '2026-12-20', '112233445', 'electricity'],
    ['Your Airtel Xstream Fiber bill of Rs 1,178.82 for account 2012345678 is due on 18-Dec-2026.', 117882, '2026-12-18', '2012345678', 'internet'],
    ['HMWSSB: Water bill for CAN 123456789 Rs 420 due by 25/12/2026', 42000, '2026-12-25', '123456789', 'water'],
    ['BESCOM: Account ID 1234567890 Bill Amt Rs.1,045 Due Dt 22-12-2026', 104500, '2026-12-22', '1234567890', 'electricity'],
  ])('reads a bill: %s', (text, amount, due, ref, type) => {
    const n = parseUtilityMessage(text, at);
    expect(n).toEqual({ kind: 'bill', amount, dueDate: due, consumerRef: ref, billType: type });
  });

  it.each([
    ['Payment of Rs.850.00 received for USC No 112233445 on 12-12-2026. Thank you - TSSPDCL', 85000, '112233445'],
    ['Thank you for your payment of Rs 1178 towards Airtel Xstream Fiber account 2012345678.', 117800, '2012345678'],
  ])('reads a payment: %s', (text, amount, ref) => {
    expect(parseUtilityMessage(text, at)).toMatchObject({ kind: 'payment', amount, consumerRef: ref });
  });

  it.each([
    'Rs.640.00 debited from A/c XX4521 on 20-11-26 to VPA zomato@hdfc UPI Ref 412399887766',
    'HDFC Bank Credit Card XX1234 Statement: Total Amt Due Rs 12,345, Min Amt Due Rs 620, Due Date 15-12-2026',
    '482913 is your OTP to pay your electricity bill. Do not share.',
    'Get 10% cashback up to Rs 100 on your electricity bill payment!',
  ])('ignores: %s', (text) => {
    expect(parseUtilityMessage(text, at)).toBeNull();
  });

  it('finds consumer numbers and their last 4 digits', () => {
    expect(consumerRefs('USC: 1122-3344 and CA No. AB123456')).toEqual(['11223344', 'AB123456']);
    expect(refLast4('AB-12/3456')).toBe('3456');
    expect(refLast4('AB12')).toBeNull();
  });
});
