import { IssuedReceipt, receiptPdf } from './portal-pdf';
import { fullDate, monthText } from './portal-text';

const owner = { name: 'Rahul Sharma', phone: '+919876500000', address: 'Hyderabad', signature: 'Rahul Sharma' };
const party = { name: 'Kiran Rao', code: 'NX-0001', mobile: '+919000000001' };
const rent = (over: object = {}): IssuedReceipt => ({
  id: 'r1', payment_id: 'p1', receipt_no: 'NXR-2026-000001', status: 'valid', issued_at: '2026-11-07T20:00:00Z', kind: 'rent',
  snapshot: {
    owner, party, property: { name: 'Sai Nilayam', unit: 'G1', address: 'Kukatpally' },
    payment: { amount: 700000, date: '2026-11-07', mode: 'cash', reference: '', remarks: 'First half' },
    periods: [{ from: '2026-11-01', to: '2026-11-30', rent: 1200000, paid: 700000, left: 500000 }],
    rent: 1200000, previous_pending: 1200000, remaining: 500000, advance: 0,
  }, ...over,
} as IssuedReceipt);

/** The text of a PDF: its compressed parts opened, then every "(…) Tj". */
async function words(b: Blob): Promise<string> {
  const { inflateSync } = await import('node:zlib');
  const raw = await new Promise<Buffer>((ok) => { const f = new FileReader(); f.onload = () => ok(Buffer.from(String(f.result).split(',')[1], 'base64')); f.readAsDataURL(b); });
  let out = '';
  for (let i = raw.indexOf('stream\n'); i >= 0; i = raw.indexOf('stream\n', i + 1)) {
    if (raw.subarray(i - 3, i).toString() === 'end') continue;
    try { out += inflateSync(raw.subarray(i + 7, raw.indexOf('endstream', i))).toString('latin1'); } catch { /* an image or font */ }
  }
  return [...out.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join(' | ');
}

describe('receipt PDF', () => {
  beforeEach(() => vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))); // no logo
  afterEach(() => vi.unstubAllGlobals());

  it('shows a part payment as one, with number, balances and full dates', async () => {
    const t = await words(await receiptPdf(rent()));
    for (const s of ['RENT RECEIPT', 'NXR-2026-000001', '8 Nov 2026', '7 Nov 2026', 'Kiran Rao', 'November 2026', 'Part payment', 'INR 7,000', 'INR 5,000', 'First half']) expect(t).toContain(s);
    expect(t).not.toContain('Paid in full');
  });

  it('refuses a cancelled or replaced receipt', async () => {
    for (const status of ['void', 'replaced']) await expect(receiptPdf(rent({ status }))).rejects.toThrow('no longer valid');
  });

  it('writes a loan payment with principal, interest and what is left', async () => {
    const t = await words(await receiptPdf({ ...rent(), kind: 'loan', snapshot: {
      owner, party, loan: { id: 'LN12', principal: 15000000, rate_bps: 150, method: 'simple', frequency: 'monthly', start_date: '2026-08-01' },
      payment: { amount: 2675000, date: '2026-10-30', mode: 'cash', reference: 'UTR1', principal: 2000000, interest: 675000, remarks: '' }, principal_after: 13000000, interest_after: 0,
    } } as IssuedReceipt));
    for (const s of ['LOAN PAYMENT RECEIPT', '30 Oct 2026', 'UTR1', 'INR 26,750', 'INR 20,000', 'INR 6,750', 'INR 1,30,000']) expect(t).toContain(s);
  });

  it('says dates and months in both languages', () => {
    expect(fullDate('2026-09-05')).toBe('5 Sep 2026');
    expect(fullDate('2026-09-05', 'te')).toBe('5 సెప్టెంబర్ 2026');
    expect(monthText('2026-02-01', '2026-02-28', 'te')).toBe('ఫిబ్రవరి 2026');
    expect(monthText('2026-12-15', '2027-01-14')).toBe('15 Dec 2026 - 14 Jan 2027');
  });
});
