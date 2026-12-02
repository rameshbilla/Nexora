import { parseBankAlert, resolveTxnAt } from './bank-alert-parser';

describe('transaction dates come from when the SMS arrived', () => {
  const received = new Date(2026, 9, 25, 0, 24); // 25 Oct 2026, 12:24 AM (local)

  it('reads dates without a year using the year the SMS arrived', () => {
    expect(parseBankAlert('Rs 649 debited from A/c XX4521 on 25-Oct towards NETFLIX', received)!.txnDate).toBe('2026-10-25');
    expect(parseBankAlert('Rs 649 debited from A/c XX4521 on 24 Oct for NETFLIX', received)!.txnDate).toBe('2026-10-24');
    // A January alert about "31 Dec" belongs to the previous year.
    expect(parseBankAlert('Rs 649 debited from A/c XX4521 on 31 Dec', new Date(2027, 0, 1, 9))!.txnDate).toBe('2026-12-31');
  });

  it('reads ISO dates used by card alerts', () => {
    expect(parseBankAlert('Spent Rs 2,499 on HDFC Bank Card x7788 at AMAZON on 2026-11-12:14:02:11', received)!.txnDate).toBe('2026-11-12');
  });

  it('uses the received time, not the import time, when the alert has no date', () => {
    const p = parseBankAlert('Rs 649.00 debited from A/c XX4521 for NETFLIX. Avl bal Rs 1,000', received)!;
    expect(p.txnDate).toBeNull();
    // Imported weeks later: still dated when it arrived.
    expect(resolveTxnAt(p.txnDate, received.toISOString(), new Date(2026, 11, 1))).toBe(received.toISOString());
  });

  it('keeps the exact received time for same-day alerts and ignores implausible dates', () => {
    expect(resolveTxnAt('2026-10-25', received.toISOString())).toBe(received.toISOString());
    expect(resolveTxnAt('2026-10-20', received.toISOString())).toBe(new Date('2026-10-20T12:00:00').toISOString());
    // A date after the SMS arrived, or months before it, is a misread: fall back to the received time.
    expect(resolveTxnAt('2026-11-30', received.toISOString())).toBe(received.toISOString());
    expect(resolveTxnAt('2026-03-01', received.toISOString())).toBe(received.toISOString());
  });
});
