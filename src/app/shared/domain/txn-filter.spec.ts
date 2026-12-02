import { parseBankAlert } from './bank-alert-parser';
import { nonTransactionReason } from './txn-filter';

// Synthetic messages modelled on common Indian bank / UPI / broker formats (no real data).

const GENUINE: Array<[string, 'credit' | 'debit', number]> = [
  ['Rs.1,850.00 debited from A/c XX4521 on 22-04-26 to VPA bses@hdfcbank UPI Ref 412345678901. Not you? Call 18002586161 -HDFC Bank', 'debit', 185000],
  ['INR 75,000.00 credited to your A/c XX4521 on 25-Apr-26 by NEFT. Avl Bal INR 1,02,334.50. Ref N1152600123', 'credit', 7500000],
  ['Sent Rs.500.00 From HDFC Bank A/C x4521 To swiggy@icici On 12/11/26 Ref 631512345678 Not You? Call 18002586161', 'debit', 50000],
  ['Received Rs.2,000.00 in your Kotak Bank AC X9876 from amit@okaxis on 12-11-26. UPI Ref:631598765432.', 'credit', 200000],
  ['Dear UPI user A/C X1234 debited by 50.0 on date 12Nov26 trf to SURESH STORES Refno 631511112222. If not u? call 1800111109 -SBI', 'debit', 5000],
  ['Spent Rs 2,499 on HDFC Bank Card x7788 at AMAZON on 2026-11-12:14:02:11. Avl Lmt Rs 1,20,000. Not you? SMS BLOCK 7788 to 7308080808', 'debit', 249900],
  ['Rs 13,428.00 debited from your A/c XX4521 towards IPO allotment of ABC LTD on 15-11-26. -HDFC Bank', 'debit', 1342800],
  ['Your EMI of Rs 5,200 for loan XX9911 has been debited from A/c XX4521 on 05-11-26. Next EMI due on 05-12-26.', 'debit', 520000],
  ['Rs 649.00 debited from A/c XX4521 via e-mandate for NETFLIX on 03-11-26. UMRN ICIC7021234567', 'debit', 64900],
  ['Refund of Rs 499.00 for failed transaction has been credited to your A/c XX4521 on 10-11-26. -ICICI Bank', 'credit', 49900],
  ['Your a/c no. XXXXXXXX1234 is debited for Rs.850.00 on 20-04-2026 and credited to a/c XXXXXX9876 (UPI Ref no 412300011122)', 'debit', 85000],
  ['ATM withdrawal of Rs 2,000.00 from A/c XX4521 on 11-11-26 at SBI ATM KORAMANGALA. Avl bal Rs 45,120.00', 'debit', 200000],
  // Paying the card bill FROM the bank account is a real debit.
  ['Rs 15,000.00 debited from A/c XX4521 and credited to HDFC Bank Credit Card XX7788 on 12-11-26. UPI Ref 631544441111', 'debit', 1500000],
  ['Payment of Rs 499 to Netflix is successful. Rs 499.00 debited from A/c XX4521 on 03-11-26. Ref 631500001111', 'debit', 49900],
  // Card / autopay debits worded without "debited" (e.g. a Netflix renewal on a card).
  ['INR 649.00 charged on Axis Bank Card XX7788 at NETFLIX on 01-12-26. Avl Lmt INR 1,20,000.', 'debit', 64900],
  ['Transaction of Rs 649.00 on your SBI Credit Card ending 7788 at NETFLIX.COM has been successfully processed on 01/12/26.', 'debit', 64900],
  ['Standing Instruction of Rs 649 for NETFLIX executed successfully on your HDFC Bank Card XX7788 on 01-12-26.', 'debit', 64900],
  ['UPDATE: INR 649.00 debited from HDFC Bank XX4521 on 01-DEC-26. Info: ACH D- NETFLIX ENTERTAINMENT. Avl bal: INR 45,120.00', 'debit', 64900],
  // A refund to the card is money back.
  ['Refund of Rs 499.00 credited to your HDFC Bank Credit Card XX7788 for AMAZON on 10-11-26.', 'credit', 49900],
];

const NOT_TRANSACTIONS: string[] = [
  // The IPO / ASBA cases from the report.
  'UPI Mandate request of Rs 13428 received from ABC LTD IPO via NSE. Open your UPI app and accept to block the amount. Valid till 18-11-26.',
  'Mandate request for INR 13,428.00 from XYZ LIMITED - IPO has been received. Approve the mandate in BHIM before 5 PM on 18-Nov.',
  'Rs.13,428.00 blocked in your A/c XX4521 for IPO application ABC LTD (ASBA). Amount will be debited on allotment.',
  'Rs 13,428.00 unblocked in your A/c XX4521 for IPO ABC LTD as shares were not allotted.',
  'Your bid for IPO ABC LTD of Rs 13,428 has been received and submitted to the exchange.',
  // Requests and approvals.
  'amit@okaxis has requested Rs.500.00 from you. Pay using your UPI app. Ignore if not known.',
  'Collect request of Rs 1,200 received from merchant@ybl. Tap to approve in PhonePe.',
  'Autopay request: NETFLIX will be debited Rs 649 on 03-12-26. Kindly approve the mandate.',
  // Future / scheduled.
  'Rs 1,000 will be debited from your A/c XX4521 on 05-12-26 towards SIP in ABC Flexi Cap Fund.',
  'Your refund of Rs 499 has been initiated and will reflect in 5-7 working days.',
  // Failed.
  'Transaction of Rs 2,500.00 on your card x7788 at FLIPKART has been declined due to insufficient balance.',
  'UPI payment of Rs 300 to raju@ybl failed. Any amount debited will be reversed automatically.',
  // Bills, dues, statements, offers, balances.
  'Your Airtel bill of Rs 999.00 is due on 15-11-26. Pay now to avoid late fee.',
  'HDFC Credit Card statement: Total amount due Rs 12,345.00, minimum due Rs 620.00, due date 20-11-26.',
  'Payment of Rs 12,345.00 received towards your HDFC Bank Credit Card ending 7788. Thank you.',
  'Congratulations! You are eligible for a pre-approved personal loan of Rs 5,00,000. Apply now.',
  'Available balance in your A/c XX4521 is Rs 45,120.00 as on 12-11-26.',
  // Credit card bill payments credited to the card: a transfer, not income.
  'Payment of Rs 15,000.00 has been credited to your HDFC Bank Credit Card XX7788 on 12-11-26.',
  'Dear Cardmember, payment of INR 5,000 received on your SBI Card ending 7788 has been posted to your account.',
  'Your ICICI Bank Credit Card XX7788 payment of Rs 12,000 is credited. Thank you.',
  'Rs 8,500.00 credited to your Axis Bank Credit Card XX7788 towards bill payment on 12-11-26.',
  // Payment-success confirmations from merchants / billers / apps (the bank alert already counts them).
  'We have received your payment of Rs 999.00 for Airtel mobile 98XXXXXX10. Thank you.',
  'Payment of Rs 499 to Netflix is successful. Txn ID NFX12345.',
  'Recharge of Rs 299 successful for Jio number 98XXXXXX10.',
  'Payment successful! Rs 1,250 paid to BESCOM for account 1234567. Transaction ID T2611121234.',
  'Thank you for your payment of Rs 2,340 towards your electricity bill.',
  // Wallet top-ups: own money moved, not income.
  'Rs 2,000 added to your Paytm Wallet. Updated balance Rs 2,150.',
];

describe('transaction filter', () => {
  it.each(GENUINE)('keeps a real transaction: %s', (text, direction, amount) => {
    expect(nonTransactionReason(text)).toBeNull();
    const p = parseBankAlert(text);
    expect(p).not.toBeNull();
    expect(p!.direction).toBe(direction);
    expect(p!.amount).toBe(amount);
  });

  it.each(NOT_TRANSACTIONS)('rejects a non-transaction: %s', (text) => {
    expect(nonTransactionReason(text)).not.toBeNull();
    expect(parseBankAlert(text)).toBeNull();
  });

  it('server copy of the rules matches this one', async () => {
    const fs = await import('node:fs');
    const app = fs.readFileSync('src/app/shared/domain/txn-filter.ts', 'utf8');
    const server = fs.readFileSync('supabase/functions/_shared/txn-filter.ts', 'utf8').split('\n').slice(2).join('\n');
    expect(server.trim()).toBe(app.trim());
  });

  it('explains why the IPO mandate is ignored', () => {
    expect(nonTransactionReason(NOT_TRANSACTIONS[0])).toBe('payment or mandate request');
    expect(nonTransactionReason(NOT_TRANSACTIONS[2])).toBe('amount blocked or released, not moved');
  });
});
