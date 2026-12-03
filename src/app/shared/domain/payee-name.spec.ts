import { describeTransaction, messageHeadline } from './txn-label';
import { txn } from './testing/factories';

// Made-up alerts in the formats Indian banks send (names are examples).
const HDFC_UPI_SENT = 'Sent Rs.500.00 From HDFC Bank A/C *0522 To Susmitha Billa On 02/12/26 Ref 633612345678 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808';
const HDFC_UPI_SENT_UPPER = 'Sent Rs.1,250.00 From HDFC Bank A/C *0522 To RAMESH KUMAR On 02/12/26 Ref 633612345679 Not You? Call 18002586161';
const IMPS_SENT = 'Rs 2000 debited from A/c XX0522 on 02-12-26 to Susmitha Billa via IMPS Ref 1234. Avl Bal Rs 5000';
const RECEIVED_BY = 'Money Received - INR 1,000.00 in your A/c XX0522 on 02-12-26 by SUSMITHA BILLA Ref 633612345680. Avl bal INR 6,000.00';
const RECEIVED_FROM = 'Rs.300.00 credited to HDFC Bank A/c XX0522 on 02-12-26 from Susmitha Billa (UPI 633612345681)';

const m = (snippet: string) => ({ subject: '', snippet });

describe('payee names in titles', () => {
  it('reads "To <Name> On" in HDFC UPI alerts (any letter case)', () => {
    expect(messageHeadline(m(HDFC_UPI_SENT))).toBe('Debited to Susmitha Billa');
    expect(messageHeadline(m(HDFC_UPI_SENT_UPPER))).toBe('Debited to Ramesh Kumar');
  });

  it('reads "to <Name> via" and credits "by / from <Name>"', () => {
    expect(messageHeadline(m(IMPS_SENT))).toBe('Debited to Susmitha Billa');
    expect(messageHeadline(m(RECEIVED_BY))).toBe('Credited from Susmitha Billa');
    expect(messageHeadline(m(RECEIVED_FROM))).toBe('Credited from Susmitha Billa');
  });

  it('transactions saved with no payee use the name from their message', () => {
    const t = txn({ direction: 'debit', counterparty: 'Other', description: '' });
    const msg = { id: 'm1', sender: 'HDFCBK', subject: 'Debit alert', snippet: HDFC_UPI_SENT } as never;
    expect(describeTransaction(t, msg, null).label).toBe('Debited to Susmitha Billa');
  });

  it('never takes the user own account or bank words as the payee', () => {
    expect(messageHeadline(m('Rs 500 debited from A/c XX0522 on 02-12-26 to A/c XX9999 Ref 1'))).toBe('Debited to A/c ••9999');
  });
});
