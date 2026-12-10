import { TestBed } from '@angular/core/testing';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { isPersonalSender, SMS_SOURCE, SmsSource } from '../../core/native/sms-inbox';
import { DataStore } from '../../core/state/data-store';
import { FinanceService } from '../finance/finance.service';
import { ALL_GROUP, MessagesService } from './messages.service';
import { senderName, SmsImportService } from './sms-import.service';

/** Synthetic SMS only. */
const now = Date.now();
const INBOX = [
  { id: '1', sender: 'VM-HDFCBK', body: 'Rs.640.00 debited from A/c XX4521 on 20-11-26 to VPA zomato@hdfc UPI Ref 412399887766. -HDFC Bank', receivedAt: now - 3_600_000 },
  { id: '2', sender: 'AX-ICICIB', body: '123456 is your OTP for login. Do not share it with anyone.', receivedAt: now - 600_000 },
  { id: '3', sender: 'VM-SBIINB', body: 'Get a pre-approved loan today! Click to apply.', receivedAt: now - 7_200_000 },
  // A friend forwarding a bank alert: listed as personal, never a transaction.
  { id: '4', sender: '+919800000000', body: 'Rs.500.00 debited from A/c XX4521 on 20-11-26 UPI Ref 412399887700', receivedAt: now - 300_000 },
];

const fakeSource: SmsSource = {
  available: () => true,
  plugin: {
    checkPermissions: async () => ({ sms: 'granted' }),
    requestPermissions: async () => ({ sms: 'granted' }),
    readBankMessages: async () => ({ messages: INBOX }),
    startWatching: async () => ({ watching: true }),
    addListener: async () => ({ remove: async () => undefined }),
  },
};

describe('SmsImportService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: DataGateway, useClass: MockGateway },
        { provide: SMS_SOURCE, useValue: fakeSource },
      ],
    });
  });

  it('adds transactions and OTPs from bank SMS, once', async () => {
    const svc = TestBed.inject(SmsImportService);
    const store = TestBed.inject(DataStore);

    const first = await svc.importNew();
    expect(first).toMatchObject({ scanned: 4, messages: 4, transactions: 1, otps: 1 });
    expect(store.messages.items().find((m) => m.external_id === 'sms:4')!.category).toBe('personal');
    expect(first.newOtps).toEqual([{ sender: expect.any(String), code: '123456' }]);
    expect(store.transactions.items().some((t) => t.source === 'sms' && t.amount === 64000)).toBe(true);
    expect(store.otpCodes.items().some((o) => o.code === '123456')).toBe(true);
    // OTP digits are never kept in the message preview.
    expect(store.messages.items().find((m) => m.external_id === 'sms:2')!.snippet).not.toContain('123456');

    const second = await svc.importNew();
    expect(second.messages).toBe(0);
    expect(second.transactions).toBe(0);
  });

  it('reads the bank reply to a missed-call balance check as the latest balance', async () => {
    const reply = { id: '9', sender: 'VM-HDFCBK', body: 'Dear Customer, Avl Bal in A/c XX4521 as on today is INR 25,000.00. -HDFC Bank', receivedAt: now };
    TestBed.overrideProvider(SMS_SOURCE, { useValue: { ...fakeSource, plugin: { ...fakeSource.plugin, readBankMessages: async () => ({ messages: [...INBOX, reply] }) } } });
    const svc = TestBed.inject(SmsImportService);
    const finance = TestBed.inject(FinanceService);
    const store = TestBed.inject(DataStore);
    const r = await svc.importNew();
    expect(r.transactions).toBe(1);
    const msg = store.messages.items().find((m) => m.external_id === 'sms:9')!;
    expect(msg.subject).toBe('Balance update');
    expect(msg.category).toBe('banking');
    const hdfc = finance.accounts().find((a) => a.last4 === '4521')!;
    expect(finance.reportedBalance(hdfc.id)).toEqual({ balance: 2_500_000, at: msg.received_at, txnId: '' });
  });

  it('files non-transaction SMS from banks under Banking and lists everything in All messages', async () => {
    const info = { id: '7', sender: 'AX-AXISBK', body: 'Your debit card limit has been updated as requested.', receivedAt: now - 60_000 };
    const other = { id: '8', sender: 'JM-JIOCPN', body: 'Your data pack is active.', receivedAt: now - 30_000 };
    TestBed.overrideProvider(SMS_SOURCE, { useValue: { ...fakeSource, plugin: { ...fakeSource.plugin, readBankMessages: async () => ({ messages: [...INBOX, info, other] }) } } });
    const svc = TestBed.inject(SmsImportService);
    const store = TestBed.inject(DataStore);
    const messages = TestBed.inject(MessagesService);
    await svc.importNew();
    const cat = (id: string) => store.messages.items().find((m) => m.external_id === `sms:${id}`)!.category;
    expect(cat('7')).toBe('banking');
    expect(cat('8')).toBe('uncategorized');
    // The bank's loan promotion is filed under Banking but still shown in Other messages.
    expect(messages.others().some((m) => m.external_id === 'sms:3')).toBe(true);
    const all = messages.inCategory(ALL_GROUP);
    expect(all.some((m) => m.external_id === 'sms:8')).toBe(true);
    expect(messages.allSummary().latest?.external_id).toBe('sms:8');
  });

  it('re-dates only transactions the user added', async () => {
    const svc = TestBed.inject(SmsImportService);
    const finance = TestBed.inject(FinanceService);
    await svc.importNew();
    const fromSms = finance.transactions().find((t) => t.source === 'sms')!;
    await expect(finance.setDate(fromSms.id, '2026-11-01')).rejects.toThrow(/Only transactions you added/);
    const manual = await finance.addManual({ direction: 'debit', amount: 10000, date: '2026-12-01', counterparty: 'Tea stall', description: '', bankAccountId: null, categoryId: null, channel: 'cash', reference: null, isSelfTransfer: false });
    await finance.setDate(manual.id, '2026-11-20', '08:30');
    const at = new Date(finance.transactions().find((t) => t.id === manual.id)!.txn_at);
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()]).toEqual([2026, 10, 20, 8, 30]);
    await expect(finance.setDate(manual.id, '2999-01-01')).rejects.toThrow(/future/);
  });

  it('reports unavailable when the build cannot read SMS', async () => {
    TestBed.overrideProvider(SMS_SOURCE, { useValue: { ...fakeSource, available: () => false } });
    const svc = TestBed.inject(SmsImportService);
    expect(await svc.permission()).toBe('unavailable');
    expect((await svc.importNew()).scanned).toBe(0);
  });

  it('tells people apart from bank senders and short codes', () => {
    expect(isPersonalSender('+919800000000')).toBe(true);
    expect(isPersonalSender('09800000000')).toBe(true);
    expect(isPersonalSender('VM-HDFCBK')).toBe(false);
    expect(isPersonalSender('567676')).toBe(false);
  });

  it('shortens Indian sender ids', () => {
    expect(senderName('VM-HDFCBK')).toBe('HDFCBK');
    expect(senderName('HDFCBK')).toBe('HDFCBK');
  });
});
