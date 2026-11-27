import { parseBankAlert } from './bank-alert-parser';
import { transactionDedupeKey } from './dedupe';

describe('parseBankAlert (synthetic alerts)', () => {
  it('parses a UPI debit', () => {
    const p = parseBankAlert('Rs.1,850.00 debited from A/c XX4521 on 22-04-26 to VPA bses@hdfcbank UPI Ref 412345678901. -HDFC Bank')!;
    expect(p.direction).toBe('debit');
    expect(p.amount).toBe(185000);
    expect(p.accountLast4).toBe('4521');
    expect(p.txnDate).toBe('2026-04-22');
    expect(p.reference).toBe('412345678901');
    expect(p.channel).toBe('upi');
    expect(p.counterparty).toBe('bses@hdfcbank');
    expect(p.bank).toBe('HDFC Bank');
    expect(p.confidence).toBeGreaterThanOrEqual(0.85);
  });

  it('parses a salary credit with a month name', () => {
    const p = parseBankAlert('INR 75,000.00 credited to your A/c XX4521 on 25-Apr-26 by NEFT. Ref N1152600123')!;
    expect(p.direction).toBe('credit');
    expect(p.amount).toBe(7500000);
    expect(p.txnDate).toBe('2026-04-25');
    expect(p.channel).toBe('neft');
  });

  it('treats "debited … and credited to payee" as a debit', () => {
    const p = parseBankAlert('Your a/c no. XXXXXXXX1234 is debited for Rs.850.00 on 20-04-2026 and credited to a/c XXXXXX9876 (UPI Ref no 412300011122)')!;
    expect(p.direction).toBe('debit');
    expect(p.accountLast4).toBe('1234');
  });

  it('ignores OTP messages and non-transactions', () => {
    expect(parseBankAlert('Your OTP for txn of Rs.2,499 at AMAZON is 482913. Do not share.')).toBeNull();
    expect(parseBankAlert('Get 20% cashback on your next order!')).toBeNull();
  });

  it('gives the same dedupe key for the SMS and email copy of one alert', () => {
    const sms = parseBankAlert('Rs.850.00 debited from A/c XX4521 on 20-04-26 UPI Ref 412300011122')!;
    const mail = parseBankAlert('UPI debit alert: Rs 850 has been debited from account ending 4521 on 20/04/2026. UTR 412300011122')!;
    const key = (p: typeof sms) => transactionDedupeKey({ accountLast4: p.accountLast4, direction: p.direction, amount: p.amount, txnAt: `${p.txnDate}T12:00:00Z`, reference: p.reference });
    expect(key(sms)).toBe(key(mail));
  });
});
