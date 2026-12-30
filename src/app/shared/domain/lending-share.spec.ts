import { LendingRecord } from '../models/domain';
import { LedgerPayment } from './lending';
import { summariseByMonth } from './lending-interest';
import { interestRequestText } from './lending-share';

const L = 100_000_00;
const rec = (over: Partial<LendingRecord> = {}) => ({ kind: 'lent', person_name: 'Saritha', principal: 3 * L, rate_bps: 450, method: 'simple', frequency: 'monthly', start_date: '2026-03-22', due_date: null, schedule: 'one_time', tenure_months: null, closed_on: null, notes: 'private note', ...over }) as LendingRecord;
const more = (paid_on: string): LedgerPayment => ({ kind: 'disbursement', paid_on, amount: L, principal_part: L, interest_part: 0 });
const paid = (paid_on: string, amount: number): LedgerPayment => ({ kind: 'payment', paid_on, amount, principal_part: 0, interest_part: amount });
const loan = (r: LendingRecord, p: LedgerPayment[]) => ({ rec: r, ...summariseByMonth(r, p, [], '2026-12-30') });
// Some systems write September as "Sept", or use a special space.
const text = (...a: Parameters<typeof interestRequestText>) => interestRequestText(...a).replace(/[\u00a0\u202f]/g, ' ');

describe('interest request message', () => {
  it('gives the amounts lent, the rate, the pending months and the total', () => {
    const t = text([loan(rec(), [more('2026-04-26'), more('2026-09-22'), paid('2026-12-29', 1_58_500_00)])], '2026-12-30', 'Ramesh');
    expect(t).toBe(`Hello Saritha,

This is a reminder to pay the interest on the amount you borrowed.

Amount lent: ₹5,00,000
• ₹3,00,000 on 22 Mar 2026
• ₹1,00,000 on 26 Apr 2026
• ₹1,00,000 on 22 Sept 2026
Rate of interest: 4.5% per month

Interest pending:
• 22 Nov to 22 Dec 2026: ₹12,500 (balance of ₹22,500)

*Interest to pay: ₹12,500*
As on 30 Dec 2026

If you have already paid, please ignore this message.

Thank you
Ramesh`);
    expect(t).not.toContain('private');
  });

  it('adds up several loans, and older months', () => {
    const t = text([loan(rec({ start_date: '2025-09-30', principal: L }), []), loan(rec({ start_date: '2026-10-30', principal: L }), [])], '2026-12-30');
    expect(t).toContain('*Loan 1*');
    expect(t).toContain('*Loan 2*');
    expect(t).toContain('• 3 earlier months: ₹13,500');
    expect(t).toContain('*Interest to pay: ₹76,500*');
  });

  it('does not ask for interest when none is pending', () => {
    const t = text([loan(rec({ start_date: '2026-12-15' }), [])], '2026-12-30');
    expect(t).toContain('No interest is pending.');
    expect(t).not.toContain('reminder to pay');
  });
});
