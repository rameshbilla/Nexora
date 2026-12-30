import { TestBed } from '@angular/core/testing';
import { AuthBackend } from '../../core/auth/auth-backend';
import { DevAuthBackend } from '../../core/auth/dev-auth.backend';
import { DataGateway } from '../../core/data/data-gateway';
import { MockGateway } from '../../core/data/dev/mock.gateway';
import { DataStore } from '../../core/state/data-store';
import { addDaysIso, todayIso } from '../../shared/domain/day-math';
import { LendingRecord } from '../../shared/models/domain';
import { PaymentLinkService } from '../money/shared/payment-link.service';
import { LendingService, PaymentInput } from './lending.service';

describe('Correcting a lending payment', () => {
  let svc: LendingService;
  let store: DataStore;
  let links: PaymentLinkService;
  let rec: LendingRecord;
  const today = todayIso();
  const live = (id: string | null | undefined) => store.transactions.items().find((t) => t.id === id && !t.deleted_at);
  const count = () => store.transactions.items().filter((t) => !t.deleted_at).length;
  const pay = (principal: number, interest: number, over: Partial<PaymentInput> = {}): PaymentInput => ({
    kind: 'payment', paidOn: today, amount: principal + interest, principal, interest, method: 'cash', notes: '', source: 'cash', ...over,
  });
  const item = () => svc.byId(rec.id)!;
  const payment = (id: string) => svc.paymentsOf(rec.id).find((p) => p.id === id)!;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: DataGateway, useClass: MockGateway }, { provide: AuthBackend, useClass: DevAuthBackend }] });
    svc = TestBed.inject(LendingService);
    store = TestBed.inject(DataStore);
    links = TestBed.inject(PaymentLinkService);
    await svc.load();
    rec = await svc.create({
      kind: 'lent', person_name: 'Edit Test', mobile: null, principal: 10_000_00, rate_bps: 0, method: 'simple', frequency: 'monthly', start_date: addDaysIso(today, -20),
      due_date: null, schedule: 'one_time', tenure_months: null, notes: '', reminders_on: false, closed_on: null,
    });
  });

  it('updates the payment, the loan, the overall totals and the Finance entry together', async () => {
    const overall = svc.lentTotals().pending;
    const { saved } = await svc.addPayment(rec, pay(2_000_00, 0));
    const n = count();
    await svc.updatePayment(rec, payment(saved.id), pay(3_500_00, 0, { paidOn: addDaysIso(today, -3), notes: 'corrected', reference: 'R1' }));
    expect(payment(saved.id)).toMatchObject({ amount: 3_500_00, principal_part: 3_500_00, paid_on: addDaysIso(today, -3), notes: 'corrected', reference: 'R1', principal_after: 6_500_00 });
    expect(svc.paymentsOf(rec.id)).toHaveLength(1);
    expect(item().sum.state.rows[0].amount).toBe(3_500_00);
    expect(item().sum.state.totalDue).toBe(6_500_00);
    expect(svc.lentTotals().pending).toBe(overall - 3_500_00);
    expect(count()).toBe(n);
    expect(live(saved.transaction_id)!.amount).toBe(3_500_00);
    expect(links.enteredAmount(payment(saved.id))).toBe(3_500_00);
    expect(links.loanPaymentOf(saved.transaction_id!)?.rec.id).toBe(rec.id);
  });

  it('settles the loan when corrected to the full amount and opens it again when lowered', async () => {
    const { saved } = await svc.addPayment(rec, pay(2_000_00, 0));
    await svc.updatePayment(rec, payment(saved.id), pay(10_000_00, 0));
    expect(item().rec.closed_on).toBe(today);
    await svc.updatePayment(item().rec, payment(saved.id), pay(4_000_00, 0));
    expect(item().rec.closed_on).toBeNull();
    expect(item().sum.state.totalDue).toBe(6_000_00);
  });

  it('refuses a correction that repays more principal than was given', async () => {
    const first = await svc.addPayment(rec, pay(2_000_00, 0, { paidOn: addDaysIso(today, -5) }));
    await svc.addPayment(rec, pay(7_000_00, 0));
    const cur = payment(first.saved.id);
    expect(svc.editProblem(rec, cur, pay(3_000_00, 0, { paidOn: cur.paid_on }))).toBeNull();
    expect(svc.editProblem(rec, cur, pay(3_500_00, 0, { paidOn: cur.paid_on }))).toContain('₹500');
  });

  it('corrects an amount lent later', async () => {
    const more = { kind: 'disbursement' as const };
    const { saved } = await svc.addPayment(rec, pay(1_000_00, 0, more));
    await svc.updatePayment(rec, payment(saved.id), pay(2_500_00, 0, more));
    expect(item().sum.state.principalOutstanding).toBe(12_500_00);
    expect(live(saved.transaction_id)).toMatchObject({ amount: 2_500_00, direction: 'debit' });
  });

  it('keeps the amount of a bank SMS entry and does not add a second one', async () => {
    const acc = store.bankAccounts.items().find((a) => a.is_own && a.account_type === 'savings' && !a.deleted_at)!;
    const sms = await store.transactions.add({
      bank_account_id: acc.id, direction: 'credit', amount: 2_345_00, txn_at: new Date().toISOString(), channel: 'upi', counterparty: 'EDIT TEST', description: 'UPI credit', reference: 'U1',
      category_id: null, is_self_transfer: false, source: 'sms', source_message_id: null, status: 'confirmed', dedupe_key: 'edit-sms',
    });
    const { saved } = await svc.addPayment(rec, pay(2_345_00, 0, { source: acc.id, method: 'upi' }));
    expect(saved.transaction_id).toBe(sms.id);
    const n = count();
    await svc.updatePayment(rec, payment(saved.id), pay(2_000_00, 0, { source: acc.id, method: 'upi' }));
    expect(payment(saved.id)).toMatchObject({ amount: 2_000_00, transaction_id: sms.id });
    expect(live(sms.id)!.amount).toBe(2_345_00);
    expect(count()).toBe(n);
  });
});
