import { Message } from '../models/domain';
import { buildMandates, classifyFee, findFees, parseRefundStarted, refundComplaint, summariseFees, trackRefunds } from './money-care';
import { txn } from './testing/factories';

let n = 0;
function msg(snippet: string, received: Date, sender = 'VM-HDFCBK'): Message {
  n++;
  return {
    id: `m${n}`, user_id: 'u', created_at: '', updated_at: '', deleted_at: null, connected_account_id: null, channel: 'sms', external_id: `x${n}`,
    sender, subject: '', snippet, received_at: received.toISOString(), category: 'banking', category_source: 'rule', confidence: null, is_important: false, is_read: false, is_archived: false,
  };
}
const d = (m: number, day: number, h = 10) => new Date(2026, m, day, h);

describe('bank fees', () => {
  it('recognises common charges and ignores waivers, reminders and refunds', () => {
    expect(classifyFee('Rs.17.70 debited from A/c XX4521 towards SMS charges for the quarter')).toBe('sms');
    expect(classifyFee('Rs 23.60 debited from your a/c XX4521 for ATM transaction charges incl GST')).toBe('atm');
    expect(classifyFee('Rs.590.00 debited towards Non-Maintenance of Average Monthly Balance charges')).toBe('min_balance');
    expect(classifyFee('Late payment fee of Rs 950 has been charged on your Credit Card XX1234')).toBe('late_fee');
    expect(classifyFee('Finance charges of Rs 1,245.30 debited to your credit card XX1234')).toBe('interest');
    expect(classifyFee('Annual fee of Rs 499 + GST levied on your card XX1234')).toBe('annual');
    expect(classifyFee('Rs 2,000 debited for ECS return charges on A/c XX4521')).toBe('bounce');
    expect(classifyFee('Annual fee on your card has been waived')).toBeNull();
    expect(classifyFee('Pay by 15 Dec to avoid late payment charges')).toBeNull();
    expect(classifyFee('Rs 499 debited at AMAZON on card XX1234')).toBeNull();
  });

  it('totals fees from transactions and from messages, once each', () => {
    const sms = msg('Rs.17.70 debited from A/c XX4521 towards SMS charges', d(10, 3));
    const lone = msg('Rs.590.00 debited towards Non-Maintenance of Minimum Balance charges A/c XX4521', d(10, 5), 'AX-SBIINB');
    const items = findFees([txn({ id: 'tf', amount: 17_70, source_message_id: sms.id, txn_at: d(10, 3).toISOString() })], [sms, lone]);
    expect(items).toHaveLength(2);
    const s = summariseFees(items, new Date(2026, 0, 1), d(11, 1));
    expect(s.total).toBe(17_70 + 590_00);
    expect(s.byKind[0]).toMatchObject({ kind: 'min_balance', amount: 590_00 });
    expect(s.byBank.map((b) => b.bank)).toContain('State Bank of India');
  });
});

describe('refunds', () => {
  it('reads refund-initiated messages from merchants', () => {
    expect(parseRefundStarted('Refund of Rs 1,299.00 for your Amazon order 408-1234567-1234567 has been initiated. It will reflect in 3-5 business days.')).toMatchObject({
      merchant: 'Amazon', amount: 1_299_00, days: 5, working: true,
    });
    expect(parseRefundStarted('Your IRCTC ticket PNR 4512345678 is cancelled. Refund of Rs 845 will be credited within 7 days.')).toMatchObject({ merchant: 'IRCTC', amount: 845_00, days: 7, working: false, reference: '4512345678' });
    expect(parseRefundStarted('Refund of Rs 500 has been credited to your account')).toBeNull();
  });

  it('marks refunds received when the credit arrives and overdue when it does not', () => {
    const a = msg('Refund of Rs 1,299.00 for your Amazon order has been initiated. It will reflect in 3-5 business days.', d(10, 2), 'AMAZON');
    const f = msg('Flipkart: refund of Rs.2,499 for order OD12345678901 initiated, will be credited in 5-7 business days', d(10, 3), 'FLPKRT');
    const z = msg('Your Swiggy order was cancelled. Refund of Rs 349 initiated, will be credited within 5 working days', d(10, 28), 'SWIGGY');
    const credit = txn({ id: 'cr', direction: 'credit', amount: 1_299_00, counterparty: 'AMAZON REFUND', txn_at: d(10, 6).toISOString() });
    const list = trackRefunds([a, f, z], [credit], d(11, 1));
    expect(list.find((r) => r.merchant === 'Amazon')).toMatchObject({ state: 'received', creditId: 'cr' });
    expect(list.find((r) => r.merchant === 'Flipkart')).toMatchObject({ state: 'overdue', reference: 'OD12345678901' });
    expect(list.find((r) => r.merchant === 'Swiggy')?.state).toBe('waiting');
    expect(list[0].state).toBe('overdue');
    expect(refundComplaint(list[0])).toContain('Rs 2499.00');
  });
});

describe('autopay / mandates', () => {
  it('builds each mandate from setup, pre-debit, debit and cancel messages', () => {
    const msgs = [
      msg('Your UPI-Mandate for Rs.649.00 is successfully created towards NETFLIX from A/c No XX4521. Frequency: Monthly -HDFC Bank', d(8, 1)),
      msg('Rs.649.00 will be debited from your A/c XX4521 on 05-12-2026 towards NETFLIX for UPI Mandate. -HDFC Bank', d(11, 4, 9)),
      msg('Mandate registered successfully for Rs 5000.00 towards ZERODHA BROKING, frequency: Monthly, UMRN HDFC7000000012345', d(5, 10)),
      msg('Your UPI Mandate for Spotify has been revoked successfully. -HDFC Bank', d(10, 20)),
      msg('Your UPI-Mandate for Rs.119.00 is successfully created towards Spotify from A/c XX4521 -HDFC Bank', d(4, 1)),
      msg('Dear Investor, your IPO mandate request to block Rs 14,200 for XYZ Ltd', d(10, 1)),
    ];
    const list = buildMandates(msgs, d(11, 4, 12));
    const nf = list.find((m) => m.merchant === 'Netflix')!;
    expect(nf).toMatchObject({ type: 'upi', status: 'active', maxAmount: 649_00, frequency: 'monthly', nextDebitOn: '2026-12-05', nextDebitAmount: 649_00 });
    expect(list.find((m) => m.merchant === 'Zerodha Broking')).toMatchObject({ type: 'nach', maxAmount: 5_000_00 });
    expect(list.find((m) => m.merchant === 'Spotify')?.status).toBe('cancelled');
    expect(list.some((m) => /xyz/i.test(m.merchant))).toBe(false);
    expect(list[list.length - 1].status).toBe('cancelled');
  });
});
