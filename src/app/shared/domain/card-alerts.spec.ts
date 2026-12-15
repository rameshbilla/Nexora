import { parseBankAlert } from './bank-alert-parser';
import { isCardBillPaymentDebit, parseCardPayment } from './card-statement';
import { nonTransactionReason } from './txn-filter';

/** Synthetic credit card alerts (slice, AU, OneCard and others). */
describe('credit card alerts', () => {
  it.each([
    ['Your slice card was used for a transaction of Rs 349 at NETFLIX on 12-Dec-26.', 34900],
    [
      'Dear Cardholder, a transaction of INR 2,000.00 has been made on your AU Bank Credit Card ending 1234 at FLIPKART on 12-12-26. Available Credit Limit is INR 30,000.',
      200000,
    ],
    [
      'Rs.1,250.00 txn on your Kotak Credit Card XX1234 at AMAZON on 12/12/2026. Avl limit Rs.48,750.',
      125000,
    ],
    ['Transaction of Rs 649 made on your Credit Card XX1234 at NETFLIX on 12-12-26.', 64900],
    [
      'Alert: You have done a transaction of INR 500 on your RBL credit card xx1234 at AMAZON.',
      50000,
    ],
  ])('reads a card spend: %s', (text, amount) => {
    const p = parseBankAlert(text, new Date('2026-12-13T10:00:00'))!;
    expect(p).not.toBeNull();
    expect(p.direction).toBe('debit');
    expect(p.amount).toBe(amount);
  });

  it('confirms a card spend with the card digits without needing a reference number', () => {
    const p = parseBankAlert(
      'Dear Customer, your AU Bank Credit Card XX1234 has been used for INR 1,250.00 at AMAZON PAY on 12-12-2026.',
    )!;
    expect(p.bank).toBe('AU Small Finance Bank');
    expect(p.confidence).toBeGreaterThanOrEqual(0.85);
  });

  it.each([
    'Payment of ₹5,000 received for your slice bill. Thank you! -slice',
    'We have received Rs 5,000 towards your slice repayment. Thank you!',
    'Your AU Credit Card XX1234 has been credited with INR 5,000.00 on 12-12-26.',
    'Rs 5000 received in your Credit Card a/c XX1234 on 12-12-26.',
    'Your payment of Rs.5,000 towards Credit Card XX1234 has been processed successfully.',
    'Credit of INR 5,000.00 received on your OneCard ending 1234. Thank you!',
    'Rs 5,000 credited to Card XX1234 on 12-DEC-26. Ref: UPI 123456789012',
  ])('treats a card bill payment as a settlement, not income: %s', (text) => {
    expect(parseBankAlert(text)).toBeNull();
    expect(nonTransactionReason(text)).toContain('credit card bill payment');
    expect(parseCardPayment(text)?.amount).toBe(500000);
  });

  it('keeps refunds on a card and bank credits as credits', () => {
    expect(
      parseBankAlert('Rs 500 refund credited to your AU Credit Card XX1234 from AMAZON')?.direction,
    ).toBe('credit');
    expect(
      parseCardPayment('Rs 500 refund credited to your AU Credit Card XX1234 from AMAZON'),
    ).toBeNull();
    expect(
      parseBankAlert(
        'Rs 500 credited to your a/c XX4521 linked to debit card XX9999 via UPI from Ramesh',
      )?.direction,
    ).toBe('credit');
  });

  it('does not read a card promotion as a spend', () => {
    expect(
      parseBankAlert(
        'Use your slice card for a purchase of Rs 999 and get 10% cashback up to Rs 100',
      ),
    ).toBeNull();
  });
});

describe('credit card bill paid from a bank account', () => {
  it.each([
    'Rs.5000 debited from A/c XX4521 towards payment of Credit Card XX1234 on 12-12-26',
    'Rs 5,000 debited from A/c XX4521 for CC bill payment. Ref 123456',
    'Rs.5000.00 debited from a/c XX4521 to VPA cred.club@axisbank UPI Ref 412399887766',
    'Sent Rs.3,200.00 From HDFC Bank A/C x4521 To CRED On 12/12/26 Ref 412399887766',
    'Rs 2,000 debited from A/c XX4521 for slice repayment',
  ])('is a transfer, not an expense: %s', (text) => {
    expect(isCardBillPaymentDebit(text)).toBe(true);
  });

  it.each([
    'Rs.640.00 debited from A/c XX4521 on 20-11-26 to VPA zomato@hdfc UPI Ref 412399887766',
    'Rs.1,250 spent on your HDFC Credit Card XX1234 at AMAZON',
    'Rs 500 debited from A/c XX4521 to Credit Ramesh Kumar',
  ])('is a normal debit: %s', (text) => {
    expect(isCardBillPaymentDebit(text)).toBe(false);
  });
});
