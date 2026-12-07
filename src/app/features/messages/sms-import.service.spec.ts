import { TestBed } from '@angular/core/testing';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { isPersonalSender, SMS_SOURCE, SmsSource } from '../../core/native/sms-inbox';
import { DataStore } from '../../core/state/data-store';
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
