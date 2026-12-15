import { TestBed } from '@angular/core/testing';
import { DataGateway } from '../../../core/data/data-gateway';
import { MockGateway } from '../../../core/data/dev/mock.gateway';
import { AuthBackend } from '../../../core/auth/auth-backend';
import { DevAuthBackend } from '../../../core/auth/dev-auth.backend';
import { DataStore } from '../../../core/state/data-store';
import { ChitsService } from '../../chits/chits.service';
import { LendingService } from '../../lending/lending.service';
import { PAY_NONE } from './payment-link.service';

describe('PaymentLinkService (chit and lending payments in Finance)', () => {
  let chits: ChitsService;
  let lending: LendingService;
  let store: DataStore;

  const live = (id: string | null | undefined) => store.transactions.items().find((t) => t.id === id && !t.deleted_at);
  const account = () => store.bankAccounts.items().find((a) => a.is_own && a.account_type === 'savings' && !a.deleted_at)!;
  const openRows = () => {
    const c = chits.chits()[0];
    return { c, rows: chits.schedule(c).filter((r) => !r.record) };
  };
  const entry = (paid: number, paidOn: string, source: string) => ({ dividend: 0, paid, paidOn, mode: 'upi' as const, reference: '', notes: '', source });

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: DataGateway, useClass: MockGateway }, { provide: AuthBackend, useClass: DevAuthBackend }] });
    chits = TestBed.inject(ChitsService);
    lending = TestBed.inject(LendingService);
    store = TestBed.inject(DataStore);
    await Promise.all([chits.load(), lending.load()]);
  });

  it('adds a chit payment to Finance from the chosen account, updates it on edit and removes it when not wanted', async () => {
    const { c, rows } = openRows();
    const acc = account();
    const first = await chits.saveMonth(c, rows[0], entry(4500_00, '2026-12-01', acc.id));
    const t = live(first.saved.transaction_id)!;
    expect(t).toBeTruthy();
    expect(t.direction).toBe('debit');
    expect(t.amount).toBe(4500_00);
    expect(t.bank_account_id).toBe(acc.id);
    expect(store.categories.items().find((x) => x.id === t.category_id)?.name).toBe('Chit Payment');
    expect(first.saved.bank_account_id).toBe(acc.id);
    expect(chits.paidFrom(first.saved)).toContain(acc.last4);

    const row = { ...rows[0], record: first.saved };
    const second = await chits.saveMonth(c, row, entry(4000_00, '2026-12-01', acc.id));
    expect(second.saved.transaction_id).toBe(t.id);
    expect(live(t.id)!.amount).toBe(4000_00);

    const third = await chits.saveMonth(c, { ...row, record: second.saved }, entry(4000_00, '2026-12-01', PAY_NONE));
    expect(third.saved.transaction_id).toBeNull();
    expect(live(t.id)).toBeUndefined();
  });

  it('links the bank SMS transaction for the same payment instead of adding it twice', async () => {
    const { c, rows } = openRows();
    const acc = account();
    const sms = await store.transactions.add({
      bank_account_id: acc.id, direction: 'debit', amount: 4321_00, txn_at: new Date('2026-12-02T10:00:00').toISOString(), channel: 'upi',
      counterparty: 'CHIT FUNDS', description: 'UPI debit', reference: 'UPI123', category_id: null, is_self_transfer: false,
      source: 'sms', source_message_id: null, status: 'confirmed', dedupe_key: 'test-sms-4321',
    });
    const before = store.transactions.items().filter((t) => !t.deleted_at).length;
    const res = await chits.saveMonth(c, rows[0], entry(4321_00, '2026-12-01', acc.id));
    expect(res.link.adopted).toBe(true);
    expect(res.saved.transaction_id).toBe(sms.id);
    expect(store.transactions.items().filter((t) => !t.deleted_at).length).toBe(before);
    // Clearing the month keeps the bank's own record.
    await chits.clearMonth(res.saved);
    expect(live(sms.id)).toBeTruthy();
  });

  it('records lending payments as money in or out and removes them with the payment', async () => {
    const it = lending.records().find((r) => r.kind === 'lent')!;
    const rec = it;
    const acc = account();
    const res = await lending.addPayment(rec, { kind: 'payment', paidOn: '2026-12-10', amount: 1000_00, principal: 0, interest: 1000_00, method: 'upi', notes: '', source: acc.id });
    const t = live(res.saved.transaction_id)!;
    expect(t.direction).toBe('credit');
    expect(t.bank_account_id).toBe(acc.id);
    const give = await lending.addPayment(rec, { kind: 'disbursement', paidOn: '2026-12-10', amount: 500_00, principal: 500_00, interest: 0, method: 'cash', notes: '', source: 'cash' });
    expect(live(give.saved.transaction_id)!.direction).toBe('debit');
    expect(live(give.saved.transaction_id)!.bank_account_id).toBeNull();
    await lending.removePayment(rec, res.saved);
    expect(live(t.id)).toBeUndefined();
  });
});
